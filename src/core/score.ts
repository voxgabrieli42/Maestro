import type { NoteEvent } from './segmenter.ts';
import { instrument, type Instrument } from './instruments.ts';
import { detectKey, keyAlter, spell, wrapFifths, type Key, type Spelled } from './key.ts';
import { RhythmDecoder, T, type Feel, type Grid } from './rhythm.ts';

/** 24 divisiones por negra en toda la partitura. */
export const Q = 24;
export interface Meter { num: number; den: number; }
export interface Settings {
  instrument: string; concertPitch: boolean;
  meter: Meter | 'auto'; key: { fifths: number; minor: boolean } | 'auto'; // tonalidad ESCRITA
  tempo: 'auto' | 'metronome'; bpm: number; hintBpm: number | null;
  feel: 'auto' | 'straight' | 'swing'; grid: Grid; triplets: boolean;
  dynamics: boolean; articulations: boolean; slurs: boolean; sensitivity: number; // 0…1
  accidentals: 'key' | 'sharp' | 'flat'; barShift: number;
}
export const DEFAULTS: Settings = {
  instrument: 'tenor', concertPitch: false, meter: 'auto', key: 'auto', tempo: 'auto', bpm: 120, hintBpm: null,
  feel: 'auto', grid: 'sixteenth', triplets: true, dynamics: true, articulations: true, slurs: true, sensitivity: .5, accidentals: 'key', barShift: 0,
};
export type Dyn = 'pp' | 'p' | 'mp' | 'mf' | 'f' | 'ff';
export interface Item {
  type: 'note' | 'rest'; tick: number; dur: number; base: number; dots: number; tuplet: boolean; // tick relativo al compás
  note?: number;            // índice en Score.notes
  p?: Spelled; acc?: number | null; // alteración que hay que dibujar
  tieIn?: boolean; tieOut?: boolean; full?: boolean;
}
export interface SNote {
  id: number; tick: number; dur: number; midi: number; written: number; on: number; off: number;
  staccato: boolean; accent: boolean; slurIn: boolean; slurOut: boolean; dyn?: Dyn; open: boolean; db: number;
}
export interface Hairpin { from: number; to: number; cresc: boolean; }
export interface Measure { index: number; len: number; items: Item[]; beats: number[]; hash: string; }
export interface Score {
  instrument: Instrument; transpose: number; meter: Meter; meterAuto: boolean; key: Key; keyAuto: boolean; swing: boolean; bpm: number;
  notes: SNote[]; measures: Measure[]; hairpins: Hairpin[]; barLen: number;
}
const COMPOUND = (m: Meter) => m.den === 8 && m.num % 3 === 0;

/** Memoriza los decodificadores para que en directo solo se procesen las notas nuevas. */
export class Scribe {
  private dec = new Map<string, { d: RhythmDecoder; ids: string[] }>();
  private meterLock: { meter: Meter; off: number } | null = null;
  settings: Settings; origin: number | undefined;
  constructor(s: Settings, origin?: number) { this.settings = s; this.origin = origin; }

  private decode(feel: Feel, n: NoteEvent[]) {
    const s = this.settings, compound = feel === 'compound';
    const o = { grid: s.grid, triplets: s.triplets, feel, bpm: s.tempo === 'metronome' ? s.bpm : undefined, hintBpm: s.hintBpm ?? undefined, origin: s.tempo === 'metronome' ? this.origin : undefined };
    const k = JSON.stringify(o) + compound; let e = this.dec.get(k);
    const sig = (x: NoteEvent) => x.id + ':' + x.on.toFixed(3);
    if (!e || e.ids.length > n.length || e.ids.some((v, i) => v !== sig(n[i]))) { e = { d: new RhythmDecoder(o), ids: [] }; this.dec.set(k, e); }
    for (let i = e.ids.length; i < n.length; i++) { e.d.add(n[i]); e.ids.push(sig(n[i])); }
    return e.d.result();
  }

