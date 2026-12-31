import { hzToMidi, midiToHz } from './instruments.ts';

export interface Frame { t: number; midi: number; conf: number; db: number; }

/**
 * Seguimiento de altura monofónico en tiempo real (YIN) sobre audio reducido a ~24 kHz.
 * Emite un Frame cada ~5,3 ms.
 */
export class PitchTracker {
  readonly rate: number; readonly hop: number;
  private dec: number; private fir: Float32Array; private inBuf: Float32Array; private inPos = 0; private phase = 0;
  private buf: Float32Array; private len = 0; private base = 0; // base = índice absoluto de buf[0]
  private W: number; private maxLag: number; private minLag: number; private d: Float32Array;
  private rmsHalf: number; private onFrame: (f: Frame) => void; private onAudio?: (b: Float32Array) => void;
  constructor(sampleRate: number, loMidi: number, hiMidi: number, onFrame: (f: Frame) => void, onAudio?: (b: Float32Array) => void) {
    this.onFrame = onFrame; this.onAudio = onAudio;
    this.dec = Math.max(1, Math.round(sampleRate / 24000));
    this.rate = sampleRate / this.dec;
    this.hop = Math.round(this.rate * 0.005333);
    const taps = this.dec === 1 ? 1 : 16 * this.dec + 1;
    this.fir = new Float32Array(taps);
    const fc = 0.45 / this.dec; let s = 0;
    for (let i = 0; i < taps; i++) {
      const x = i - (taps - 1) / 2;
      const h = x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x);
      s += this.fir[i] = h * (taps === 1 ? 1 : 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (taps - 1)));
    }
    for (let i = 0; i < taps; i++) this.fir[i] /= s;
    this.inBuf = new Float32Array(taps);
    this.maxLag = Math.ceil(this.rate / midiToHz(loMidi - 1.2)) + 2;
    this.minLag = Math.max(4, Math.floor(this.rate / midiToHz(hiMidi + 1.5)) - 1);
    this.W = Math.max(Math.round(this.rate * 0.016), Math.round(this.maxLag * 1.15));
    this.d = new Float32Array(this.maxLag + 2);
    this.buf = new Float32Array(16384);
    this.rmsHalf = Math.round(this.rate * 0.006);
  }
  push(x: Float32Array) {
    const out: Float32Array = new Float32Array(Math.ceil((x.length + this.dec) / this.dec)); let n = 0;
    if (this.dec === 1) { out.set(x); n = x.length; }
    else {
      const T = this.fir.length, b = this.inBuf;
      for (let i = 0; i < x.length; i++) {
        b[this.inPos] = x[i]; this.inPos = (this.inPos + 1) % T;
        if (++this.phase === this.dec) {
          this.phase = 0; let s = 0, p = this.inPos;
          for (let k = 0; k < T; k++) { s += b[p] * this.fir[k]; if (++p === T) p = 0; }
          out[n++] = s;
        }
      }
    }
    const o = out.subarray(0, n);
    this.onAudio?.(o);
    let i = 0;
    while (i < n) { const m = Math.min(1024, n - i); this.feed(o.subarray(i, i + m)); i += m; }
  }
  private feed(o: Float32Array) {
    if (this.len + o.length > this.buf.length) { throw new Error('buffer'); }
    this.buf.set(o, this.len); this.len += o.length;
    const need = this.W + this.maxLag + 2; let p = 0;
    while (this.len - p >= need) { this.analyse(p, need); p += this.hop; }
    if (p) { this.buf.copyWithin(0, p, this.len); this.len -= p; this.base += p; }
  }
  private analyse(p: number, need: number) {
    const { buf, W, maxLag, d } = this;
    // Las dos ventanas se abren simétricamente desde el centro para que el instante medido no dependa de la altura.
    const c = p + (need >> 1);
    let e = 0; for (let i = c - this.rmsHalf; i < c + this.rmsHalf; i++) e += buf[i] * buf[i];
    const db = 10 * Math.log10(e / (2 * this.rmsHalf) + 1e-12);
    const t = (this.base + c) / this.rate;
    if (db < -75) { this.onFrame({ t, midi: NaN, conf: 0, db }); return; }
    let run = 0; d[0] = 1;
    let best = -1, bestV = 9, pick = -1;
    for (let lag = 1; lag <= maxLag; lag++) {
      const a = c - ((W + lag) >> 1), b = a + lag; let s = 0;
      for (let i = 0; i < W; i++) { const q = buf[a + i] - buf[b + i]; s += q * q; }
      run += s; d[lag] = run > 0 ? (s * lag) / run : 1;
      if (lag > this.minLag) {
        const v = d[lag - 1];
        if (v < d[lag] && v <= d[lag - 2]) {
          if (v < bestV) { bestV = v; best = lag - 1; }
          if (v < 0.12) { pick = lag - 1; break; }
        }
      }
    }
    if (pick < 0 && best > 0) {
      // sin mínimo claro: el primer mínimo casi tan bueno como el mejor evita errores de octava grave
      pick = best;
      for (let lag = this.minLag; lag < best; lag++) if (d[lag] < d[lag + 1] && d[lag] <= d[lag - 1] && d[lag] < bestV + 0.06) { pick = lag; break; }
    }
    if (pick < 0) { this.onFrame({ t, midi: NaN, conf: 0, db }); return; }
    const y0 = d[pick - 1], y1 = d[pick], y2 = d[pick + 1] || y1, den = y0 - 2 * y1 + y2;
    const lag = pick + (den > 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / den)) : 0);
    this.onFrame({ t, midi: hzToMidi(this.rate / lag), conf: Math.max(0, 1 - y1), db });
  }
}
