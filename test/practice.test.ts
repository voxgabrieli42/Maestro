import { test } from 'node:test'; import assert from 'node:assert/strict';
import { Engine } from '../src/core/engine.ts';
import { toMusicXML } from '../src/core/export.ts';
import { INSTRUMENTS } from '../src/core/instruments.ts';
import { parseMusicXML } from '../src/core/musicxml.ts';
import { grade, hardestBar, place, schedule, soloFromScore, soloScore, type Solo } from '../src/core/practice.ts';
import { DEFAULTS } from '../src/core/score.ts';
import type { NoteEvent } from '../src/core/segmenter.ts';
import { SOLOS } from '../src/core/solos.ts';
import { gauss, haveSamples, render, rng, SR } from './synth.ts';

const play = (s: Solo, o: { bpm?: number; start?: number; jitter?: number; ins?: string } = {}): NoteEvent[] => {
  const t = schedule(s, o.bpm ?? s.bpm), r = rng(5); return place(s, o.ins ?? 'tenor').map((n, i) => ({ id: i + 1, on: (o.start ?? 2) + t[i].on + (o.jitter ?? 0) * gauss(r), off: (o.start ?? 2) + t[i].off - .02, midi: n.midi, cents: 0, db: -15, attack: -14, tongued: true }));
};
const by = (id: string) => SOLOS.find(s => s.id === id)!;

