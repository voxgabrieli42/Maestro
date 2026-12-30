/**
 * Escriba rítmico: decide a la vez el pulso y el lugar de cada nota dentro del compás
 * con una búsqueda por haz sobre hipótesis (duración del pulso, posición).
 * 24 divisiones por pulso. En compás compuesto el pulso es la negra con puntillo.
 */
export type Grid = 'eighth' | 'sixteenth' | 'thirtysecond';
export type Feel = 'straight' | 'swing' | 'compound';
export interface RhythmOptions {
  grid: Grid; triplets: boolean; feel: Feel;
  bpm?: number;          // pulso fijo (metrónomo)
  hintBpm?: number;      // orientación del pulso automático
  origin?: number;       // instante del primer tiempo fuerte (con metrónomo)
}
export interface Onset { on: number; off: number; db: number; attack: number; }
export interface Decoded { pos: number[]; period: number[]; time: number[]; cost: number; perNote: number; }
export const T = 24;
interface Hyp { P: number; lp: number; t: number; pos: number; type: number; cost: number; prev: Hyp | null; n: number; }

function positions(o: RhythmOptions): [number, number, number][] { // [división, coste, tipo 0=cualquiera 1=binario 2=ternario]
  if (o.feel === 'compound') {
    const r: [number, number, number][] = [[0, 0, 0], [8, .55, 0], [16, .55, 0]];
    if (o.grid !== 'eighth') r.push([4, 1.7, 0], [12, 1.7, 0], [20, 1.5, 0]);
    return r;
  }
  const r: [number, number, number][] = [[0, 0, 0], [12, .55, 1]];
  if (o.grid !== 'eighth') { const s = o.feel === 'swing' ? .9 : 0; r.push([6, 1.55 + s, 1], [18, 1.35 + s, 1]); }
  if (o.grid === 'thirtysecond') r.push([3, 3.2, 1], [9, 3.4, 1], [15, 3.2, 1], [21, 3, 1]);
  if (o.triplets) { const s = o.feel === 'swing' ? .5 : 0; r.push([8, 1.6 + s, 2], [16, 1.9 + s * 3, 2]); }
  return r;
}
const SW = 15.2; // con swing, la segunda corchea cae ~63 % del pulso
const warp = (p: number, swing: boolean) => !swing ? p : p <= 12 ? (p * SW) / 12 : SW + ((p - 12) * (24 - SW)) / 12;

export class RhythmDecoder {
  readonly o: RhythmOptions;
  private grid: [number, number, number][];
  private H: Hyp[] = [];
  private sw: boolean; private lastOnset: Onset | null = null; count = 0;
  constructor(o: RhythmOptions) { this.o = o; this.grid = positions(o); this.sw = o.feel === 'swing'; }

  private perf(pos: number, type: number) { const b = Math.floor(pos / T), r = pos - b * T; return b * T + (type === 2 ? r : warp(r, this.sw)); }

