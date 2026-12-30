import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
/** Sintetizador de prueba: muestras reales de saxofón (tonejs-instrument-saxophone-mp3) con ligaduras, lengua y dinámica. */
export const SR = 48000;
const DIR = process.env.SAX_DIR ?? '/tmp/dl/sax/package', CACHE = '/tmp/saxcache';
const PC: Record<string, number> = { C: 0, Cs: 1, D: 2, Ds: 3, E: 4, F: 5, Fs: 6, G: 7, Gs: 8, A: 9, As: 10, B: 11 };
export const haveSamples = existsSync(DIR);
const S = new Map<number, Float32Array>();
export function load() {
  if (S.size) return S; mkdirSync(CACHE, { recursive: true });
  for (const f of readdirSync(DIR)) {
    const m = /^([A-G]s?)(\d)\.mp3$/.exec(f); if (!m) continue;
    const midi = PC[m[1]] + 12 * (+m[2] + 1), raw = `${CACHE}/${midi}.raw`;
    if (!existsSync(raw)) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${DIR}/${f}`, '-ac', '1', '-ar', String(SR), '-f', 'f32le', raw]);
    const b = readFileSync(raw); let x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    let pk = 0; for (const v of x) pk = Math.max(pk, Math.abs(v));
    let i = 0; while (i < x.length && Math.abs(x[i]) < pk * 0.05) i++;
    x = x.slice(Math.max(0, i - 200)); for (let k = 0; k < x.length; k++) x[k] /= pk;
    S.set(midi, x);
  }
  return S;
}
export interface TN { on: number; off: number; midi: number; slur?: boolean; gain?: number }
export function rng(seed: number) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());
export function render(notes: TN[], o: { noiseDb?: number; reverb?: boolean; seed?: number } = {}) {
  const smp = load(), R = rng(o.seed ?? 1), end = notes[notes.length - 1].off + 0.6;
  const y = new Float32Array(Math.ceil(end * SR));
  notes.forEach((n, j) => {
    let bm = 0, bd = 99; for (const m of smp.keys()) if (Math.abs(m - n.midi) < bd) { bd = Math.abs(m - n.midi); bm = m; }
    const x = smp.get(bm)!, r = 2 ** ((n.midi - bm) / 12), g = 0.5 * (n.gain ?? 1);
    const next = notes[j + 1], legOut = next?.slur, xf = 0.018 * SR;
    const a = Math.round(n.on * SR) - (n.slur ? xf / 2 : 0), b = Math.round(n.off * SR) + (legOut ? xf / 2 : 0);
    let ph = n.slur ? 0.25 * SR : 0; const rel = legOut ? xf : 0.022 * SR;
    for (let i = Math.max(0, a | 0); i < b && i < y.length; i++) {
      const k = ph | 0; if (k + 1 >= x.length) { ph = Math.max(0, x.length * 0.5); continue; }
      let e = 1; if (n.slur) e = Math.min(1, (i - a) / xf); e *= Math.min(1, (b - i) / rel);
      y[i] += g * e * (x[k] + (ph - k) * (x[k + 1] - x[k])); ph += r;
    }
  });
  if (o.reverb) for (const [dl, g] of [[1499, .25], [2503, .2], [4099, .14], [6007, .1]] as const) for (let i = y.length - 1; i >= dl; i--) y[i] += g * y[i - dl];
  const nz = 10 ** ((o.noiseDb ?? -60) / 20); for (let i = 0; i < y.length; i++) y[i] += nz * (R() * 2 - 1);
  return y;
}
export function writeWav(path: string, x: Float32Array, sr = SR) {
  const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2); writeFileSync(path, b);
}
