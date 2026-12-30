import { test } from 'node:test'; import assert from 'node:assert/strict';
import { perform, PIECES, METER_PIECES } from './pieces.ts'; import { DEFAULTS, Scribe, type Settings } from '../src/core/score.ts'; import { spell, detectKey } from '../src/core/key.ts'; import { toMusicXML, toMIDI } from '../src/core/export.ts'; import { Engine } from '../src/core/engine.ts'; import { haveSamples, render, SR } from './synth.ts';
const ev = (t: ReturnType<typeof perform>) => t.notes.map((n, i) => ({ id: i + 1, on: n.on, off: n.off, midi: n.midi, cents: 0, db: -15 + 20 * Math.log10(n.gain!), attack: -14 + 20 * Math.log10(n.gain!), tongued: !n.slur }));
const S = (o: Partial<Settings>): Settings => ({ ...DEFAULTS, ...o });
test('cada compás suma exactamente su duración, en todos los compases y ajustes', () => {
  for (const p of [...PIECES, ...METER_PIECES]) for (const [num, den] of [[4, 4], [3, 4], [2, 4], [5, 4], [6, 8], [9, 8], [12, 8]]) for (const grid of ['eighth', 'sixteenth', 'thirtysecond'] as const) for (const feel of ['straight', 'swing'] as const) for (const barShift of [0, 1]) {
    const s = new Scribe(S({ meter: { num, den }, grid, feel, barShift })).build(ev(perform(p, { seed: 2 })), true);
    for (const m of s.measures) { let t = 0; for (const i of m.items) { assert.ok(Math.abs(i.tick - t) < 1e-6, `${p.name} ${num}/${den} ${grid} ${feel}: hueco en ${m.index}`); t += i.dur; assert.ok([1, 2, 4, 8, 16, 32].includes(i.base)); if (!i.full && !i.tuplet) assert.ok(Math.abs((96 / i.base) * (i.dots ? 1.5 : 1) - i.dur) < 1e-6, `${p.name} ${num}/${den} ${grid} ${feel}: figura ${i.base}.${i.dots} para ${i.dur} en ${i.tick}`); } assert.ok(Math.abs(t - m.len) < 1e-6); }
    assert.equal(new Set(s.measures.flatMap(m => m.items.map(i => i.note)).filter(x => x !== undefined)).size, s.notes.length);
  }
});
test('con metrónomo, el ritmo de las piezas se recupera', () => {
  for (const p of PIECES) { const t = perform(p, { seed: 4, drift: 0, start: 1.1, jitter: .015 }); const s = new Scribe(S({ tempo: 'metronome', bpm: p.bpm, meter: { num: p.meter[0], den: p.meter[1] }, instrument: 'concert' }), 1).build(ev(t), true);
    const base = s.notes[0].tick - (t.beats[0] * 24) % s.barLen; const ok = s.notes.filter((n, i) => Math.abs(n.tick - base - t.beats[i] * 24) < 1).length; assert.ok(ok / t.beats.length > .93, `${p.name}: ${ok}/${t.beats.length}`); assert.equal(s.key.fifths, p.key, p.name); }
});
test('transposición y escritura del saxo tenor', () => {
  assert.deepEqual(spell(46 + 14, { fifths: 0, minor: false }), { step: 0, alter: 0, octave: 4 }); // Si♭2 real → Do4 escrito
  assert.deepEqual(spell(61, { fifths: 2, minor: false }), { step: 0, alter: 1, octave: 4 }); assert.deepEqual(spell(61, { fifths: -4, minor: false }), { step: 1, alter: -1, octave: 4 });
  assert.deepEqual(spell(68, { fifths: 0, minor: true }), { step: 4, alter: 1, octave: 4 }); assert.equal(detectKey([60, 62, 64, 65, 67, 69, 71, 72].map(midi => ({ midi, dur: .5 }))).fifths, 0);
});
test('exportación: MusicXML y MIDI contienen todas las notas', () => {
  const s = new Scribe(S({})).build(ev(perform(PIECES[1])), true), x = toMusicXML(s, 'A & B'); assert.match(x, /<diatonic>-1<\/diatonic><chromatic>-2<\/chromatic><octave-change>-1/); assert.match(x, /A &amp; B/);
  assert.equal((x.match(/<note>/g) ?? []).length, s.measures.reduce((a, m) => a + m.items.length, 0)); const m = toMIDI(s); let on = 0; for (let i = 0; i < m.length; i++) if (m[i] === 0x90) on++; assert.ok(on >= s.notes.length);
});
test('audio de saxofón → partitura', { skip: !haveSamples && 'faltan las muestras (SAX_DIR)' }, () => {
  for (const p of [PIECES[1], PIECES[4]]) { const t = perform(p, { seed: 3 }), y = render(t.notes, { noiseDb: -55, reverb: true }), e = new Engine(SR, S({})); for (let i = 0; i < y.length; i += 1024) e.push(y.subarray(i, i + 1024)); e.finish(); const s = e.score(true); const d = s.notes[0].tick; const ok = t.notes.filter((n, i) => s.notes.some(q => q.midi === n.midi && Math.abs(q.tick - d - (t.beats[i] - t.beats[0]) * 24) < 1)).length; assert.ok(ok / t.notes.length > .95, `${p.name} ${ok}/${t.notes.length}`); }
});