  add(x: Onset) {
    if (!this.H.length) this.init(x); else this.step(x);
    this.lastOnset = x; this.count++;
  }
  private init(x: Onset) {
    const { o } = this;
    if (o.bpm) {
      const P = 60 / o.bpm, org = o.origin ?? x.on;
      // con metrónomo aceptamos un retraso constante (latencia de audio) de −60…+260 ms
      for (const lag of o.origin === undefined ? [0] : [-.04, 0, .04, .08, .12, .16, .2, .24]) {
        const rel = (x.on - org - lag) / P, b0 = Math.floor(rel);
        for (let b = b0 - 1; b <= b0 + 1; b++) for (const [d, c, ty] of this.grid) {
          const pos = b * T + d, r = (rel * T - this.perf(pos, ty)) / T * P;
          if (Math.abs(r) < .12) this.H.push({ P, lp: 0, t: x.on - r * .7, pos, type: ty, cost: c + (r * r) / (2 * .03 ** 2) + Math.max(0, Math.abs(lag - .04) - .06) * 12, prev: null, n: 1 });
        }
      }
      if (this.H.length) return;
      this.H.push({ P, lp: 0, t: x.on, pos: 0, type: 0, cost: 0, prev: null, n: 1 }); return;
    }
    const lo = Math.log(.25), hi = Math.log(o.feel === 'compound' ? 1.7 : 1.35), N = 64;
    for (let i = 0; i < N; i++) {
      const lp = lo + ((hi - lo) * i) / (N - 1), P = Math.exp(lp);
      for (const [d, c, ty] of this.grid) if (c < 1.7) this.H.push({ P, lp, t: x.on, pos: d, type: ty, cost: d ? c + 2 : 0, prev: null, n: 1 });
    }
  }
  private tempoCost(P: number, n: number) {
    const o = this.o, c = o.hintBpm ? 60 / o.hintBpm : o.feel === 'compound' ? .8 : .53;
    const z = Math.log2(P / c), w = o.hintBpm ? 3 : .55;
    return w * z * z * (n < 40 ? 1 : .6);
  }
  private step(x: Onset) {
    const fixed = !!this.o.bpm, best = new Map<number, Hyp>(), prevOn = this.lastOnset!;
    const legato = Math.min(1, (prevOn.off - prevOn.on) / Math.max(.02, x.on - prevOn.on));
    const accent = x.attack - prevOn.attack;
    for (const h of this.H) {
      const dt = x.on - h.t, dBeats = dt / h.P;
      if (dBeats <= 0) continue;
      const sig = Math.sqrt(.019 ** 2 + (.045 * dt) ** 2 + (fixed ? 0 : 0) + (dBeats > 4 ? (.03 * dt) ** 2 : 0));
      const span = (3.6 * sig) / h.P * T;
      const from = this.perf(h.pos, h.type), target = from + dBeats * T;
      const b0 = Math.floor((target - span) / T), b1 = Math.min(b0 + 3, Math.floor((target + span) / T)), hb = Math.floor(h.pos / T);
      for (let b = Math.max(hb, b0); b <= b1; b++) for (const [d, c, ty] of this.grid) {
        const pos = b * T + d; if (pos <= h.pos) continue;
        const same = b === hb;
        if (same && ty && h.type && ty !== h.type) continue;
        const q = this.perf(pos, ty), r = ((target - q) / T) * h.P;
        if (Math.abs(r) > 3.6 * sig) continue;
        const db = (pos - h.pos) / T;
        let cost = h.cost + (r * r) / (2 * sig * sig) + Math.log(sig / .019) * .3 + c + .42 * Math.min(3, Math.floor(pos / T) - hb);
        // un tresillo incompleto o aislado es menos probable que uno completo
        if (ty === 2 && d === 16 && !(same && h.pos % T === 8)) cost += this.sw ? 1.6 : 1;
        if (!same && h.type === 2 && h.pos % T === 8) cost += .7;
        if (this.o.feel === 'compound' && d === 16 && !same) cost += .3;
        // las notas largas y acentuadas tienden a empezar en el pulso
        if (db >= 1 && h.pos % T !== 0) cost += .35 * legato * Math.min(2, db);
        if (accent > 4 && d !== 0) cost += .25;
        if (d === 0 && accent > 4) cost -= .15;
        const dur = this.perf(pos, ty) - from;
        let P = h.P, lp = h.lp, t = h.t + (dur / T) * h.P;
        if (fixed) t += .12 * r;
        else {
          const g = Math.min(.22, .1 + .06 * db) * (h.n < 6 ? 2 : 1);
          P *= 1 + Math.max(-.12, Math.min(.12, (g * r) / Math.max(.12, (dur / T) * h.P)));
          if (P < .23 || P > 1.8) continue;
          lp = Math.log(P); cost += this.tempoCost(P, h.n) + Math.abs(lp - h.lp) * 3;
          t += .45 * r;
        }
        const key = pos * 4096 + (ty * 1024) + (fixed ? 0 : Math.round((lp + 2) * 55));
        const o = best.get(key);
        if (!o || cost < o.cost) best.set(key, { P, lp, t, pos, type: same ? Math.max(ty, h.type) : ty, cost, prev: h, n: h.n + 1 });
      }
    }
    let L = [...best.values()];
    if (!L.length) { // hueco inesperado: seguir en el pulso más cercano
      const h = this.top()!; const beats = Math.max(1, Math.round((x.on - h.t) / h.P));
      L = [{ ...h, t: x.on, pos: (Math.floor(h.pos / T) + beats) * T, type: 0, cost: h.cost + 8, prev: h, n: h.n + 1 }];
    }
    L.sort((a, b) => a.cost - b.cost);
    const lim = L[0].cost + 14, max = this.count < 10 ? 500 : 160;
    this.H = L.slice(0, max).filter(h => h.cost < lim);
  }
  private top() { let b: Hyp | null = null; for (const h of this.H) if (!b || h.cost < b.cost) b = h; return b; }
  result(): Decoded {
    const pos: number[] = [], period: number[] = [], time: number[] = []; const h0 = this.top();
    for (let h = h0; h; h = h.prev) { pos.push(h.pos); period.push(h.P); time.push(h.t); }
    return { pos: pos.reverse(), period: period.reverse(), time: time.reverse(), cost: h0?.cost ?? 0, perNote: (h0?.cost ?? 0) / Math.max(1, this.count) };
  }
}
