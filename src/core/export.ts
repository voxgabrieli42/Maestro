import type { Measure, Score } from './score.ts';
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const TYPE: Record<number, string> = { 1: 'whole', 2: 'half', 4: 'quarter', 8: 'eighth', 16: '16th', 32: '32nd' };
export function toMusicXML(s: Score, title: string): string {
  const N = s.notes, clef = { treble: ['G', 2, 0], treble8vb: ['G', 2, -1], bass: ['F', 4, 0], alto: ['C', 3, 0] }[s.instrument.clef];
  const o: string[] = ['<?xml version="1.0" encoding="UTF-8"?>', '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">', '<score-partwise version="4.0">',
    `<work><work-title>${esc(title)}</work-title></work><identification><encoding><software>Partitura Viva</software></encoding></identification>`,
    `<part-list><score-part id="P1"><part-name>${esc(s.instrument.name)}</part-name></score-part></part-list><part id="P1">`];
  const wedge = new Map<number, string[]>(), add = (i: number, x: string) => wedge.set(i, [...(wedge.get(i) ?? []), x]);
  for (const h of s.hairpins) { add(h.from, `<wedge type="${h.cresc ? 'crescendo' : 'diminuendo'}"/>`); wedge.set(h.to, ['<wedge type="stop"/>', ...(wedge.get(h.to) ?? [])]); }
  const m = (M: Measure, i: number) => {
    o.push(`<measure number="${i + 1}">`);
    if (!i) {
      const t = s.transpose, oc = Math.trunc(t / 12), ch = t - oc * 12, dia = s.instrument.diatonic - oc * 7;
      o.push(`<attributes><divisions>24</divisions><key><fifths>${s.key.fifths}</fifths><mode>${s.key.minor ? 'minor' : 'major'}</mode></key><time><beats>${s.meter.num}</beats><beat-type>${s.meter.den}</beat-type></time><clef><sign>${clef[0]}</sign><line>${clef[1]}</line>${clef[2] ? `<clef-octave-change>${clef[2]}</clef-octave-change>` : ''}</clef>${t ? `<transpose><diatonic>${-dia}</diatonic><chromatic>${-ch}</chromatic>${oc ? `<octave-change>${-oc}</octave-change>` : ''}</transpose>` : ''}</attributes>`);
      const comp = s.meter.den === 8, q = Math.round(s.bpm * (comp ? 1.5 : 1));
      if (s.bpm) o.push(`<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>${comp ? '<beat-unit-dot/>' : ''}<per-minute>${Math.round(s.bpm)}</per-minute></metronome></direction-type><sound tempo="${q}"/></direction>`);
      if (s.swing) o.push('<direction placement="above"><direction-type><words font-style="italic">Swing</words></direction-type></direction>');
    }
    M.items.forEach((it, j) => {
      const n = it.note === undefined ? null : N[it.note];
      if (n && !it.tieIn) { for (const w of wedge.get(it.note!) ?? []) o.push(`<direction placement="below"><direction-type>${w}</direction-type></direction>`); if (n.dyn) o.push(`<direction placement="below"><direction-type><dynamics><${n.dyn}/></dynamics></direction-type></direction>`); }
      let x = '<note>';
      if (it.type === 'rest') x += it.full ? '<rest measure="yes"/>' : '<rest/>'; else x += `<pitch><step>${'CDEFGAB'[it.p!.step]}</step>${it.p!.alter ? `<alter>${it.p!.alter}</alter>` : ''}<octave>${it.p!.octave}</octave></pitch>`;
      x += `<duration>${it.dur}</duration>`; if (it.tieIn) x += '<tie type="stop"/>'; if (it.tieOut) x += '<tie type="start"/>'; x += '<voice>1</voice>';
      if (!it.full) x += `<type>${TYPE[it.base]}</type>${'<dot/>'.repeat(it.dots)}`;
      if (it.acc != null) x += `<accidental>${{ '-2': 'flat-flat', '-1': 'flat', 0: 'natural', 1: 'sharp', 2: 'double-sharp' }[it.acc]}</accidental>`;
      if (it.tuplet) x += '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes><normal-type>eighth</normal-type></time-modification>';
      const beam = (k: number) => k >= 0 && k < M.items.length && M.items[k].type === 'note' && M.items[k].base >= 8 && M.beats[k] === M.beats[j];
      if (it.type === 'note' && it.base >= 8) { const p = beam(j - 1), q = beam(j + 1); if (p || q) x += `<beam number="1">${p && q ? 'continue' : p ? 'end' : 'begin'}</beam>`; }
      let nt = ''; if (it.tieIn) nt += '<tied type="stop"/>'; if (it.tieOut) nt += '<tied type="start"/>';
      if (it.tuplet) { const b = Math.floor(it.tick / 24), same = (k: number) => M.items[k]?.tuplet && Math.floor(M.items[k].tick / 24) === b; if (!same(j - 1)) nt += '<tuplet type="start" bracket="yes"/>'; if (!same(j + 1)) nt += '<tuplet type="stop"/>'; }
      if (n) {
        if (!it.tieOut && n.slurIn && !n.slurOut) nt += '<slur number="1" type="stop"/>'; if (!it.tieIn && n.slurOut && !n.slurIn) nt += '<slur number="1" type="start"/>';
        if (!it.tieIn && (n.staccato || n.accent)) nt += `<articulations>${n.accent ? '<accent/>' : ''}${n.staccato ? '<staccato/>' : ''}</articulations>`;
      }
      if (nt) x += `<notations>${nt}</notations>`; o.push(x + '</note>');
    });
    if (i === s.measures.length - 1) o.push('<barline location="right"><bar-style>light-heavy</bar-style></barline>'); o.push('</measure>');
  };
  s.measures.forEach(m); o.push('</part></score-partwise>'); return o.join('\n');
}
/** MIDI cuantizado, a altura real. */
export function toMIDI(s: Score): Uint8Array {
  const d: number[] = [], vl = (n: number) => { const a = [n & 127]; while ((n >>= 7)) a.unshift((n & 127) | 128); return a; };
  const q = 60 / ((s.bpm || 120) * (s.meter.den === 8 ? 1.5 : 1)), us = Math.round(q * 1e6);
  d.push(0, 255, 81, 3, us >> 16 & 255, us >> 8 & 255, us & 255, 0, 255, 88, 4, s.meter.num, Math.log2(s.meter.den), 24, 8, 0, 0xc0, s.instrument.midiProgram);
  const ref = s.notes.length ? s.notes.map(n => n.db).sort((a, b) => a - b)[s.notes.length >> 1] : 0; let t = 0; const S = 20;
  for (const n of s.notes) { const v = Math.max(20, Math.min(120, Math.round(80 + (n.db - ref) * 3 + (n.accent ? 12 : 0)))), on = n.tick * S, off = Math.max(on + S, Math.round(on + n.dur * S * (n.staccato ? .45 : n.slurOut ? 1 : .93))); d.push(...vl(Math.max(0, on - t)), 0x90, n.midi, v, ...vl(off - on), 0x80, n.midi, 0); t = off; }
  d.push(0, 255, 47, 0); const u32 = (n: number) => [n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255];
  return new Uint8Array([77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, (24 * S) >> 8, (24 * S) & 255, 77, 84, 114, 107, ...u32(d.length), ...d]);
}
export function toWAV(chunks: Int16Array[], rate: number): Uint8Array {
  const n = chunks.reduce((a, c) => a + c.length, 0), b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  let o = 44; for (const c of chunks) { new Int16Array(b, o, c.length).set(c); o += c.length * 2; } return new Uint8Array(b);
}
/** PDF mínimo con una imagen JPEG por página A4. */
export function toPDF(pages: { jpg: Uint8Array; w: number; h: number }[]): Uint8Array {
  const E = new TextEncoder(), parts: Uint8Array[] = [], off: number[] = []; let len = 0; const put = (x: string | Uint8Array) => { const u = typeof x === 'string' ? E.encode(x) : x; parts.push(u); len += u.length; };
  const obj = (n: number, body: () => void) => { off[n] = len; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); }; put('%PDF-1.4\n');
  obj(1, () => put('<</Type/Catalog/Pages 2 0 R>>')); obj(2, () => put(`<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`));
  pages.forEach((p, i) => { const n = 3 + i * 3, c = 'q 595 0 0 842 0 0 cm /I Do Q'; obj(n, () => put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents ${n + 1} 0 R/Resources<</XObject<</I ${n + 2} 0 R>>>>>>`)); obj(n + 1, () => put(`<</Length ${c.length}>>stream\n${c}\nendstream`)); obj(n + 2, () => { put(`<</Type/XObject/Subtype/Image/Width ${p.w}/Height ${p.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.jpg.length}>>stream\n`); put(p.jpg); put('\nendstream'); }); });
  const x = len, n = 3 + pages.length * 3; put(`xref\n0 ${n}\n0000000000 65535 f \n`); for (let i = 1; i < n; i++) put(String(off[i]).padStart(10, '0') + ' 00000 n \n'); put(`trailer<</Size ${n}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
  const r = new Uint8Array(len); let o = 0; for (const p of parts) { r.set(p, o); o += p.length; } return r;
}
