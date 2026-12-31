import { gauss, rng, type TN } from './synth.ts';
/** Piezas de prueba en notación compacta: "nota:duración" (duración en negras; r = silencio; _ = ligada a la anterior; ! = staccato; > = acento). */
export interface Piece { name: string; meter: [number, number]; key: number; bpm: number; swing?: boolean; src: string; pickup?: number }
export const PIECES: Piece[] = [
  { name: 'Himno a la alegría', meter: [4, 4], key: 2, bpm: 112, src: 'F#4:1 F#4:1 G4:1 A4:1 A4:1 G4:1 F#4:1 E4:1 D4:1 D4:1 E4:1 F#4:1 F#4:1.5 E4:.5 E4:2 F#4:1 F#4:1 G4:1 A4:1 A4:1 G4:1 F#4:1 E4:1 D4:1 D4:1 E4:1 F#4:1 E4:1.5 D4:.5 D4:2 E4:1 E4:1 F#4:1 D4:1 E4:1 F#4:.5 _G4:.5 F#4:1 D4:1 E4:1 F#4:.5 _G4:.5 F#4:1 E4:1 D4:1 E4:1 A3:2' },
  { name: 'Minueto en sol', meter: [3, 4], key: 1, bpm: 126, src: 'D5:1 G4:.5 _A4:.5 _B4:.5 _C5:.5 D5:1 G4:1! G4:1! E5:1 C5:.5 _D5:.5 _E5:.5 _F#5:.5 G5:1 G4:1! G4:1! C5:1 D5:.5 _C5:.5 _B4:.5 _A4:.5 B4:1 C5:.5 _B4:.5 _A4:.5 _G4:.5 F#4:1 G4:.5 _A4:.5 _B4:.5 _G4:.5 A4:3 D5:1 G4:.5 _A4:.5 _B4:.5 _C5:.5 D5:1 G4:1! G4:1! E5:1 C5:.5 _D5:.5 _E5:.5 _F#5:.5 G5:1 G4:1! G4:1! C5:1 D5:.5 _C5:.5 _B4:.5 _A4:.5 B4:1 C5:.5 _B4:.5 _A4:.5 _G4:.5 A4:1 B4:.5 _A4:.5 _G4:.5 _F#4:.5 G4:3' },
  { name: 'Giga 6/8', meter: [6, 8], key: 2, bpm: 96, src: 'D4:.5 _F#4:.5 _A4:.5 D5:.5 _A4:.5 _F#4:.5 G4:.5 _B4:.5 _D5:.5 B4:.5 _G4:.5 _B4:.5 A4:.5 _F#4:.5 _D4:.5 F#4:1 A4:.5 E4:1.5 A3:1 A3:.5 D4:.5 _F#4:.5 _A4:.5 D5:.5 _A4:.5 _F#4:.5 G4:.5 _B4:.5 _D5:.5 B4:.5 _G4:.5 _B4:.5 A4:.5 _F#4:.5 _D4:.5 E4:.5 _C#4:.5 _E4:.5 D4:1.5 D4:1.5' },
  { name: 'Semicorcheas (estilo barroco)', meter: [4, 4], key: 0, bpm: 84, src: 'C4:.25 _E4:.25 _G4:.25 _C5:.25 B4:.5 _G4:.5 A4:.25 _F4:.25 _D4:.25 _F4:.25 G4:1 E4:.25 _F4:.25 _G4:.25 _A4:.25 G4:.5 _E4:.5 F4:.25 _E4:.25 _D4:.25 _C4:.25 D4:1 E4:.5 _G4:.25 _E4:.25 C4:.5 _E4:.25 _C4:.25 A3:.5 C4:.5 F4:.75 _E4:.25 D4:.25 _E4:.25 _F4:.25 _D4:.25 B3:.5 G3:.5 C4:2' },
  { name: 'Solo con swing', meter: [4, 4], key: -1, bpm: 138, swing: true, src: 'r:.5 C4:.5 _E4:.5 _G4:.5 _A4:1! A#4:.5 _A4:.5 G4:.5 _E4:.5 _F4:1.5 r:.5 A3:.5 _C4:.5 D4:.5 _F4:.5 _A4:.5 _C5:.5 _B4:.5 _A#4:.5 _A4:.5 _F4:.5 G4:2 r:1 A4:.5 _G#4:.5 G4:.5 _A#4:.5 _D5:.5 _C5:.5 _A4:1 F4:.5 D4:1.5 C4:1! r:.5 E4:.5 _F4:.5 _A4:.5 _C5:.5 _E5:.5 _D5:.5 _C5:.5 _A4:.5 _F4:.5 G4:.5 _A#4:.5 _A4:.5 _E4:.5 F4:2' },
  { name: 'Balada con tresillos', meter: [4, 4], key: -2, bpm: 72, src: 'D4:1.5 _F4:.5 A#4:1 A4:.3333 _G4:.3333 _F4:.3334 G4:2 r:.5 D#4:.5 _F4:.5 _G4:.5 A4:1.5 _C5:.5 A#4:.3333 _A4:.3333 _G4:.3334 F4:1 D4:3 r:1 C4:.5 _D4:.5 _D#4:.5 _F4:.5 G4:1 F4:.3333 _D#4:.3333 _D4:.3334 C4:1.5 _D4:.5 A#3:2' },
];
/** Melodías tradicionales (dominio público) para medir la detección de compás, con y sin anacrusa. */
export const METER_PIECES: Piece[] = [
  { name: 'When the Saints', meter: [4, 4], key: 0, bpm: 150, pickup: 1, src: 'r:1 C4:1 E4:1 F4:1 G4:4 r:1 C4:1 E4:1 F4:1 G4:4 r:1 C4:1 E4:1 F4:1 G4:2 E4:2 C4:2 E4:2 D4:4 r:1 E4:1 E4:1 D4:1 C4:3 C4:1 E4:2 G4:1 G4:1 G4:1 F4:3 r:1 E4:1 F4:1 G4:2 E4:2 C4:2 D4:2 C4:4' },
  { name: 'Estrellita', meter: [4, 4], key: 0, bpm: 110, src: 'C4:1 C4:1 G4:1 G4:1 A4:1 A4:1 G4:2 F4:1 F4:1 E4:1 E4:1 D4:1 D4:1 C4:2 G4:1 G4:1 F4:1 F4:1 E4:1 E4:1 D4:2 G4:1 G4:1 F4:1 F4:1 E4:1 E4:1 D4:2' },
  { name: 'Amazing Grace', meter: [3, 4], key: -1, bpm: 92, pickup: 2, src: 'r:2 C4:1 F4:2 A4:.5 _F4:.5 A4:2 G4:1 F4:2 D4:1 C4:2 C4:1 F4:2 A4:.5 _F4:.5 A4:2 G4:1 C5:5 A4:1 C5:2 A4:.5 _F4:.5 A4:2 G4:1 F4:2 D4:1 C4:2 C4:1 F4:2 A4:.5 _F4:.5 A4:2 G4:1 F4:5' },
  { name: 'Cumpleaños feliz', meter: [3, 4], key: -1, bpm: 110, pickup: 2, src: 'r:2 C4:.75 C4:.25 D4:1 C4:1 F4:1 E4:2 C4:.75 C4:.25 D4:1 C4:1 G4:1 F4:2 C4:.75 C4:.25 C5:1 A4:1 F4:1 E4:1 D4:1 A#4:.75 A#4:.25 A4:1 F4:1 G4:1 F4:2' },
  { name: 'Vals', meter: [3, 4], key: 1, bpm: 150, src: 'G4:2 B4:1 D5:2 B4:1 A4:1 B4:1 C5:1 B4:3 A4:2 C5:1 E5:2 C5:1 B4:1 C5:1 A4:1 G4:3 D5:2 B4:1 G4:2 B4:1 C5:1 B4:1 A4:1 F#4:3 A4:1 B4:1 C5:1 D5:2 F#4:1 G4:3 G4:3' },
  { name: 'Frère Jacques', meter: [4, 4], key: -1, bpm: 120, src: 'F4:1 G4:1 A4:1 F4:1 F4:1 G4:1 A4:1 F4:1 A4:1 A#4:1 C5:2 A4:1 A#4:1 C5:2 C5:.5 D5:.5 C5:.5 A#4:.5 A4:1 F4:1 C5:.5 D5:.5 C5:.5 A#4:.5 A4:1 F4:1 F4:1 C4:1 F4:2 F4:1 C4:1 F4:2' },
];
const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export interface Truth { notes: TN[]; beats: number[]; written: number[] }
/** Interpreta una pieza con desviaciones humanas. `sounding` = transposición aplicada al sonido (tenor: las piezas ya están a altura real). */
export function perform(p: Piece, o: { seed?: number; jitter?: number; drift?: number; shift?: number; reps?: number; start?: number } = {}): Truth {
  const R = rng(o.seed ?? 1), jit = o.jitter ?? .012, notes: TN[] = [], beats: number[] = [], written: number[] = [];
  let b = 0, t = o.start ?? 1, P = 60 / p.bpm * (p.meter[1] === 8 ? 2 / 3 : 1), tempo = 0, last = 0; // P = negra
  const time = (q: number) => { // avance con deriva lenta del tempo
    while (last + 1e-6 < q) { const s = Math.min(.25, q - last); tempo = tempo * .985 + (o.drift ?? .004) * gauss(R); t += s * P * (1 + tempo); last += s; } return t;
  };
  const sw = (q: number) => { if (!p.swing) return q; const f = Math.floor(q + 1e-6), r = q - f; return f + (r <= .5 ? r * 1.27 : .635 + (r - .5) * .73); };
  for (let k = 0; k < (o.reps ?? 1); k++) for (const w of p.src.split(/\s+/)) {
    const m = /^(_?)([A-G])(#?)(\d):([\d.]+)([!>]*)$/.exec(w); if (!m) { b += +w.split(':')[1]; b = Math.round(b * 48) / 48; continue; }
    const d = +m[5], on = time(sw(b)) + gauss(R) * jit; const e = b + d;
    const midi = PC[m[2]] + (m[3] ? 1 : 0) + 12 * (+m[4] + 1) + (o.shift ?? 0), slur = !!m[1];
    const nom = (sw(e) - sw(b)) * P, off = on + (m[6].includes('!') ? nom * .35 : Math.max(.05, nom - .035));
    if (slur && notes.length) notes[notes.length - 1].off = on;
    const beat = p.meter[1] === 8 ? b % 1.5 === 0 : b % 1 === 0, down = b % (p.meter[0] * 4 / p.meter[1]) === 0;
    notes.push({ on, off, midi, slur, gain: (m[6].includes('>') ? 1.6 : 1) * (.5 + (down ? .1 : beat ? .04 : 0) + .06 * gauss(R)) });
    beats.push(b); written.push(midi); b = Math.round(e * 48) / 48;
  }
  for (let i = 1; i < notes.length; i++) if (notes[i - 1].off > notes[i].on) notes[i - 1].off = notes[i].on;
  return { notes, beats, written };
}