test('cada solo incluido se escribe con compases completos y cabe en todos los instrumentos', () => {
  for (const s of SOLOS) for (const ins of INSTRUMENTS) for (const concertPitch of [false, true]) {
    const sc = soloScore(s, { ...DEFAULTS, instrument: ins.id, concertPitch }, s.bpm);
    for (const n of sc.notes) assert.ok(n.midi >= ins.lo && n.midi <= ins.hi, `${s.id} ${ins.id}: ${n.midi}`);
    for (const m of sc.measures) { let t = 0; for (const i of m.items) { assert.equal(i.tick, t, `${s.id} compás ${m.index + 1}`); t += i.dur; } assert.equal(t, m.len); }
    assert.equal(new Set(sc.measures.flatMap(m => m.items.map(i => i.note)).filter(x => x !== undefined)).size, s.notes.length);
    assert.equal(s.notes.at(-1)!.tick + s.notes.at(-1)!.dur <= sc.measures.length * sc.barLen, true);
  }
});
test('tocado bien: casi todos los puntos, con y sin metrónomo, a cualquier velocidad', () => {
  for (const s of SOLOS) for (const k of [.6, 1, 1.15]) {
    const bpm = s.bpm * k, e = play(s, { bpm, start: 3, jitter: .012 });
    const a = grade(s, 'tenor', e, { bpm, origin: 3 }), b = grade(s, 'tenor', e, { bpm: s.bpm });
    assert.ok(a.points > 940, `${s.id} ×${k} con metrónomo: ${a.points}`); assert.ok(b.points > 900, `${s.id} ×${k} libre: ${b.points}`);
  }
});
test('el retraso constante del equipo no quita puntos', () => { const s = by('minueto'); assert.ok(grade(s, 'tenor', play(s, { start: 2.12 }), { bpm: s.bpm, origin: 2 }).points > 980); });
test('una nota falsa, una olvidada y una de más se señalan en su sitio', () => {
  const s = by('minueto'), e = play(s); e[5].midi += 1; e.splice(12, 1); e.splice(20, 0, { ...e[20], id: 99, on: e[20].on - .1, midi: e[20].midi + 3 });
  for (const origin of [2, undefined]) { const r = grade(s, 'tenor', e, { bpm: s.bpm, origin }); assert.equal(r.marks[5].state, 'wrong'); assert.equal(r.marks[12].state, 'missed'); assert.equal(r.extras, 1); assert.equal(r.correct, s.notes.length - 2); }
});
test('una nota partida por la detección no resta puntos', () => {
  const s = by('alegria'), e = play(s), x = e[10], end = x.off; x.off = x.on + .45; e.splice(11, 0, { ...x, id: 99, on: x.off + .01, off: end });
  for (const origin of [2, undefined]) { const r = grade(s, 'tenor', e, { bpm: s.bpm, origin }); assert.equal(r.extras, 0); assert.ok(r.points > 980, String(r.points)); }
});
test('el ritmo cuenta: una nota a destiempo se marca como tardía', () => {
  const s = by('alegria'), e = play(s); e[6].on += .25; for (const origin of [2, undefined]) { const r = grade(s, 'tenor', e, { bpm: s.bpm, origin }); assert.ok(r.marks[6].timing < .2, String(r.marks[6].timing)); assert.ok(r.marks[6].dev! > .2); assert.ok(r.marks[7].timing > .8); assert.equal(hardestBar(s, r), 2); }
});
test('otra melodía saca pocos puntos y no tocar nada saca cero', () => {
  const s = by('minueto'), r = grade(s, 'tenor', play(by('swing')), { bpm: s.bpm, origin: 2 }); assert.ok(r.points < 250, String(r.points));
  const z = grade(s, 'tenor', [], { bpm: s.bpm }); assert.equal(z.points, 0); assert.ok(z.marks.every(m => m.state === 'missed'));
});
test('una octava más arriba vale, y parar a la mitad solo cuenta lo tocado', () => {
  const s = by('alegria'), up = play(s).map(e => ({ ...e, midi: e.midi + 12 })); assert.ok(grade(s, 'tenor', up, { bpm: s.bpm, origin: 2 }).points > 980);
  const half = play(s).slice(0, 15), r = grade(s, 'tenor', half, { bpm: s.bpm }); assert.equal(r.last, 14); assert.equal(r.correct, 15);
  const live = grade(s, 'tenor', half, { bpm: s.bpm, origin: 2, now: half[14].on + .1 }); assert.equal(live.marks.filter(m => m.state === 'missed').length, 0); assert.equal(live.marks[20].state, 'pending');
});
test('MusicXML: lo que exporta la app se vuelve a leer igual', () => {
  for (const id of ['saints', 'giga', 'balada', 'swing']) { const s = by(id), sc = soloScore(s, DEFAULTS, s.bpm), { solo } = parseMusicXML(toMusicXML(sc, 'Prueba & más'), 'x', 'x');
    assert.equal(solo.title, 'Prueba & más'); assert.deepEqual(solo.notes.map(n => [n.tick, n.dur, n.midi]), sc.notes.map(n => [n.tick, n.dur, n.midi]), id); assert.equal(solo.bpm, s.bpm); assert.equal(solo.swing, s.swing); assert.deepEqual(solo.meter, s.meter); assert.equal(soloScore(solo, DEFAULTS, 90).key.fifths, s.fifths, id); }
});
test('MusicXML: anacrusa, acordes, adornos, segunda voz y repeticiones', () => {
  const N = (p: string, d: number, x = '', v = 1) => `<note>${x}<pitch><step>${p}</step><octave>4</octave></pitch>${d ? `<duration>${d}</duration>` : ''}<voice>${v}</voice></note>`;
  const x = `<score-partwise><part id="P1"><measure number="0" implicit="yes"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time></attributes>${N('G', 2)}</measure><measure number="1">${N('C', 4)}${N('E', 4, '<chord/>')}${N('D', 0, '<grace/>')}${N('D', 2)}<backup><duration>6</duration></backup>${N('A', 6, '', 2)}<barline><repeat direction="backward"/></barline></measure></part></score-partwise>`;
  const { solo, repeats } = parseMusicXML(x, 'x', 'Archivo'); assert.ok(repeats); assert.deepEqual(solo.notes.map(n => [n.tick, n.dur, n.midi]), [[48, 24, 67], [72, 48, 60], [120, 24, 62]]);
  assert.throws(() => parseMusicXML('<html><p>', 'x', 'x'), /no es un MusicXML/); assert.throws(() => parseMusicXML(x.replace('<beats>3', '<beats>7'), 'x', 'x'), /7\/4/);
});
test('una transcripción se convierte en solo y conserva sus notas', () => {
  const s = by('minueto'), sc = soloScore(s, DEFAULTS, 100), q = soloFromScore(sc, false, 'mio', 'Mío'), again = soloScore(q, DEFAULTS, 100);
  assert.deepEqual(again.notes.map(n => [n.tick, n.written]), sc.notes.map(n => [n.tick, n.written])); assert.equal(again.key.fifths, sc.key.fifths);
});
for (const id of ['minueto', 'swing', 'grace']) test(`audio de saxofón → puntos (${id})`, { skip: !haveSamples && 'faltan las muestras (SAX_DIR)' }, () => {
  const s = by(id), t = schedule(s, s.bpm), n = place(s, 'tenor'), at = 1.2; const y = render(n.map((q, i) => ({ on: at + t[i].on, off: at + t[i].off - (q.staccato ? .5 : .06) * (t[i].off - t[i].on) * (n[i + 1]?.slur ? 0 : 1), midi: q.midi, slur: q.slur })), { noiseDb: -55, reverb: true });
  const e = new Engine(SR, DEFAULTS); for (let i = 0; i < y.length; i += 1024) e.push(y.subarray(i, i + 1024)); e.finish();
  const a = grade(s, 'tenor', e.seg.notes, { bpm: s.bpm, origin: at }), b = grade(s, 'tenor', e.seg.notes, { bpm: s.bpm }); assert.ok(a.points > 900, `metrónomo ${a.points}`); assert.ok(b.points > 850, `libre ${b.points}`);
});
