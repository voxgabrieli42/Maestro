/** Instrumentos melódicos. `transpose` = semitonos que hay que SUMAR al sonido real para obtener la nota escrita. */
export interface Instrument {
  id: string; name: string; clef: 'treble' | 'bass' | 'treble8vb' | 'alto';
  transpose: number; diatonic: number; fifths: number; // desplazamiento en el círculo de quintas (escrito − real)
  lo: number; hi: number; // rango en MIDI real
  midiProgram: number;
}
const I = (id: string, name: string, clef: Instrument['clef'], transpose: number, diatonic: number, fifths: number, lo: number, hi: number, midiProgram: number): Instrument =>
  ({ id, name, clef, transpose, diatonic, fifths, lo, hi, midiProgram });
export const INSTRUMENTS: Instrument[] = [
  I('tenor', 'Saxofón tenor (Si♭)', 'treble', 14, 8, 2, 44, 84, 66),
  I('alto', 'Saxofón alto (Mi♭)', 'treble', 9, 5, 3, 49, 89, 65),
  I('soprano', 'Saxofón soprano (Si♭)', 'treble', 2, 1, 2, 56, 96, 64),
  I('baritone', 'Saxofón barítono (Mi♭)', 'treble', 21, 12, 3, 36, 77, 67),
  I('clarinet', 'Clarinete (Si♭)', 'treble', 2, 1, 2, 50, 94, 71),
  I('trumpet', 'Trompeta (Si♭)', 'treble', 2, 1, 2, 52, 87, 56),
  I('flute', 'Flauta', 'treble', 0, 0, 0, 59, 98, 73),
  I('oboe', 'Oboe', 'treble', 0, 0, 0, 57, 93, 68),
  I('horn', 'Trompa (Fa)', 'treble', 7, 4, 1, 40, 78, 60),
  I('trombone', 'Trombón', 'bass', 0, 0, 0, 38, 74, 57),
  I('violin', 'Violín', 'treble', 0, 0, 0, 55, 100, 40),
  I('viola', 'Viola', 'alto', 0, 0, 0, 48, 88, 41),
  I('cello', 'Violonchelo', 'bass', 0, 0, 0, 36, 77, 42),
  I('guitar', 'Guitarra (una sola voz)', 'treble', 12, 7, 0, 40, 86, 24),
  I('voiceHigh', 'Voz aguda', 'treble', 0, 0, 0, 52, 86, 53),
  I('voiceLow', 'Voz grave', 'treble8vb', 0, 0, 0, 38, 70, 53),
  I('concert', 'Otro (sonido real, clave de sol)', 'treble', 0, 0, 0, 45, 98, 0),
];
export const instrument = (id: string) => INSTRUMENTS.find(i => i.id === id) ?? INSTRUMENTS[0];
export const midiToHz = (m: number) => 440 * 2 ** ((m - 69) / 12);
export const hzToMidi = (f: number) => 69 + 12 * Math.log2(f / 440);
