import { keyAlter } from '../core/key.ts';
import type { Item, Measure, Score, SNote } from '../core/score.ts';

/** Grabado musical propio sobre Canvas con la fuente Bravura (SMuFL). Unidad: espacio de pentagrama; y=0 en la línea superior. */
const G = {
  treble: '\uE050', treble8vb: '\uE052', bass: '\uE062', alto: '\uE05C', black: '\uE0A4', half: '\uE0A3', whole: '\uE0A2',
  flagU: ['', '\uE240', '\uE242', '\uE244'], flagD: ['', '\uE241', '\uE243', '\uE245'],
  acc: { '-2': '\uE264', '-1': '\uE260', 0: '\uE261', 1: '\uE262', 2: '\uE263' } as Record<string, string>,
  rest: { 1: '\uE4E3', 2: '\uE4E4', 4: '\uE4E5', 8: '\uE4E6', 16: '\uE4E7', 32: '\uE4E8' } as Record<number, string>,
  dot: '\uE1E7', dyn: { pp: '\uE52B', p: '\uE520', mp: '\uE52C', mf: '\uE52D', f: '\uE522', ff: '\uE52F' } as Record<string, string>,
  accentA: '\uE4A0', accentB: '\uE4A1', stacA: '\uE4A2', stacB: '\uE4A3', three: '\uE883',
};
const TOP = { treble: 38, treble8vb: 31, bass: 26, alto: 32 }; // índice diatónico de la línea superior
const CLEFY = { treble: 3, treble8vb: 3, bass: 1, alto: 2 };
const HW = 1.18;
export interface Theme { ink: string; accent: string; soft: string; mark?(note: number): NoteMark | undefined; }
/** Resultado de una nota al practicar. El signo acompaña siempre al color, para no depender solo de él. */
export interface NoteMark { color: string; sign?: 'x' | 'early' | 'late'; }
interface LI { it: Item; x: number; y: number; up: boolean; stem: number; beam: number; flags: number; last?: boolean; }
interface Beam { i0: number; i1: number; up: boolean; y0: number; slope: number; }
export interface Laid { m: Measure; items: LI[]; beams: Beam[]; w: number; key: string; }
export interface Geo { x: number; y: number; up: boolean; tip: number; sys: number; }
export interface Sys { from: number; to: number; x: number[]; stretch: number[]; head: number; w: number; }

export class Engraver {
  score!: Score; laid: Laid[] = []; private cache = new Map<string, Laid>(); live = false;
  setScore(s: Score, live: boolean) {
    this.score = s; this.live = live; const keep = new Map<string, Laid>();
    this.laid = s.measures.map((m, i) => { const last = live && i === s.measures.length - 1; const k = s.instrument.clef + (last ? 'L' : '') + m.hash; const l = keep.get(k) ?? this.cache.get(k) ?? this.layout(m, last, k); keep.set(k, l); return l.m === m ? l : { ...l, m, items: l.items.map((q, j) => ({ ...q, it: (last ? trim(m.items) : m.items)[j] })) }; });
    this.cache = keep;
  }
  private dia(it: Item) { return it.p!.step + 7 * it.p!.octave; }
  private layout(m: Measure, live: boolean, key: string): Laid {
    const top = TOP[this.score.instrument.clef], src = live ? trim(m.items) : m.items; let x = .9;
    const items: LI[] = src.map((it, j) => {
      const acc = it.type === 'note' && it.acc != null ? (it.acc === -2 ? 1.9 : 1.25) : 0; if (acc) x += j ? acc * .8 : acc;
      const y = it.type === 'note' ? (top - this.dia(it)) / 2 : 2, li: LI = { it, x, y, up: y > 2, stem: 0, beam: -1, flags: it.base >= 8 ? Math.log2(it.base) - 2 : 0 };
      const d = it.dur; x += it.full ? 7 : 1.45 + 1.22 * Math.log2(d / 6 + 1) + (it.dots ? .55 : 0) + (it.base >= 8 && it.type === 'note' ? .1 : 0); return li;
    });
    const beams: Beam[] = [];
    for (let a = 0; a < items.length;) {
      const ok = (q: LI) => q.it.type === 'note' && q.flags > 0; if (!ok(items[a])) { a++; continue; }
      let b = a; while (b + 1 < items.length && ok(items[b + 1]) && m.beats[b + 1] === m.beats[a]) b++;
      if (b > a) {
        const g = items.slice(a, b + 1), hi = Math.min(...g.map(q => q.y)), lo = Math.max(...g.map(q => q.y)), up = lo - 2 > 2 - hi || (lo - 2 === 2 - hi && false);
        const dx = g[g.length - 1].x - g[0].x, raw = g[g.length - 1].y - g[0].y; let slope = Math.max(-1, Math.min(1, raw * .4)) / dx;
        const n = Math.max(...g.map(q => q.flags)), len = 3.25 + (n > 1 ? (n - 1) * .55 : 0);
        let y0 = up ? 1e9 : -1e9; for (const q of g) { const t = q.y + (up ? -len : len) - slope * (q.x - g[0].x); y0 = up ? Math.min(y0, t) : Math.max(y0, t); }
        // la barra nunca queda fuera del alcance del pentagrama
        y0 = up ? Math.min(y0, 2.2) : Math.max(y0, 1.8);
        const k = beams.length; beams.push({ i0: a, i1: b, up, y0, slope }); for (const q of g) { q.up = up; q.beam = k; q.stem = y0 + slope * (q.x - g[0].x); }
      }
      a = b + 1;
    }
    for (const q of items) if (q.it.type === 'note' && q.beam < 0 && q.it.base > 1) { const L = 3.5 + (q.flags > 2 ? .7 : 0); q.stem = q.up ? Math.min(q.y - L, 2) : Math.max(q.y + L, 2); }
    return { m, items, beams, w: Math.max(x + .3, 5), key };
  }
  headWidth(time: boolean) { return 3.6 + Math.abs(this.score.key.fifths) * .95 + (time ? 2.6 : .5); }

