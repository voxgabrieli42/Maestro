import type { Frame } from './pitch.ts';

export interface NoteEvent {
  id: number; on: number; off: number;
  midi: number;          // MIDI real (entero)
  cents: number;         // desviación media respecto al entero
  db: number;            // nivel sostenido
  attack: number;        // nivel máximo en los primeros 120 ms
  tongued: boolean;      // articulada (corte de aire/lengua) o ligada a la anterior
  open?: boolean;        // todavía está sonando
}
export interface SegmenterOptions {
  gateDb: number;        // puerta de ruido absoluta
  minNote: number;       // duración mínima (s)
}
const med = (a: number[]) => { const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };

/** Convierte la secuencia de Frames en notas: cambios de altura, repeticiones articuladas, silencios. */
export class Segmenter {
  readonly notes: NoteEvent[] = [];
  readonly opts: SegmenterOptions;
  noiseDb = -70;
  tuning = 0;            // afinación global estimada, en semitonos
  private F: Frame[] = [];
  private cur: { n: NoteEvent; start: number; p: number; peak: number; mids: number[] } | null = null;
  private cand = -1; private candPitch = 0; private sil = 0; private id = 1;
  private lastOff = -9; private tw = 0; private ts = 0; private quiet: number[] = [];
  private trough = 0; private pend = -1; private pendN = 0; private pendP = 0;
  constructor(o: Partial<SegmenterOptions> = {}) { this.opts = { gateDb: -52, minNote: 0.05, ...o }; }

  get gate() { return Math.max(this.opts.gateDb, this.noiseDb + 9); }

  push(f: Frame) {
    const F = this.F; F.push(f);
    const i = F.length - 1;
    // ruido de fondo: percentil bajo de los tramos sin altura
    if (f.conf < 0.5 && f.db > -90) { this.quiet.push(f.db); if (this.quiet.length > 200) this.quiet.shift(); if (this.quiet.length % 20 === 0) this.noiseDb = Math.min(-38, med(this.quiet)); }
    const c = this.cur;
    const voiced = f.db > this.gate && f.conf > (c ? 0.55 : 0.7) && !(c && f.db < c.peak - 24);
    if (!voiced) {
      this.pendN = 0; this.cand = -1;
      if (c && ++this.sil >= 5) this.close(i - this.sil + 1);
      return;
    }
    if (c) this.sil = 0;
    const p = f.midi - this.tuning;
    if (!c) {
      // comienzo: ~4 frames estables en la misma nota
      if (this.pendN && Math.abs(p - this.pendP) < 0.7) { this.pendN++; this.pendP += (p - this.pendP) * 0.4; }
      else { this.pend = i; this.pendN = 1; this.pendP = p; }
      if (this.pendN >= 5) this.open(this.pend, Math.round(this.pendP), true);
      return;
    }
    c.mids.push(p); c.peak = Math.max(c.peak * 0.999 + f.db * 0.001, f.db);
    c.n.off = f.t;
    // cambio de altura (con histéresis para no confundir el vibrato)
    if (Math.abs(p - c.p) > 0.62) {
      const r = Math.round(p);
      if (this.cand >= 0 && Math.abs(p - this.candPitch) < 0.62) {
        this.candPitch += (p - this.candPitch) * 0.25;
        const need = Math.abs(this.candPitch - c.p) > 11.5 ? 9 : 6;
        if (i - this.cand + 1 >= need && Math.abs(this.candPitch - Math.round(this.candPitch)) < 0.45) this.split(this.cand, Math.round(this.candPitch));
      } else if (r !== c.p) { this.cand = i; this.candPitch = p; }
      return;
    }
    this.cand = -1;
    // misma nota rearticulada: caída breve de energía seguida de una subida mucho más rápida que un vibrato
    if (i - c.start > 9) {
      const lo = Math.max(c.start + 4, i - 22);
      let m = i; for (let k = i; k >= lo; k--) if (F[k].db < F[m].db) m = k;
      if (i - m >= 2 && i - m <= 9) {
        let before = -99; for (let k = Math.max(c.start, m - 22); k < m; k++) before = Math.max(before, F[k].db);
        const rise = f.db - F[m].db, dip = before - F[m].db;
        if (rise > 5 && dip > 5 && f.t - F[m].t < 0.055) this.split(m + 1, c.p, true);
      }
    }
  }
  /** Cierra lo que quede sonando. */
  flush() { if (this.cur) this.close(this.F.length); }