  build(events: NoteEvent[], final = false): Score {
    const s = this.settings, ins = instrument(s.instrument);
    const transpose = s.concertPitch ? (ins.id === 'guitar' ? 12 : 0) : ins.transpose, fshift = s.concertPitch ? 0 : ins.fifths;
    // ---- pulso, swing, familia de compás
    let feel: Feel = 'straight', r = null as ReturnType<Scribe['decode']> | null;
    const manual = s.meter !== 'auto' ? s.meter : null;
    if (events.length) {
      if (manual && COMPOUND(manual)) { feel = 'compound'; r = this.decode(feel, events); }
      else {
        const cands: Feel[] = s.feel === 'auto' ? ['straight', 'swing'] : [s.feel];
        if (!manual && s.tempo === 'auto' && s.feel === 'auto' && s.hintBpm === null) cands.push('compound');
        const bias = { straight: 0, swing: events.length < 12 ? .3 : .08, compound: events.length < 12 ? .4 : .04 };
        let b = 1e9; for (const f of cands) { const q = this.decode(f, events); if (q.perNote + bias[f] < b) { b = q.perNote + bias[f]; r = q; feel = f; } }
      }
    }
    const beat = feel === 'compound' ? 36 : 24, k = beat / T;
    const pos = r ? r.pos.map(p => p * k) : [];
    const per = r ? r.period : [];
    // ---- compás y situación de la barra
    let meter: Meter = manual ?? (feel === 'compound' ? { num: 6, den: 8 } : { num: 4, den: 4 }), off = 0;
    const known = s.tempo === 'metronome' && this.origin !== undefined;
    if (events.length) {
      const pick = chooseBars(events, pos, beat, manual ? [manual] : feel === 'compound' ? [{ num: 6, den: 8 }] : [{ num: 4, den: 4 }, { num: 3, den: 4 }], known);
      const lock = this.meterLock;
      const usable = lock && pick.all.find(a => a.meter.num === lock.meter.num && a.meter.den === lock.meter.den && a.off === lock.off);
      // en directo, no mover las barras de compás salvo que la nueva opción sea claramente mejor
      const ch = usable && !final && usable.score > pick.all[0].score - .25 ? usable : pick.all[0];
      meter = ch.meter; off = ch.off; if (events.length > 6) this.meterLock = { meter, off };
      off += s.barShift * beat;
    }
    const bar = (meter.num * 4 * Q) / meter.den;
    const p0 = pos.length ? pos[0] : 0, base = off + Math.floor((p0 - off) / bar) * bar;
    // ---- duraciones escritas
    const tern = events.length ? isTern(pos, base, beat) : new Set<number>();
    const N: SNote[] = events.map((e, i) => {
      const tick = Math.round(pos[i] - base), secPerTick = per[i] / beat;
      const sound = Math.max(1, (e.off - e.on) / secPerTick);
      const nx = events[i + 1]; let dur: number, staccato = false;
      const ternary = beat === 24 ? isTernary(pos, i) : false, g = beat === 36 ? (s.grid === 'eighth' ? 12 : 6) : ternary ? 8 : s.grid === 'eighth' || feel === 'swing' ? 12 : 6;
      if (nx) {
        const ioi = Math.round(pos[i + 1] - pos[i]), ratio = (e.off - e.on) / Math.max(.02, nx.on - e.on);
        const gap = ioi * (1 - ratio);
        if (gap < 5 || ratio > .72 || ioi <= g) { dur = ioi; staccato = ratio < .5 && ioi <= 24 && ioi > 0; }
        else if (ioi <= 24) { dur = ioi; staccato = ratio < .58; }
        else {
          const end = tick + sound; dur = Math.max(g, Math.round(end / g) * g - tick);
          if (dur < 24 && tick % 24 + dur < 24 && tick % 12 === 0) { staccato = sound < 14; dur = 24 - (tick % 24); }
          dur = Math.min(dur, ioi); if (ioi - dur < 6) dur = ioi;
        }
      } else dur = Math.max(g, Math.round((tick + sound) / g) * g - tick);
      // el final debe caer en una división escribible del pulso donde termina (binaria o de tresillo)
      if (!nx || dur < Math.round(pos[i + 1] - pos[i])) {
        const b = Math.floor((tick + dur) / 24), gg = beat === 36 ? g : tern.has(b) ? 8 : g === 8 ? (s.grid === 'eighth' ? 12 : 6) : g; let end = Math.round((tick + dur) / gg) * gg;
        const over = ((end % beat) + beat) % beat; if (over && over <= 8 && end - over - tick >= 24) end -= over; // la resonancia de la sala no debe alargar la nota
        if (end <= tick) end += gg; const lim = nx ? Math.round(pos[i + 1] - base) : Infinity; dur = Math.min(end, lim) - tick;
      }
      return { id: e.id, tick, dur: Math.max(1, dur), midi: e.midi, written: e.midi + transpose, on: e.on, off: e.off, staccato, accent: false, slurIn: false, slurOut: false, open: !!e.open, db: e.db };
    });
    // ---- tonalidad
    let key: Key;
    if (s.key !== 'auto') key = { ...s.key, confidence: 1 };
    else if (events.length) { const c = detectKey(events.map(e => ({ midi: e.midi, dur: e.off - e.on }))); key = { ...c, fifths: wrapFifths(c.fifths + fshift) }; if (events.length < 5) key = { fifths: wrapFifths(fshift), minor: false, confidence: 0 }; }
    else key = { fifths: 0, minor: false, confidence: 0 };
    // ---- expresión
    if (s.slurs) for (let i = 1; i < N.length; i++) if (!events[i].tongued && events[i].on - events[i - 1].off < .035 && N[i].midi !== N[i - 1].midi) { N[i].slurIn = true; N[i - 1].slurOut = true; }
    if (!s.articulations) for (const n of N) n.staccato = false; else accents(N, events, s.sensitivity);
    for (const n of N) if (n.slurOut) n.staccato = false;
    const hairpins = s.dynamics ? dynamics(N, events, s.sensitivity) : [];
    // ---- compases
    const measures = notate(N, bar, meter, key, s, tern);
    return { instrument: ins, transpose, meter, meterAuto: s.meter === 'auto', key, keyAuto: s.key === 'auto', swing: feel === 'swing', bpm: s.tempo === 'metronome' ? s.bpm : per.length ? 60 / med(per.slice(-24)) : 0, notes: N, measures, hairpins, barLen: bar };
  }
}
const med = (a: number[]) => { const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };
const mod = (a: number, b: number) => ((a % b) + b) % b;
const isTernary = (pos: number[], i: number) => { const b = Math.floor(pos[i] / 24); for (let k = Math.max(0, i - 3); k < Math.min(pos.length, i + 4); k++) if (Math.floor(pos[k] / 24) === b && mod(pos[k], 24) % 6 !== 0) return true; return false; };
/** Pulsos (relativos al inicio de la partitura) que se subdividen en tresillos. */
function isTern(pos: number[], base: number, beat: number) { const s = new Set<number>(); if (beat === 24) for (const p of pos) { const r = Math.round(mod(p - base, 24)); if (r === 8 || r === 16) s.add(Math.floor((p - base) / 24)); } return s; }

