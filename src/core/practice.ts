import { instrument } from './instruments.ts';
import { wrapFifths } from './key.ts';
import { fixedScore, type FixedNote, type Meter, type Score, type Settings } from './score.ts';
import type { NoteEvent } from './segmenter.ts';

/** Un solo para practicar. Las posiciones van en divisiones de 24 por negra desde la primera barra de compás. */
export interface Solo {
  id: string; title: string; by: string; meter: Meter; fifths: number; minor: boolean;
  bpm: number;       // del pulso: negra, o negra con puntillo en 6/8, 9/8 y 12/8
  swing: boolean;
  written: boolean;  // true: todos los instrumentos leen estas mismas notas; false: son sonido real
  notes: FixedNote[];
}
export const beatTicks = (m: Meter) => (m.den === 8 && m.num % 3 === 0 ? 36 : 24);

/** Notas reales del solo para un instrumento, movidas por octavas solo si no caben en su registro. */
export function place(solo: Solo, instrumentId: string): FixedNote[] {
  const ins = instrument(instrumentId), base = solo.written ? -ins.transpose : 0;
  const real = solo.notes.map(n => n.midi + base), mid = (ins.lo + ins.hi) / 2, mean = real.reduce((a, b) => a + b, 0) / Math.max(1, real.length);
  let best = 0, cost = Infinity;
  for (const o of [0, 12, -12, 24, -24, 36, -36]) {
    const c = real.filter(m => m + o < ins.lo || m + o > ins.hi).length * 1000 + Math.abs(o) + Math.abs(mean + o - mid) * .01;
    if (c < cost) { cost = c; best = o; }
  }
  return solo.notes.map((n, i) => ({ ...n, midi: real[i] + best }));
}
/** Segundos desde el primer compás hasta cada nota, con el swing aplicado. */
export function schedule(solo: Solo, bpm: number): { on: number; off: number }[] {
  const sec = 60 / bpm / beatTicks(solo.meter), tern = new Set<number>();
  for (const n of solo.notes) if (n.tick % 24 === 8 || n.tick % 24 === 16) tern.add(Math.floor(n.tick / 24));
  const at = (t: number) => { const b = Math.floor(t / 24), r = t - b * 24; return !solo.swing || tern.has(b) ? t : b * 24 + (r <= 12 ? (r * 4) / 3 : 16 + ((r - 12) * 2) / 3); };
  return solo.notes.map(n => ({ on: at(n.tick) * sec, off: at(n.tick + n.dur) * sec }));
}
/** Partitura del solo escrita para el instrumento elegido. */
export function soloScore(solo: Solo, s: Settings, bpm: number): Score {
  const ins = instrument(s.instrument), up = s.concertPitch ? 0 : ins.fifths;
  const fifths = solo.written ? (s.concertPitch ? wrapFifths(solo.fifths - ins.fifths) : solo.fifths) : wrapFifths(solo.fifths + up);
  return fixedScore(place(solo, s.instrument), schedule(solo, bpm), solo.meter, { fifths, minor: solo.minor }, s, bpm, solo.swing);
}
/** Convierte una transcripción terminada en un solo para practicar. */
export function soloFromScore(s: Score, concertPitch: boolean, id: string, title: string): Solo {
  return {
    id, title, by: 'Tu transcripción', meter: s.meter, minor: s.key.minor, fifths: concertPitch ? s.key.fifths : wrapFifths(s.key.fifths - s.instrument.fifths),
    bpm: Math.max(30, Math.min(300, Math.round(s.bpm) || 100)), swing: s.swing, written: false,
    notes: s.notes.map(n => ({ tick: n.tick, dur: n.dur, midi: n.midi, slur: n.slurIn, staccato: n.staccato, accent: n.accent })),
  };
}

export interface Mark {
  state: 'ok' | 'wrong' | 'missed' | 'pending';
  event?: number;    // índice de la nota tocada
  dev?: number;      // segundos respecto al momento esperado (− antes, + después)
  timing: number;    // 0…1
}
export interface Result { marks: Mark[]; extras: number; correct: number; pitch: number; rhythm: number; points: number; last: number; }
export interface GradeOptions {
  bpm: number;
  origin?: number;   // segundo de la toma en que cae el primer compás (con metrónomo); sin él, el pulso se deduce de lo tocado
  now?: number;      // en directo: las notas que aún no tocan quedan pendientes
}
const SKIP = 1, EXTRA = .6;
const med = (a: number[]) => { const b = a.slice().sort((x, y) => x - y), k = b.length >> 1; return b.length % 2 ? b[k] : (b[k - 1] + b[k]) / 2; };