  /** Reparte los compases en sistemas de ancho `w` (en espacios). Infinity → una sola línea. */
  systems(w: number): Sys[] {
    const out: Sys[] = []; const L = this.laid; let i = 0;
    while (i < L.length) {
      const head = w === Infinity ? 0 : this.headWidth(out.length === 0); let j = i, s = 0;
      while (j < L.length && (j === i || s + L[j].w <= w - head)) s += L[j++].w;
      const final = j === L.length, free = w === Infinity ? 0 : w - head - s, st = w === Infinity || (final && free > .25 * w) ? 1 : (w - head) / s;
      const xs: number[] = [], stretch: number[] = []; let x = head; for (let k = i; k < j; k++) { xs.push(x); stretch.push(st); x += L[k].w * st; }
      out.push({ from: i, to: j, x: xs, stretch, head, w: x }); i = j;
    }
    return out;
  }
  private g(c: CanvasRenderingContext2D, ch: string, x: number, y: number) { c.fillText(ch, x, y); }
  font(c: CanvasRenderingContext2D) { c.font = '4px Bravura'; c.textBaseline = 'alphabetic'; c.textAlign = 'left'; }
  staff(c: CanvasRenderingContext2D, x0: number, x1: number) { c.lineWidth = .11; c.beginPath(); for (let i = 0; i < 5; i++) { c.moveTo(x0, i); c.lineTo(x1, i); } c.stroke(); }
  head(c: CanvasRenderingContext2D, time: boolean) {
    const s = this.score, clef = s.instrument.clef; this.font(c); this.g(c, G[clef], .5, CLEFY[clef]); let x = 3.7;
    const f = s.key.fifths, sharp = [38, 35, 39, 36, 33, 37, 34], flat = [34, 37, 33, 36, 32, 35, 31], off = clef === 'bass' ? -14 : clef === 'alto' ? -7 : clef === 'treble8vb' ? -7 : 0;
    for (let i = 0; i < Math.abs(f); i++) { const d = (f > 0 ? sharp : flat)[i] + off; this.g(c, G.acc[f > 0 ? 1 : -1], x, (TOP[clef] - d) / 2); x += f > 0 ? 1.0 : .9; }
    if (time) { const w = (n: number) => [...String(n)].map(d => String.fromCodePoint(0xe080 + +d)).join(''); const a = w(s.meter.num), b = w(s.meter.den), wa = c.measureText(a).width, wb = c.measureText(b).width, W = Math.max(wa, wb); this.g(c, a, x + .4 + (W - wa) / 2, 1); this.g(c, b, x + .4 + (W - wb) / 2, 3); }
  }
  measure(c: CanvasRenderingContext2D, i: number, x0: number, st: number, th: Theme, hot: number, end: boolean) {
    const L = this.laid[i], N = this.score.notes; this.font(c); const X = (q: LI) => x0 + q.x * st;
    const color = (q: LI) => { const n = q.it.note; const v = n !== undefined && (n === hot || (hot === -1 && this.live && N[n].open)) ? th.accent : n !== undefined ? th.mark?.(n)?.color ?? th.ink : th.ink; c.fillStyle = c.strokeStyle = v; };
    for (const q of L.items) {
      color(q); const x = X(q), it = q.it;
      if (it.type === 'rest') { if (it.full) this.g(c, G.rest[1], x0 + (L.w * st) / 2 - .56, 1); else { this.g(c, G.rest[it.base], x, it.base === 1 ? 1 : 2); if (it.dots) this.g(c, G.dot, x + 1.4, 1.5); } continue; }
      this.g(c, it.base === 1 ? G.whole : it.base === 2 ? G.half : G.black, x, q.y);
      if (it.acc != null) this.g(c, G.acc[it.acc], x - (it.acc === -2 ? 1.85 : it.acc === 0 ? .95 : 1.2), q.y);
      if (it.dots) this.g(c, G.dot, x + (it.base === 1 ? 2 : 1.55), Number.isInteger(q.y) ? q.y - .5 : q.y);
      c.lineWidth = .16; const hw = it.base === 1 ? 1.69 : HW; c.beginPath(); for (let l = -1; l >= q.y; l--) { c.moveTo(x - .35, l); c.lineTo(x + hw + .35, l); } for (let l = 5; l <= q.y; l++) { c.moveTo(x - .35, l); c.lineTo(x + hw + .35, l); } c.stroke();
      if (it.base > 1) {
        const sx = q.up ? x + HW - .06 : x + .06; let tip = q.stem;
        if (q.beam >= 0) { const b = L.beams[q.beam]; tip = b.y0 + b.slope * (q.x - L.items[b.i0].x); }
        c.lineWidth = .12; c.beginPath(); c.moveTo(sx, q.y + (q.up ? -.17 : .17)); c.lineTo(sx, tip); c.stroke();
        if (q.beam < 0 && q.flags) this.g(c, (q.up ? G.flagU : G.flagD)[q.flags], sx - .06, tip);
      }
      const n = N[it.note!]; if (!it.tieIn) { this.artic(c, n, x, q); const s = th.mark?.(it.note!)?.sign; if (s) this.sign(c, s, x + HW / 2, Math.min(-1.5, q.y - 1.8, q.up && it.base > 1 ? q.stem - 1 : 0)); }
    }
    c.fillStyle = c.strokeStyle = th.ink;
    for (const b of L.beams) {
      const g = L.items.slice(b.i0, b.i1 + 1), sx = (q: LI) => X(q) + (b.up ? HW - .12 : 0), Y = (q: LI) => b.y0 + b.slope * (q.x - g[0].x), dir = b.up ? 1 : -1;
      const bar = (xa: number, ya: number, xb: number, yb: number, lv: number) => { const o = dir * lv * .75; c.beginPath(); c.moveTo(xa, ya + o); c.lineTo(xb + .12, yb + o); c.lineTo(xb + .12, yb + o + dir * .5); c.lineTo(xa, ya + o + dir * .5); c.fill(); };
      bar(sx(g[0]), Y(g[0]), sx(g[g.length - 1]), Y(g[g.length - 1]), 0);
      for (let lv = 1; lv < 3; lv++) for (let k = 0; k < g.length; k++) if (g[k].flags > lv) {
        let e = k; while (e + 1 < g.length && g[e + 1].flags > lv) e++;
        if (e > k) bar(sx(g[k]), Y(g[k]), sx(g[e]), Y(g[e]), lv);
        else { const back = k > 0, o = g[back ? k - 1 : k + 1], f = 1.05 / Math.abs(sx(o) - sx(g[k])), xs = sx(g[k]), ys = Y(g[k]), xo = xs + (sx(o) - xs) * f, yo = ys + (Y(o) - ys) * f; back ? bar(xo, yo, xs, ys, lv) : bar(xs, ys, xo, yo, lv); }
        k = e;
      }
    }
    // tresillos
    for (let a = 0; a < L.items.length; a++) if (L.items[a].it.tuplet) {
      const beat = Math.floor(L.items[a].it.tick / 24); let b = a; while (b + 1 < L.items.length && L.items[b + 1].it.tuplet && Math.floor(L.items[b + 1].it.tick / 24) === beat) b++;
      const g = L.items.slice(a, b + 1), up = g.filter(q => q.it.type === 'note').every(q => q.up) , xa = X(g[0]), xb = X(g[g.length - 1]) + HW, full = g.every(q => q.beam >= 0 && q.beam === g[0].beam);
      const tips = g.map(q => q.it.type === 'rest' ? (up ? .5 : 3.5) : q.beam >= 0 ? L.beams[q.beam].y0 + L.beams[q.beam].slope * (q.x - L.items[L.beams[q.beam].i0].x) : q.stem);
      const y = up ? Math.min(...tips, -.3) - .55 : Math.max(...tips, 4.3) + 1.75; this.g(c, G.three, (xa + xb) / 2 - .6, y);
      if (!full) { const yb = y - .7, h = up ? .6 : -.6; c.lineWidth = .14; c.beginPath(); c.moveTo(xa - .1, yb + h); c.lineTo(xa - .1, yb); c.lineTo((xa + xb) / 2 - .9, yb); c.moveTo((xa + xb) / 2 + .9, yb); c.lineTo(xb + .1, yb); c.lineTo(xb + .1, yb + h); c.stroke(); }
      a = b;
    }
    const xe = x0 + L.w * st, last = i === this.laid.length - 1; if (last && this.live) return;
    c.lineWidth = .16; c.beginPath(); if (last && end) { c.moveTo(xe - .9, 0); c.lineTo(xe - .9, 4); c.stroke(); c.fillRect(xe - .5, 0, .5, 4); } else { c.moveTo(xe, -.05); c.lineTo(xe, 4.05); c.stroke(); }
  }
  /** ✕ nota equivocada u olvidada, ‹ antes de tiempo, › tarde. */
  private sign(c: CanvasRenderingContext2D, s: NonNullable<NoteMark['sign']>, x: number, y: number) {
    const r = .42; c.lineWidth = .2; c.beginPath();
    if (s === 'x') { c.moveTo(x - r, y - r); c.lineTo(x + r, y + r); c.moveTo(x + r, y - r); c.lineTo(x - r, y + r); }
    else { const d = s === 'early' ? 1 : -1; c.moveTo(x + d * r * .6, y - r); c.lineTo(x - d * r * .6, y); c.lineTo(x + d * r * .6, y + r); }
    c.stroke();
  }
  private artic(c: CanvasRenderingContext2D, n: SNote, x: number, q: LI) {
    const below = q.up; let y = q.y + (below ? 1 : -1);
    if (n.staccato) { if (y > 0 && y < 4 && Number.isInteger(y)) y += below ? .5 : -.5; this.g(c, below ? G.stacB : G.stacA, x + HW / 2 - .17, y + (below ? .17 : -.17)); y += below ? .8 : -.8; }
    if (n.accent) { y = below ? Math.max(y, 4.6) : Math.min(y, -.6); this.g(c, below ? G.accentB : G.accentA, x + HW / 2 - .68, y); }
  }
  /** Ligaduras, dinámicas y reguladores: dependen de la posición de varias notas. */
  spanners(c: CanvasRenderingContext2D, sys: Sys, th: Theme) {
    const N = this.score.notes, geo = new Map<number, { x: number; y: number; up: boolean; tip: number }>(); let low = 6.4;
    const ties: [number, number, number, boolean][] = []; let open: { x: number; y: number; up: boolean } | null = null; const endX = sys.w;
    for (let k = sys.from; k < sys.to; k++) { const L = this.laid[k], x0 = sys.x[k - sys.from], st = sys.stretch[k - sys.from];
      for (const q of L.items) if (q.it.type === 'note') { const x = x0 + q.x * st, tip = q.beam >= 0 ? L.beams[q.beam].y0 + L.beams[q.beam].slope * (q.x - L.items[L.beams[q.beam].i0].x) : q.stem || q.y;
        if (!geo.has(q.it.note!)) geo.set(q.it.note!, { x, y: q.y, up: q.up, tip }); low = Math.max(low, q.y + 2.4, q.up ? 0 : tip + 1.9);
        if (q.it.tieIn) { if (open) ties.push([open.x + HW + .1, x - .1, q.y, open.up]); else ties.push([Math.max(sys.head - 1.2, x - 2), x - .1, q.y, q.up]); } open = q.it.tieOut ? { x, y: q.y, up: q.up } : null; } }
    if (open) ties.push([(open as { x: number }).x + HW + .1, endX - .1, (open as { y: number }).y, (open as { up: boolean }).up]);
    c.fillStyle = c.strokeStyle = th.ink;
    const arc = (xa: number, ya: number, xb: number, yb: number, h: number) => { const d = Math.max(.3, (xb - xa) * .25), t = .2 * Math.sign(h); c.lineWidth = .08; c.beginPath(); c.moveTo(xa, ya); c.bezierCurveTo(xa + d, ya + h, xb - d, yb + h, xb, yb); c.bezierCurveTo(xb - d, yb + h - t, xa + d, ya + h - t, xa, ya); c.fill(); c.stroke(); };
    for (const [xa, xb, y, up] of ties) arc(xa, y + (up ? .55 : -.55), Math.max(xb, xa + .8), y + (up ? .55 : -.55), up ? .75 : -.75);
    const idx = [...geo.keys()].sort((a, b) => a - b); if (!idx.length) return; const first = idx[0], lastN = idx[idx.length - 1];
    for (let i = first; i <= lastN; i++) {
      if (!N[i].slurOut || (N[i].slurIn && i > first && !(brk(N, i, this.score.barLen)))) continue;
      let j = i; while (j < N.length - 1 && N[j].slurOut && !(j > i && brk(N, j, this.score.barLen))) j++;
      const cont0 = N[i].slurIn && i === first && !brk(N, i, this.score.barLen), e = Math.min(j, lastN), A = geo.get(i)!, B = geo.get(e)!;
      const seg: { x: number; y: number; up: boolean; tip: number }[] = []; for (let k = i; k <= e; k++) seg.push(geo.get(k)!);
      const below = seg.every(s => s.up), sg = below ? 1 : -1;
      const edge = (s: { y: number; up: boolean; tip: number }) => (below ? s.y + .95 : (s.up ? s.tip : s.y) - .8);
      const xa = cont0 ? A.x - 1.4 : A.x + (!below && A.up ? HW : HW / 2), xb = j > lastN ? endX - .2 : B.x + (!below && B.up ? HW : HW / 2), ya = edge(A), yb = edge(B);
      if (xb - xa < .5) continue;
      let h = Math.min(2.2, .7 + (xb - xa) * .06); for (const s of seg.slice(1, -1)) { const u = (s.x + .6 - xa) / (xb - xa), base = ya + (yb - ya) * u, need = (edge(s) - base) * sg + .25; if (need > 0) h = Math.max(h, need / Math.max(.35, 3 * u * (1 - u))); }
      arc(xa, ya, xb, yb, sg * Math.min(h, 6));
    }
    this.font(c); const y = Math.min(low + .8, 11);
    for (const i of idx) if (N[i].dyn) this.g(c, G.dyn[N[i].dyn!], geo.get(i)!.x - .5, y);
    c.lineWidth = .15;
    for (const h of this.score.hairpins) { if (h.to < first || h.from > lastN) continue; const xa = h.from < first ? sys.head : geo.get(h.from)!.x + (N[h.from].dyn ? 2.6 : 0), xb = h.to > lastN ? endX - .4 : geo.get(h.to)!.x - .9; if (xb - xa < 1.6) continue; const o = .62; c.beginPath(); if (h.cresc) { c.moveTo(xb, y - .5 - o); c.lineTo(xa, y - .5); c.lineTo(xb, y - .5 + o); } else { c.moveTo(xa, y - .5 - o); c.lineTo(xb, y - .5); c.lineTo(xa, y - .5 + o); } c.stroke(); }
  }
  /** Dibuja un sistema completo; el contexto ya está escalado a espacios y situado en (0, línea superior). */
  system(c: CanvasRenderingContext2D, sys: Sys, th: Theme, o: { hot: number; time: boolean; view?: [number, number]; end: boolean; staffTo?: number }) {
    c.strokeStyle = c.fillStyle = th.ink; const v = o.view ?? [-1e9, 1e9];
    this.staff(c, Math.max(0, v[0]), o.staffTo ?? sys.w); if (sys.head) this.head(c, o.time);
    for (let k = sys.from; k < sys.to; k++) { const x = sys.x[k - sys.from], st = sys.stretch[k - sys.from]; if (x > v[1] || x + this.laid[k].w * st < v[0]) continue; this.measure(c, k, x, st, th, o.hot, o.end); }
    this.spanners(c, sys, th);
  }
  /** Posición x (en espacios) de una nota dentro de un sistema. */
  noteX(sys: Sys, note: number): number | null { for (let k = sys.from; k < sys.to; k++) for (const q of this.laid[k].items) if (q.it.note === note) return sys.x[k - sys.from] + q.x * sys.stretch[k - sys.from]; return null; }
}
const trim = (a: Item[]) => { let n = a.length; while (n && a[n - 1].type === 'rest') n--; return n ? a.slice(0, n) : a.slice(0, 1); };
const brk = (N: SNote[], j: number, bar: number) => { // frases muy largas: partir la ligadura al comenzar cada dos compases
  let s = j; while (s > 0 && N[s].slurIn) s--; const b = Math.floor(N[j].tick / (2 * bar)), p = Math.floor((N[j - 1]?.tick ?? 0) / (2 * bar)); let e = j; while (N[e]?.slurOut) e++; return N[e] && N[Math.min(e, N.length - 1)].tick - N[s].tick > 2 * bar && b !== p; };
void keyAlter;