function chooseBars(e: NoteEvent[], pos: number[], beat: number, meters: Meter[], known: boolean) {
  const all: { meter: Meter; off: number; score: number }[] = [];
  // fuerza de cada nota: duración, ataque y salto respecto a su entorno
  const w = e.map((n, i) => { const d = i < e.length - 1 ? (pos[i + 1] - pos[i]) / beat : 1, a = e.slice(Math.max(0, i - 3), i + 4).map(x => x.attack), m = a.reduce((x, y) => x + y, 0) / a.length; return .4 + .45 * Math.min(3, d) + Math.max(-.4, Math.min(.8, (n.attack - m) * .12)); });
  // repetición del patrón rítmico a distancia de un compás (y de dos)
  const pat = new Map<number, number>(); pos.forEach(p => { const b = Math.floor(p / beat); pat.set(b, (pat.get(b) ?? 0) | (1 << Math.round((mod(p, beat) / beat) * 24))); });
  const b0 = Math.floor(pos[0] / beat), b1 = Math.floor(pos[pos.length - 1] / beat);
  const rep = (L: number) => { let s = 0, n = 0; for (let b = b0; b + L <= b1; b++) { const x = pat.get(b) ?? 0, y = pat.get(b + L) ?? 0; n++; if (x === y) s++; } return n > 5 ? s / n : 0; };
  for (const meter of meters) {
    const bar = (meter.num * 4 * Q) / meter.den, nb = Math.round(bar / beat);
    for (let o = 0; o < nb; o++) {
      const off = o * beat; if (known && o) continue;
      let s = 0, cross = 0; const last = pos[pos.length - 1], bars = Math.max(1, Math.ceil((last - pos[0]) / bar));
      for (let i = 0; i < e.length; i++) {
        const x = mod(pos[i] - off, bar); if (x === 0) s += w[i];
        else if (nb === 4 && x === bar / 2) s += w[i] * .35;
        if (i < e.length - 1 && x + (pos[i + 1] - pos[i]) > bar) cross++;
      }
      let score = (s - cross * .7) / bars;
      if (mod(pos[0] - off, bar) === 0) score += 1.2 / bars + .1;
      if (nb === 4 && meters.length > 1) score += .12 + 1.5 / bars;
      if (meters.length > 1) score += 1.6 * (rep(nb) + rep(2 * nb));
      all.push({ meter, off, score });
    }
  }
  all.sort((a, b) => b.score - a.score); return { all };
}

