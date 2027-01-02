import type { Solo } from './practice.ts';
import type { FixedNote, Meter } from './score.ts';
interface El { tag: string; attr: string; kids: El[]; text: string; }
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const un = (s: string) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (a, h, d, n) => { const c = h ? parseInt(h, 16) : +d; return n ? ENT[n] ?? a : c > 0 && c < 0x110000 ? String.fromCodePoint(c) : a; });
/** Lector XML mínimo: basta para MusicXML y funciona también fuera del navegador. */
function tree(x: string): El {
  const root: El = { tag: '', attr: '', kids: [], text: '' }, st = [root];
  for (const m of x.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>/g, '').matchAll(/<(\/?)([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g)) {
    const top = st[st.length - 1];
    if (m[5] !== undefined) top.text += un(m[5]);
    else if (m[1]) { if (st.length > 1 && top.tag === m[2]) st.pop(); else throw new Error('XML'); }
    else { const e: El = { tag: m[2], attr: m[3], kids: [], text: '' }; top.kids.push(e); if (!m[4]) st.push(e); }
  }
  if (st.length > 1) throw new Error('XML'); return root;
}
const all = (e: El | undefined, t: string) => e?.kids.filter(k => k.tag === t) ?? [], one = (e: El | undefined, t: string) => e?.kids.find(k => k.tag === t);
const num = (e: El | undefined, d: number) => { const v = e ? parseFloat(e.text) : NaN; return Number.isFinite(v) ? v : d; };
const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const METERS = ['4/4', '3/4', '2/4', '5/4', '6/8', '9/8', '12/8'];

/** Lee la primera voz de la primera parte. Lanza un Error con un mensaje para la persona si no se puede practicar. */
export function parseMusicXML(src: string, id: string, name: string): { solo: Solo; repeats: boolean } {
  let doc: El; try { doc = tree(src); } catch { throw new Error('Ese archivo no es un MusicXML válido.'); }
  const sp = one(doc, 'score-partwise'), part = one(sp, 'part'); if (!part) throw new Error('Ese archivo no es un MusicXML válido.');
  let div = 1, meter: Meter | null = null, fifths = 0, minor = false, chrom = 0, bpm = 0, swing = false, repeats = false, start = 0, voice = ''; const notes: FixedNote[] = [], tied = new Map<number, FixedNote>();
  all(part, 'measure').forEach((M, mi) => {
    let t = 0, prev = 0, len = 0; const here: FixedNote[] = [];
    for (const e of M.kids) {
      const dur = (num(one(e, 'duration'), 0) / div) * 24;
      if (e.tag === 'attributes') {
        div = num(one(e, 'divisions'), div) || 1; const k = one(e, 'key'), tm = one(e, 'time'), tr = one(e, 'transpose');
        if (k && !mi) { fifths = num(one(k, 'fifths'), 0); minor = one(k, 'mode')?.text.trim() === 'minor'; }
        if (tr) chrom = num(one(tr, 'chromatic'), 0) + 12 * num(one(tr, 'octave-change'), 0);
        if (tm) { const q: Meter = { num: num(one(tm, 'beats'), 4), den: num(one(tm, 'beat-type'), 4) }; if (meter && (meter.num !== q.num || meter.den !== q.den)) throw new Error('Este solo cambia de compás, y el modo de práctica todavía no lo admite.'); meter = q; }
      } else if (e.tag === 'direction') {
        const s = /tempo="([\d.]+)"/.exec(one(e, 'sound')?.attr ?? ''); if (s && !bpm) bpm = +s[1];
        if (all(e, 'direction-type').some(d => all(d, 'words').some(w => /swing/i.test(w.text)))) swing = true;
      } else if (e.tag === 'sound') { const s = /tempo="([\d.]+)"/.exec(e.attr); if (s && !bpm) bpm = +s[1]; }
      else if (e.tag === 'barline') { if (one(e, 'repeat') || one(e, 'ending')) repeats = true; }
      else if (e.tag === 'backup') t -= dur; else if (e.tag === 'forward') t += dur;
      else if (e.tag === 'note' && !one(e, 'grace')) {
        const p = one(e, 'pitch'), v = one(e, 'voice')?.text.trim() ?? '', chord = !!one(e, 'chord'), at = chord ? prev : t;
        if (!chord) { prev = t; t += dur; } len = Math.max(len, t); if (!p || chord) continue; if (!notes.length && !here.length) voice = v; if (v !== voice) continue;
        const midi = PC[one(p, 'step')!.text.trim()] + num(one(p, 'alter'), 0) + 12 * (num(one(p, 'octave'), 4) + 1) + chrom, ties = all(e, 'tie').map(x => /type="(\w+)"/.exec(x.attr)?.[1]);
        const old = ties.includes('stop') ? tied.get(midi) : undefined; let n: FixedNote;
        if (old) { old.dur += dur; n = old; } else { const art = all(one(e, 'notations'), 'articulations'); n = { tick: start + at, dur, midi, staccato: art.some(a => !!one(a, 'staccato')), accent: art.some(a => !!one(a, 'accent')) }; here.push(n); }
        if (ties.includes('start')) tied.set(midi, n); else tied.delete(midi);
      }
      len = Math.max(len, t);
    }
    const m = meter ?? { num: 4, den: 4 }, bar = (m.num * 96) / m.den;
    const shift = mi === 0 && len < bar - .5 ? bar - len : 0; for (const n of here) n.tick += shift; notes.push(...here);
    start += mi === 0 || len < .5 || !/implicit="yes"/.test(M.attr) ? bar : len;
  });
  const m = meter ?? { num: 4, den: 4 }; if (!METERS.includes(`${m.num}/${m.den}`)) throw new Error(`El compás de ${m.num}/${m.den} todavía no está disponible para practicar.`);
  const out = notes.map(n => { const a = Math.round(n.tick); return { ...n, tick: a, dur: Math.max(1, Math.round(n.tick + n.dur) - a) }; }).sort((a, b) => a.tick - b.tick);
  if (!out.length) throw new Error('No hay ninguna nota en la primera parte de ese archivo.');
  if (out.length > 3000) throw new Error('Ese solo es demasiado largo para practicarlo entero.');
  if (out.some((n, i) => !Number.isInteger(n.midi) || n.midi < 12 || n.midi > 120 || (i > 0 && n.tick <= out[i - 1].tick))) throw new Error('Ese solo tiene notas que la app no puede leer, como cuartos de tono o figuras demasiado cortas.');
  const key = ((fifths + 5 + 1200) % 12) - 5, sh = ((((chrom * 7) % 12) + 12) % 12); // tonalidad real
  const real = ((key + sh + 5 + 12) % 12) - 5, comp = m.den === 8;
  const title = (one(one(sp, 'work'), 'work-title') ?? one(sp, 'movement-title'))?.text.trim() || name, by = all(one(sp, 'identification'), 'creator')[0]?.text.trim() || 'Archivo propio';
  return { repeats, solo: { id, title: title.slice(0, 80), by: by.slice(0, 80), meter: m, fifths: real, minor, bpm: Math.max(30, Math.min(300, Math.round((bpm || (comp ? 120 : 100)) / (comp ? 1.5 : 1)))), swing, written: false, notes: out } };
}
