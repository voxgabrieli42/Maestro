import type { Solo } from './practice.ts';
import type { FixedNote, Meter } from './score.ts';
const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** "nota:duración" en negras; r = silencio; _ = ligada a la anterior; ! = staccato; > = acento. `start`: negras de silencio antes de la anacrusa. */
export function parseNotes(src: string, start = 0, shift = 0): FixedNote[] {
  let t = start; const out: FixedNote[] = [];
  for (const w of src.trim().split(/\s+/)) {
    const m = /^(_?)(?:r|([A-G])([#b]?)(\d)):([\d.]+)(!?)(>?)$/.exec(w); if (!m) throw new Error(`Nota no válida: ${w}`);
    const a = Math.round(t * 24); t += +m[5]; const b = Math.round(t * 24);
    if (m[2]) out.push({ tick: a, dur: b - a, midi: PC[m[2]] + (m[3] === '#' ? 1 : m[3] === 'b' ? -1 : 0) + 12 * (+m[4] + 1) + shift, slur: !!m[1], staccato: !!m[6], accent: !!m[7] });
  }
  return out;
}
const S = (id: string, title: string, by: string, num: number, den: number, fifths: number, bpm: number, src: string, o: { swing?: boolean; start?: number; shift?: number } = {}): Solo =>
  ({ id, title, by, meter: { num, den } as Meter, fifths, minor: false, bpm, swing: !!o.swing, written: true, notes: parseNotes(src, o.start, o.shift) });
/** Solos incluidos: melodías de dominio público y estudios propios. Del más fácil al más difícil. */
export const SOLOS: Solo[] = [
  S('alegria', 'Himno a la alegría', 'L. van Beethoven', 4, 4, 2, 100, 'F#4:1 F#4:1 G4:1 A4:1 A4:1 G4:1 F#4:1 E4:1 D4:1 D4:1 E4:1 F#4:1 F#4:1.5 E4:.5 E4:2 F#4:1 F#4:1 G4:1 A4:1 A4:1 G4:1 F#4:1 E4:1 D4:1 D4:1 E4:1 F#4:1 E4:1.5 D4:.5 D4:2'),
  S('saints', 'When the Saints Go Marching In', 'Tradicional', 4, 4, 1, 144, 'G4:1 B4:1 C5:1 D5:4 r:1 G4:1 B4:1 C5:1 D5:4 r:1 G4:1 B4:1 C5:1 D5:2 B4:2 G4:2 B4:2 A4:4 r:1 B4:1 B4:1 A4:1 G4:3 G4:1 B4:2 D5:1 D5:1 C5:4 r:2 B4:1 C5:1 D5:2 B4:2 G4:2 A4:2 G4:4', { start: 1 }),
  S('grace', 'Amazing Grace', 'Tradicional', 3, 4, 1, 84, 'D4:1 G4:2 B4:.5 _G4:.5 B4:2 A4:1 G4:2 E4:1 D4:2 D4:1 G4:2 B4:.5 _G4:.5 B4:2 A4:1 D5:5 B4:1 D5:2 B4:.5 _G4:.5 B4:2 A4:1 G4:2 E4:1 D4:2 D4:1 G4:2 B4:.5 _G4:.5 B4:2 A4:1 G4:3', { start: 2 }),
  S('minueto', 'Minueto en sol', 'C. Petzold', 3, 4, 1, 112, 'D5:1 G4:.5 _A4:.5 _B4:.5 _C5:.5 D5:1 G4:1! G4:1! E5:1 C5:.5 _D5:.5 _E5:.5 _F#5:.5 G5:1 G4:1! G4:1! C5:1 D5:.5 _C5:.5 _B4:.5 _A4:.5 B4:1 C5:.5 _B4:.5 _A4:.5 _G4:.5 F#4:1 G4:.5 _A4:.5 _B4:.5 _G4:.5 A4:3 D5:1 G4:.5 _A4:.5 _B4:.5 _C5:.5 D5:1 G4:1! G4:1! E5:1 C5:.5 _D5:.5 _E5:.5 _F#5:.5 G5:1 G4:1! G4:1! C5:1 D5:.5 _C5:.5 _B4:.5 _A4:.5 B4:1 C5:.5 _B4:.5 _A4:.5 _G4:.5 A4:1 B4:.5 _A4:.5 _G4:.5 _F#4:.5 G4:3'),
  S('balada', 'Balada con tresillos', 'Estudio de Maestro', 4, 4, 0, 72, 'D4:1.5 _F4:.5 A#4:1 A4:.3333 _G4:.3333 _F4:.3334 G4:2 r:.5 D#4:.5 _F4:.5 _G4:.5 A4:1.5 _C5:.5 A#4:.3333 _A4:.3333 _G4:.3334 F4:1 D4:3 r:1 C4:.5 _D4:.5 _D#4:.5 _F4:.5 G4:1 F4:.3333 _D#4:.3333 _D4:.3334 C4:1.5 _D4:.5 A#3:2', { shift: 2 }),
  S('giga', 'Giga', 'Estudio de Maestro', 6, 8, 1, 88, 'D4:.5 _F#4:.5 _A4:.5 D5:.5 _A4:.5 _F#4:.5 G4:.5 _B4:.5 _D5:.5 B4:.5 _G4:.5 _B4:.5 A4:.5 _F#4:.5 _D4:.5 F#4:1 A4:.5 E4:1.5 A3:1 A3:.5 D4:.5 _F#4:.5 _A4:.5 D5:.5 _A4:.5 _F#4:.5 G4:.5 _B4:.5 _D5:.5 B4:.5 _G4:.5 _B4:.5 A4:.5 _F#4:.5 _D4:.5 E4:.5 _C#4:.5 _E4:.5 D4:1.5 D4:1.5', { shift: 5 }),
  S('swing', 'Solo con swing', 'Estudio de Maestro', 4, 4, 1, 132, 'r:.5 C4:.5 _E4:.5 _G4:.5 _A4:1! A#4:.5 _A4:.5 G4:.5 _E4:.5 _F4:1.5 r:.5 A3:.5 _C4:.5 D4:.5 _F4:.5 _A4:.5 _C5:.5 _B4:.5 _A#4:.5 _A4:.5 _F4:.5 G4:2 r:1 A4:.5 _G#4:.5 G4:.5 _A#4:.5 _D5:.5 _C5:.5 _A4:1 F4:.5 D4:1.5 C4:1! r:.5 E4:.5 _F4:.5 _A4:.5 _C5:.5 _E5:.5 _D5:.5 _C5:.5 _A4:.5 _F4:.5 G4:.5 _A#4:.5 _A4:.5 _E4:.5 F4:2', { swing: true, shift: 2 }),
  S('barroco', 'Semicorcheas barrocas', 'Estudio de Maestro', 4, 4, -1, 76, 'C4:.25 _E4:.25 _G4:.25 _C5:.25 B4:.5 _G4:.5 A4:.25 _F4:.25 _D4:.25 _F4:.25 G4:1 E4:.25 _F4:.25 _G4:.25 _A4:.25 G4:.5 _E4:.5 F4:.25 _E4:.25 _D4:.25 _C4:.25 D4:1 E4:.5 _G4:.25 _E4:.25 C4:.5 _E4:.25 _C4:.25 A3:.5 C4:.5 F4:.75 _E4:.25 D4:.25 _E4:.25 _F4:.25 _D4:.25 B3:.5 G3:.5 C4:2', { shift: 5 }),
];