function accents(N: SNote[], e: NoteEvent[], sens: number) {
  const th = 7.5 - 5 * sens;
  for (let i = 0; i < N.length; i++) {
    const a: number[] = []; for (let k = Math.max(0, i - 4); k < Math.min(N.length, i + 5); k++) if (k !== i) a.push(e[k].attack);
    if (a.length >= 4 && e[i].tongued && e[i].attack - med(a) > th && !(i && N[i - 1].accent)) N[i].accent = true;
  }
}
const DY: Dyn[] = ['pp', 'p', 'mp', 'mf', 'f', 'ff'];
function dynamics(N: SNote[], e: NoteEvent[], sens: number): Hairpin[] {
  if (N.length < 4) { return []; }
  // nivel suavizado por nota; la referencia (mf) es la mediana de la toma, porque el micrófono no conoce el volumen absoluto
  const step = 7 - 3.5 * sens, ref = med(e.map(x => x.db));
  const sm = e.map((_, i) => { let s = 0, w = 0; for (let k = Math.max(0, i - 2); k <= Math.min(e.length - 1, i + 2); k++) { const u = Math.min(1, .1 + e[k].off - e[k].on) * (3 - Math.abs(k - i)); s += e[k].db * u; w += u; } return s / w; });
  const lev = (v: number) => Math.max(0, Math.min(5, 3 + (v - ref) / step));
  let cur = Math.round(lev(sm[0])), at = 0; N[0].dyn = DY[cur]; const H: Hairpin[] = [];
  for (let i = 1; i < N.length; i++) {
    const l = lev(sm[i]); if (Math.abs(l - cur) < .75) continue;
    const to = Math.round(l) === cur ? cur + Math.sign(l - cur) : Math.round(l);
    let ok = true; for (let k = i; k < Math.min(N.length, i + 3); k++) if (Math.abs(lev(sm[k]) - to) > .8 && Math.sign(lev(sm[k]) - cur) !== Math.sign(to - cur)) ok = false;
    if (!ok || i + 2 >= N.length || N[i].tick - N[at].tick < 24) continue;
    const up = to > cur; let a = i; while (a > at && (up ? sm[a - 1] < sm[a] + .15 : sm[a - 1] > sm[a] - .15)) a--;
    let b = i; while (b < N.length - 1 && (up ? sm[b + 1] > sm[b] + .3 : sm[b + 1] < sm[b] - .3)) b++;
    const end = Math.round(lev(sm[b]));
    const mark = (up ? end > cur : end < cur) ? b : i;
    if (mark - a >= 3 && N[mark].tick - N[a].tick >= 36) H.push({ from: a, to: mark, cresc: up });
    N[mark].dyn = DY[mark === b ? end : to]; cur = mark === b ? end : to; at = mark; i = mark;
  }
  return H;
}