/** Empareja lo tocado con el solo al menor coste. Devuelve, por cada nota del solo, el índice tocado o −1. */
function align(ref: number[], ev: NoteEvent[], exp: number[] | null, q: number) {
  const n = ref.length, m = ev.length, w = m + 1, C = new Float64Array((n + 1) * w), B = new Uint8Array((n + 1) * w);
  for (let j = 1; j <= m; j++) { C[j] = j * EXTRA; B[j] = 2; }
  for (let i = 1; i <= n; i++) {
    C[i * w] = i * SKIP; B[i * w] = 1;
    for (let j = 1; j <= m; j++) {
      const d = Math.abs(ref[i - 1] - ev[j - 1].midi);
      const sub = (d === 0 ? 0 : d % 12 === 0 ? .7 : .9) + (exp ? Math.min(.8, (Math.abs(ev[j - 1].on - exp[i - 1]) / q) * .8) : 0);
      const a = C[(i - 1) * w + j - 1] + sub, b = C[(i - 1) * w + j] + SKIP, c = C[i * w + j - 1] + EXTRA;
      const k = i * w + j; if (a <= b && a <= c) { C[k] = a; B[k] = 0; } else if (b <= c) { C[k] = b; B[k] = 1; } else { C[k] = c; B[k] = 2; }
    }
  }
  // dejar de tocar antes del final no debe desplazar lo ya tocado
  let i = 0; for (let k = 1; k <= n; k++) if (C[k * w + m] < C[i * w + m] - 1e-9) i = k;
  const cost = C[i * w + m], to = new Array<number>(n).fill(-1); let j = m;
  while (i || j) { const b = B[i * w + j]; if (b === 0) { to[i - 1] = j - 1; i--; j--; } else if (b === 1) i--; else j--; }
  return { to, cost };
}
/** Momento esperado de cada nota según el pulso de las notas vecinas bien tocadas (Theil-Sen, sin contar la propia nota). */
function localPulse(pos: number[], to: number[], ref: number[], ev: NoteEvent[]): number[] | null {
  const ok = to.map((j, i) => (j >= 0 && ev[j].midi === ref[i] ? i : -1)).filter(i => i >= 0); if (ok.length < 4) return null;
  return pos.map((p, i) => {
    const near = ok.filter(k => k !== i).sort((a, b) => Math.abs(a - i) - Math.abs(b - i)).slice(0, 8), sl: number[] = [];
    for (let a = 0; a < near.length; a++) for (let b = a + 1; b < near.length; b++) { const d = pos[near[a]] - pos[near[b]]; if (Math.abs(d) > 1e-6) sl.push((ev[to[near[a]]].on - ev[to[near[b]]].on) / d); }
    const s = med(sl); return med(near.map(k => ev[to[k]].on - s * (pos[k] - p)));
  });
}
/** Notas de más. Un trozo breve pegado a la misma nota no cuenta: suele ser un corte de la detección, no del músico. */
function strays(ev: NoteEvent[], to: number[], q: number) {
  const used = new Set(to); let n = 0;
  ev.forEach((e, j) => { const p = ev[j - 1]; if (!used.has(j) && !(p && p.midi === e.midi && e.on - p.off < .03 && e.off - e.on < .6 * q)) n++; });
  return n;
}
/**
 * Compara una toma con el solo. 600 de los 1000 puntos son por las notas y 400 por el ritmo;
 * las notas de más rebajan el total. No juzga la duración ni la dinámica.
 */
export function grade(solo: Solo, instrumentId: string, events: NoteEvent[], o: GradeOptions): Result {
  const notes = place(solo, instrumentId), n = notes.length, pos = schedule(solo, o.bpm).map(t => t.on), quarter = (60 / o.bpm) * (24 / beatTicks(solo.meter));
  const click = o.origin === undefined ? null : pos.map(p => p + o.origin!);
  // tocarlo todo una octava más arriba o más abajo es válido
  let ref = notes.map(x => x.midi), a = align(ref, events, click, quarter);
  for (const sh of [12, -12]) { const r = notes.map(x => x.midi + sh), b = align(r, events, click, quarter); if (b.cost + .15 * events.length < a.cost) { ref = r; a = b; } }
  let to = a.to, exp = click, q = quarter;
  if (!click) {
    exp = localPulse(pos, to, ref, events);
    if (exp) { const d = pos[n - 1] - pos[0]; q = quarter * Math.max(.2, Math.min(5, d ? (exp[n - 1] - exp[0]) / d : 1)); to = align(ref, events, exp, q).to; exp = localPulse(pos, to, ref, events); }
  }
  const good = to.map((j, i) => j >= 0 && events[j].midi === ref[i]), devs = exp ? to.map((j, i) => (good[i] ? events[j].on - exp![i] : NaN)).filter(Number.isFinite) : [];
  // el altavoz y el micrófono añaden un retraso constante que no es culpa del músico
  const lag = click && devs.length >= 4 ? Math.max(-.2, Math.min(.2, med(devs))) : 0;
  const full = .035 + .06 * q, zero = full + .01 + .12 * q;
  let last = -1; to.forEach((j, i) => { if (j >= 0) last = i; });
  const marks: Mark[] = to.map((j, i) => {
    if (j < 0) return { state: o.now !== undefined && (click ? click[i] + .5 * q > o.now : i > last) ? 'pending' : 'missed', timing: 0 };
    if (!good[i]) return { state: 'wrong', event: j, timing: 0 };
    if (!exp) return { state: 'ok', event: j, timing: 0 };
    const dev = events[j].on - exp[i] - lag; return { state: 'ok', event: j, dev, timing: Math.max(0, Math.min(1, (zero - Math.abs(dev)) / (zero - full))) };
  });
  const correct = good.filter(Boolean).length, extras = strays(events, to, q), tsum = marks.reduce((s, x) => s + x.timing, 0);
  const pitch = n ? correct / n : 0, rhythm = correct ? tsum / correct : 0;
  return { marks, extras, correct, pitch, rhythm, last, points: n ? Math.round(((600 * correct + 400 * tsum) / n) * (n / (n + .5 * extras))) : 0 };
}
/** El compás donde más puntos se pierden, o null si no destaca ninguno. */
export function hardestBar(solo: Solo, r: Result): number | null {
  const bar = (solo.meter.num * 96) / solo.meter.den, lost = new Map<number, number>();
  r.marks.forEach((m, i) => { const b = Math.floor(solo.notes[i].tick / bar); lost.set(b, (lost.get(b) ?? 0) + (m.state === 'ok' ? .4 * (1 - m.timing) : 1)); });
  const [b, v] = [...lost].sort((x, y) => y[1] - x[1])[0] ?? [0, 0]; return v >= .4 ? b + 1 : null;
}
