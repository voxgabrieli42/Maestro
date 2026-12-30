/** Tonalidad (perfiles de Krumhansl-Kessler/Temperley) y escritura enarmónica. Quintas: −7…7 (♭ negativos). */
const MAJ = [5, 2, 3.5, 2, 4.5, 4, 2, 4.5, 2, 3.5, 1.5, 4], MIN = [5, 2, 3.5, 4.5, 2, 4, 2, 4.5, 3.5, 2, 1.5, 4];
export interface Key { fifths: number; minor: boolean; confidence: number; }
const norm = (f: number) => (f > 6 ? f - 12 : f < -5 ? f + 12 : f);
export function detectKey(notes: { midi: number; dur: number }[]): Key {
  const h = new Array(12).fill(0);
  notes.forEach((n, i) => { h[((n.midi % 12) + 12) % 12] += Math.min(1.2, n.dur) + .05 + (i === notes.length - 1 ? .5 : 0) + (i === 0 ? .15 : 0); });
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length, mh = mean(h);
  const r: { fifths: number; minor: boolean; s: number }[] = [];
  for (const minor of [false, true]) { const p = minor ? MIN : MAJ, mp = mean(p); for (let t = 0; t < 12; t++) {
    let a = 0, b = 0, c = 0; for (let i = 0; i < 12; i++) { const x = h[(i + t) % 12] - mh, y = p[i] - mp; a += x * y; b += x * x; c += y * y; }
    const maj = minor ? (t + 3) % 12 : t; r.push({ fifths: norm((maj * 7) % 12), minor, s: b ? a / Math.sqrt(b * c) : 0 });
  } }
  r.sort((x, y) => y.s - x.s);
  const other = r.find(k => k.fifths !== r[0].fifths)!;
  return { fifths: r[0].fifths, minor: r[0].minor, confidence: Math.max(0, Math.min(1, (r[0].s - other.s) * 6)) };
}
export interface Spelled { step: number; alter: number; octave: number; } // step 0=Do … 6=Si
const LOF = [3, 0, 4, 1, 5, 2, 6]; // paso para la posición (q+1) mod 7 en el círculo: Fa Do Sol Re La Mi Si
export function spell(midi: number, key: { fifths: number; minor: boolean }): Spelled {
  const lo = key.minor ? key.fifths - 2 : key.fifths - 5, pc = ((midi % 12) + 12) % 12;
  let q = lo; for (let k = lo; k < lo + 12; k++) if ((((k * 7) % 12) + 12) % 12 === pc) q = k;
  if (q > 10) q -= 12; if (q < -8) q += 12; // sin dobles alteraciones salvo casos extremos
  const step = LOF[(((q + 1) % 7) + 7) % 7], alter = Math.floor((q + 1) / 7);
  const natural = [0, 2, 4, 5, 7, 9, 11][step];
  return { step, alter, octave: Math.round((midi - alter - natural) / 12) - 1 };
}
export const keyAlter = (fifths: number, step: number) => {
  const order = [3, 0, 4, 1, 5, 2, 6]; // Fa Do Sol Re La Mi Si
  return fifths > 0 ? (order.indexOf(step) < fifths ? 1 : 0) : (6 - order.indexOf(step) < -fifths ? -1 : 0);
};
const MAJN: Record<string, string> = { '-7': 'Do♭', '-6': 'Sol♭', '-5': 'Re♭', '-4': 'La♭', '-3': 'Mi♭', '-2': 'Si♭', '-1': 'Fa', 0: 'Do', 1: 'Sol', 2: 'Re', 3: 'La', 4: 'Mi', 5: 'Si', 6: 'Fa♯', 7: 'Do♯' };
const MINN: Record<string, string> = { '-7': 'La♭', '-6': 'Mi♭', '-5': 'Si♭', '-4': 'Fa', '-3': 'Do', '-2': 'Sol', '-1': 'Re', 0: 'La', 1: 'Mi', 2: 'Si', 3: 'Fa♯', 4: 'Do♯', 5: 'Sol♯', 6: 'Re♯', 7: 'La♯' };
export const keyName = (k: { fifths: number; minor: boolean }) => (k.minor ? MINN : MAJN)[k.fifths] + (k.minor ? ' menor' : ' mayor');
export const wrapFifths = norm;