export interface FixedNote { tick: number; dur: number; midi: number; slur?: boolean; staccato?: boolean; accent?: boolean; } // midi real
/** Partitura con posiciones ya conocidas (un solo para practicar): no pasa por el escriba. */
export function fixedScore(notes: FixedNote[], times: { on: number; off: number }[], meter: Meter, key: { fifths: number; minor: boolean }, s: Settings, bpm: number, swing: boolean): Score {
  const ins = instrument(s.instrument), transpose = s.concertPitch ? (ins.id === 'guitar' ? 12 : 0) : ins.transpose, bar = (meter.num * 4 * Q) / meter.den, k: Key = { ...key, confidence: 1 };
  const N: SNote[] = notes.map((n, i) => ({ id: i + 1, tick: n.tick, dur: n.dur, midi: n.midi, written: n.midi + transpose, on: times[i].on, off: times[i].off, staccato: !!n.staccato, accent: !!n.accent, slurIn: !!n.slur && i > 0, slurOut: !!notes[i + 1]?.slur, open: false, db: 0 }));
  return { instrument: ins, transpose, meter, meterAuto: false, key: k, keyAuto: false, swing, bpm, notes: N, measures: notate(N, bar, meter, k, s, isTern(notes.map(n => n.tick), 0, COMPOUND(meter) ? 36 : 24)), hairpins: [], barLen: bar };
}

const VAL: [number, number, number][] = [[96, 1, 0], [72, 2, 1], [48, 2, 0], [36, 4, 1], [24, 4, 0], [18, 8, 1], [12, 8, 0], [9, 16, 1], [6, 16, 0], [3, 32, 0]];
function allowed(v: number, pos: number, m: Meter, rest: boolean): boolean {
  if (COMPOUND(m)) { const r = pos % 36;
    if (v === 72) return pos % 72 === 0; if (v === 36) return r === 0; if (v === 24) return r === 0 || (r === 12 && !rest); if (v === 18) return r === 0 && !rest; if (v === 12) return r % 12 === 0; if (v === 6) return pos % 6 === 0; return v === 3 && true; }
  const half = m.num === 4 && m.den === 4 ? 48 : 0, r = pos % 24;
  const crosses = half > 0 && Math.floor(pos / 48) !== Math.floor((pos + v - 1) / 48);
  if (v === 96) return pos === 0; if (v === 72) return r === 0 && !rest && (!half || pos === 0 || pos === 24);
  if (v === 48) return r === 0 && (!rest || (half ? pos % 48 === 0 : pos === 0 && m.num !== 3)); if (v === 36) return !rest && !crosses && (r === 0 || r === 12);
  if (v === 24) return r === 0 || (r === 12 && !rest && !crosses); if (v === 18) return !rest && (r === 0 || r === 6);
  if (v === 12) return r % 12 === 0 || (r === 6 && !rest); if (v === 9) return !rest && r % 12 === 0; if (v === 6) return pos % 6 === 0; return v === 3;
}
/** Divide un intervalo dentro de un compás en figuras legibles. */
export function split(pos: number, len: number, m: Meter, rest: boolean, tern: (beat: number) => boolean): Pick<Item, 'tick' | 'dur' | 'base' | 'dots' | 'tuplet'>[] {
  const out: Pick<Item, 'tick' | 'dur' | 'base' | 'dots' | 'tuplet'>[] = [], end = pos + len; let guard = 0;
  while (pos < end && guard++ < 64) {
    const b = Math.floor(pos / 24);
    if (!COMPOUND(m) && tern(b)) {
      const e = Math.min(end, (b + 1) * 24), d = e - pos;
      if (d === 24) out.push({ tick: pos, dur: 24, base: 4, dots: 0, tuplet: false });
      else if (d >= 14) out.push({ tick: pos, dur: d, base: 4, dots: 0, tuplet: true });
      else out.push({ tick: pos, dur: d, base: 8, dots: 0, tuplet: true });
      pos = e; continue;
    }
    let lim = end - pos;
    if (!COMPOUND(m)) for (let q = b + 1; q * 24 < end; q++) if (tern(q)) { if (q * 24 + 24 > end) lim = q * 24 - pos; if (q * 24 + 24 > end) break; }
    const v = VAL.find(x => x[0] <= lim && allowed(x[0], pos, m, rest)) ?? [lim, 32, 0];
    out.push({ tick: pos, dur: v[0], base: v[1], dots: v[2], tuplet: false }); pos += v[0];
  }
  return out;
}