  private open(at: number, p: number, tongued: boolean) {
    const F = this.F, f = F[at];
    const n: NoteEvent = { id: this.id++, on: f.t, off: F[F.length - 1].t, midi: p, cents: 0, db: f.db, attack: f.db, tongued, open: true };
    // el ataque real empieza donde la energía cruza la puerta, antes de que la altura sea estable
    let k = at; while (k > 0 && at - k < 9 && F[k - 1].t > this.lastOff && F[k - 1].db > Math.max(this.gate, F[at].db - 14) && F[k - 1].db <= F[k].db + 1) k--;
    n.on = F[k].t;
    this.notes.push(n);
    this.cur = { n, start: at, p, peak: f.db, mids: [] };
    for (let q = at; q < F.length; q++) { this.cur.mids.push(F[q].midi - this.tuning); this.cur.peak = Math.max(this.cur.peak, F[q].db); }
    this.pendN = 0; this.cand = -1; this.sil = 0;
  }
  private split(at: number, p: number, rearticulated = false) {
    const F = this.F, c = this.cur!;
    // ¿hubo corte de lengua entre ambas notas? caída local de energía alrededor del cambio
    let m = at; for (let k = Math.max(c.start, at - 9); k <= Math.min(F.length - 1, at + 5); k++) if (F[k].db < F[m].db) m = k;
    let a = -99, b = -99;
    for (let k = Math.max(c.start, m - 14); k < m; k++) a = Math.max(a, F[k].db);
    for (let k = m + 1; k < Math.min(F.length, m + 12); k++) b = Math.max(b, F[k].db);
    const tongued = rearticulated || Math.min(a, b) - F[m].db > 4.5;
    this.close(at, tongued ? F[m].t : undefined);
    this.open(at, p, tongued);
    // el origen de una nota ligada es el punto medio del cambio
    const n = this.cur!.n; if (!tongued) n.on = F[at].t; else n.on = Math.min(n.on, F[Math.min(at, m + 1)].t);
    const prev = this.notes[this.notes.length - 2]; if (prev && prev.off > n.on) prev.off = n.on;
  }
  private close(end: number, off?: number) {
    const F = this.F, c = this.cur!, n = c.n; this.cur = null; this.sil = 0; this.cand = -1;
    end = Math.min(end, F.length);
    n.off = off ?? F[Math.max(c.start, end - 1)].t; n.open = false; this.lastOff = n.off;
    this.measure(n, c.start, end);
    const dur = n.off - n.on, L = this.notes, k = L.length - 1;
    const body = F.slice(c.start, end).filter(f => f.conf > 0.5).map(f => f.midi - this.tuning);
    if (!body.length) { L.pop(); return; }
    const s = body.slice().sort((x, y) => x - y);
    const spread = s[Math.floor(s.length * 0.85)] - s[Math.floor(s.length * 0.15)];
    const prev = L[k - 1];
    const joined = prev && n.on - prev.off < 0.03;
    // restos: demasiado corta, o un portamento que solo pasa por esa nota
    if (dur < this.opts.minNote || (dur < 0.1 && spread > 0.55)) {
      L.pop();
      if (joined && prev && !n.tongued) { prev.off = n.off; this.lastOff = n.off; }
      this.glue = { t: n.on, off: n.off, tongued: n.tongued };
      return;
    }
    // afinación global (ponderada por duración)
    const dev = med(body) - n.midi; n.cents = Math.round((dev + this.tuning) * 100);
    if (dur > 0.12) { const w = Math.min(dur, 1); this.tw += w; this.ts += w * (dev + this.tuning); if (this.tw > 1.5) this.tuning = Math.max(-0.45, Math.min(0.45, this.ts / this.tw)); }
  }
  private glue: { t: number; off: number; tongued: boolean } | null = null;
  private measure(n: NoteEvent, a: number, b: number) {
    const F = this.F; let s = 0, w = 0, at = -99;
    for (let k = a; k < b; k++) { const e = 10 ** (F[k].db / 10); s += e; w++; if (F[k].t - n.on < 0.12) at = Math.max(at, F[k].db); }
    n.db = 10 * Math.log10(s / Math.max(1, w) + 1e-12); n.attack = at;
    // si justo antes se descartó un fragmento pegado (raspado/portamento), esta nota hereda su inicio
    const g = this.glue; if (g && Math.abs(g.off - n.on) < 0.03) { n.on = g.t; n.tongued = n.tongued || g.tongued; const p = this.notes[this.notes.indexOf(n) - 1]; if (p && p.off > n.on) p.off = n.on; }
    this.glue = null;
  }
  /** Instantánea para mostrar en vivo (actualiza el nivel de la nota abierta). */
  snapshot(): NoteEvent[] {
    if (this.cur) { const c = this.cur; let s = 0, m = 0, at = -99; for (let k = c.start; k < this.F.length; k++) { s += 10 ** (this.F[k].db / 10); m++; if (this.F[k].t - c.n.on < 0.12) at = Math.max(at, this.F[k].db); } c.n.db = 10 * Math.log10(s / m + 1e-12); c.n.attack = at; }
    return this.notes;
  }
  get now() { return this.F.length ? this.F[this.F.length - 1].t : 0; }
  get last(): Frame | undefined { return this.F[this.F.length - 1]; }
}