function notate(N: SNote[], bar: number, m: Meter, key: Key, s: Settings, tern: Set<number>): Measure[] {
  if (!N.length) return [];
  const last = N[N.length - 1], total = Math.max(1, Math.ceil((last.tick + last.dur) / bar)), M: Measure[] = [];
  const K = s.accidentals === 'key' ? null : s.accidentals;
  const sp = N.map(n => {
    const a = spell(n.written, key); if (!K || a.alter === keyAlter(key.fifths, a.step) || a.alter === 0) return a;
    return spell(n.written, { fifths: K === 'sharp' ? 5 : 0, minor: false });
  });
  const beamLen = COMPOUND(m) ? 36 : 24;
  for (let i = 0; i < total; i++) M.push({ index: i, len: bar, items: [], beats: [], hash: '' });
  const put = (from: number, to: number, note: number | null) => {
    let t = from; const parts: Item[] = [];
    while (t < to) { const mi = Math.floor(t / bar), e = Math.min(to, (mi + 1) * bar), r = t - mi * bar;
      if (note === null && r === 0 && e - t === bar) M[mi].items.push({ type: 'rest', tick: 0, dur: bar, base: 1, dots: 0, tuplet: false, full: true });
      else for (const x of split(r, e - t, m, note === null, b => tern.has(Math.floor((mi * bar) / 24) + b))) { const it: Item = { type: note === null ? 'rest' : 'note', ...x }; if (note !== null) { it.note = note; it.p = sp[note]; parts.push(it); } M[mi].items.push(it); }
      t = e; }
    parts.forEach((p, i) => { p.tieIn = i > 0; p.tieOut = i < parts.length - 1; });
  };
  let t = 0; N.forEach((n, i) => { if (n.tick > t) put(t, n.tick, null); const e = N[i + 1] ? Math.min(n.tick + n.dur, N[i + 1].tick) : n.tick + n.dur; put(n.tick, e, i); t = Math.max(t, e); });
  if (t < total * bar) put(t, total * bar, null);
  for (const x of M) {
    const st = new Map<string, number>();
    for (const it of x.items) if (it.p) {
      const k = it.p.step + '/' + it.p.octave, cur = st.get(k) ?? keyAlter(key.fifths, it.p.step);
      it.acc = null; if (it.p.alter !== cur && !it.tieIn) { it.acc = it.p.alter; st.set(k, it.p.alter); }
    }
    // barras de corchea: por pulso; en 4/4 (y 3/4) las corcheas simples se agrupan de dos en dos pulsos
    x.beats = x.items.map(it => { const b = Math.floor(it.tick / beamLen); if (m.num === 4 && m.den === 4) { const h = Math.floor(it.tick / 48); if (x.items.every(q => Math.floor(q.tick / 48) !== h || (q.base === 8 && !q.dots && !q.tuplet && q.type === 'note'))) return h * 2; } return b; });
    x.hash = JSON.stringify([x.items.map(it => [it.type, it.tick, it.dur, it.base, it.dots, it.tuplet, it.p, it.acc, it.tieIn, it.tieOut, it.note === undefined ? 0 : [N[it.note].staccato, N[it.note].accent, N[it.note].dyn, N[it.note].open]]), key.fifths, m]);
  }
  return M;
}
