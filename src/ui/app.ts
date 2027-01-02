import { Engine } from '../core/engine.ts';
import { toMIDI, toMusicXML, toPDF, toWAV } from '../core/export.ts';
import { INSTRUMENTS, instrument } from '../core/instruments.ts';
import { keyName, wrapFifths } from '../core/key.ts';
import { DEFAULTS, Scribe, type Score, type Settings } from '../core/score.ts';
import { parseMusicXML } from '../core/musicxml.ts';
import { grade, hardestBar, place, schedule, soloFromScore, soloScore, type Result, type Solo } from '../core/practice.ts';
import { SOLOS } from '../core/solos.ts';
import type { NoteEvent } from '../core/segmenter.ts';
import { Engraver, type Sys, type Theme } from './engrave.ts';

const $ = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
declare global { interface Window { Native?: { save(name: string, mime: string, b64: string): void; keepAwake(on: boolean): void }; __pv?: unknown } }
interface Prefs extends Settings { view: 'strip' | 'page'; click: boolean; countIn: boolean; gate: number; mic: string; zoom: number; speed: number; pmetro: boolean; }
const load = (): Prefs => { const d: Prefs = { ...DEFAULTS, view: innerWidth > innerHeight ? 'strip' : 'page', click: true, countIn: true, gate: -52, mic: '', zoom: 1, speed: 100, pmetro: true }; try { return { ...d, ...JSON.parse(localStorage.getItem('pv.prefs') ?? '{}') }; } catch { return d; } };
const P = load(); const savePrefs = () => { try { localStorage.setItem('pv.prefs', JSON.stringify(P)); } catch { /* almacenamiento lleno o bloqueado */ } };
const TH: Theme = { ink: '#17130f', accent: '#b3261e', soft: '#8b7d6b' };
const cv = $<HTMLCanvasElement>('cv'), cx = cv.getContext('2d')!; const eng = new Engraver();
let events: NoteEvent[] = [], audio: Int16Array[] = [], rate = 24000, score: Score | null = null, scribe = new Scribe(P), origin: number | undefined, title = 'Solo sin título';
let practice: { solo: Solo; take: NoteEvent[]; audio: Int16Array[]; rate: number; origin?: number; bpm: number; result: Result | null; done: boolean; ins: string } | null = null;
let live: { ctx: AudioContext; e: Engine; stream: MediaStream; stop(): void } | null = null;
let systems: Sys[] = [], hot = -2, scrollX = 0, scrollY = 0, manual = 0, dirty = true, W = 0, H = 0, sp = 10, busy = false;

// ---------- partitura
function rebuild(final = true) {
  if (practice) {
    if (practice.ins !== P.instrument) { practice.ins = P.instrument; practice.result = null; practice.take = []; practice.audio = []; practice.done = false; message(); }
    score = soloScore(practice.solo, P, practice.bpm); eng.setScore(score, false); relayout(); facts(); return;
  }
  if (live) { score = live.e.score(false); events = live.e.notes(); }
  else { scribe = new Scribe(P, origin); score = events.length ? scribe.build(events, final) : null; }
  if (score) eng.setScore(score, !!live); relayout(); facts();
}
function relayout() {
  sp = (P.view === 'strip' ? Math.max(8, Math.min(16, H / 22)) : Math.max(8, Math.min(13, W / 46))) * P.zoom;
  systems = score && score.measures.length ? eng.systems(P.view === 'strip' ? Infinity : W / sp - 2) : []; dirty = true;
}
const SYS = 14.5;
function draw() {
  const d = devicePixelRatio || 1; cx.setTransform(d, 0, 0, d, 0, 0); cx.clearRect(0, 0, W, H);
  if (!score || !systems.length) { cx.save(); cx.translate(0, H * .26); cx.scale(sp, sp); cx.strokeStyle = cx.fillStyle = TH.ink; eng.staff(cx, 0, W / sp); eng.score = new Scribe(P).build([]); eng.score.key.fifths = P.key === 'auto' ? 0 : P.key.fifths; eng.head(cx, P.meter !== 'auto'); cx.restore(); if (score) eng.score = score; return; }
  if (P.view === 'strip') {
    const hw = eng.headWidth(true) + .4, s = systems[0], y = H / 2 - 2.6 * sp; cx.save(); cx.beginPath(); cx.rect(hw * sp, 0, W, H); cx.clip(); cx.translate(hw * sp - scrollX * sp, y); cx.scale(sp, sp);
    eng.system(cx, s, theme(), { hot, time: false, view: [scrollX - 2, scrollX + W / sp], end: true, staffTo: live && !practice ? Math.max(s.w, scrollX + W / sp) : s.w }); cx.restore();
    cx.save(); cx.translate(0, y); cx.scale(sp, sp); cx.strokeStyle = cx.fillStyle = TH.ink; eng.staff(cx, 0, hw); eng.head(cx, true); cx.restore();
  } else systems.forEach((s, i) => { const y = (5 + i * SYS - scrollY) * sp; if (y < -9 * sp || y > H + 6 * sp) return; cx.save(); cx.translate(sp, y); cx.scale(sp, sp); eng.system(cx, s, theme(), { hot, time: i === 0, end: true, staffTo: live && !practice && i === systems.length - 1 ? W / sp - 2 : undefined }); cx.restore(); });
}
/** Lleva la vista hacia la nota actual con un desplazamiento continuo. */
function follow(dt: number) {
  if (!systems.length || !score) return; const n = hot >= 0 ? hot : live && !practice ? score.notes.length - 1 : -1; const vw = W / sp, vh = H / sp;
  const maxX = Math.max(0, systems[0].w - vw + eng.headWidth(true) + 2), maxY = Math.max(0, systems.length * SYS + 1 - vh); let tx = scrollX, ty = scrollY;
  if (n >= 0 && performance.now() - manual > 2500) {
    if (P.view === 'strip') { const x = eng.noteX(systems[0], n); if (x != null) tx = Math.max(0, x - (vw - eng.headWidth(true)) * (live && !practice ? .72 : .4)); if (!live || practice) tx = Math.min(tx, maxX); }
    else { const i = systems.findIndex(s => eng.noteX(s, n) != null); if (i >= 0) ty = Math.max(0, Math.min(live && !practice ? 1e9 : maxY, i * SYS + 7 - vh * .6)); }
    const k = 1 - Math.exp(-dt * 3.2); if (Math.abs(tx - scrollX) > .01) { scrollX += (tx - scrollX) * k; dirty = true; } if (Math.abs(ty - scrollY) > .01) { scrollY += (ty - scrollY) * k; dirty = true; }
  } else { const a = Math.max(0, Math.min(maxX, scrollX)), b = Math.max(0, Math.min(maxY, scrollY)); if (!live && (a !== scrollX || b !== scrollY)) { scrollX = a; scrollY = b; dirty = true; } }
}
function facts() {
  const f = $('facts'); $('insBtn').textContent = instrument(P.instrument).name;
  if (!score || !score.notes.length) { f.textContent = P.tempo === 'metronome' ? `Metrónomo a ${P.bpm}` : 'Pulso, compás y tonalidad automáticos'; f.textContent = [P.meter === 'auto' ? 'Compás automático' : `${P.meter.num}/${P.meter.den}`, P.key === 'auto' ? 'tonalidad automática' : keyName(P.key), P.tempo === 'metronome' ? `metrónomo a ${P.bpm}` : 'pulso libre'].join(', '); return; }
  const s = score; if (practice) { f.title = ''; f.textContent = `${practice.solo.title}, ${s.meter.num}/${s.meter.den}, ${keyName(s.key)}, pulso ${Math.round(practice.bpm)}${s.swing ? ', swing' : ''}`; return; }
  f.textContent = `${s.meter.num}/${s.meter.den}, ${keyName(s.key)}, pulso ${Math.round(s.bpm)}${s.swing ? ', swing' : ''}`;
  f.title = P.concertPitch || !s.instrument.fifths ? '' : `Suena en ${keyName({ fifths: wrapFifths(s.key.fifths - s.instrument.fifths), minor: s.key.minor })}`;
}
const NAMES = ['Do', 'Do♯', 'Re', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];
let lastT = 0, lastBuild = 0, lastCount = 0;
function tick(t: number) {
  const dt = Math.min(.1, (t - lastT) / 1000); lastT = t;
  if (live) {
    const e = live.e, f = e.seg.last; const n = e.seg.notes.length;
    if (practice) { if (t - lastBuild > 120) { lastBuild = t; judge(false); } }
    else if (n && (n !== lastCount || t - lastBuild > 180) && t - lastBuild > 45) { lastBuild = t; lastCount = n; rebuild(false); $('empty').hidden = true; }
    if (f) { const v = f.conf > .7 && f.db > e.seg.gate; const m = f.midi + (score?.transpose ?? (P.concertPitch ? 0 : instrument(P.instrument).transpose)); $('note').textContent = v ? NAMES[((Math.round(m) % 12) + 12) % 12] : '–'; const c = Math.round((m - Math.round(m)) * 100); $('cents').textContent = v ? `${c > 0 ? '+' : ''}${c} cents` : ''; $('lvl').style.transform = `scaleX(${Math.max(0, Math.min(1, (f.db + 65) / 60))})`; }
    clock(Math.max(0, e.seg.now - (practice?.origin ?? 0)));
  }
  if (player) { const p = player.ctx.currentTime - player.t0; clock(Math.max(0, p)); const k = player.at(p); if (k !== hot) { hot = k; dirty = true; } }
  follow(dt); if (dirty) { dirty = false; draw(); } requestAnimationFrame(tick);
}
const clock = (s: number) => { $('time').textContent = `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
let toastT = 0; function toast(m: string, ms = 5000) { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = window.setTimeout(() => (t.hidden = true), ms); }

// ---------- grabación
const WORKLET = `registerProcessor('cap',class extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(1024);this.n=0;this.s=0}process(i){const x=i[0][0];if(x){if(!this.s){this.s=1;this.port.postMessage({t:currentTime})}for(let k=0;k<x.length;k++){this.b[this.n++]=x[k];if(this.n===1024){this.port.postMessage(this.b.slice());this.n=0}}}return true}})`;
async function start() {
  if (busy) return; busy = true; stopPlay(); let stream: MediaStream | null = null, ctx: AudioContext | null = null;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotSupportedError');
    const base = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: P.mic ? { ...base, deviceId: { exact: P.mic } } : base }); }
    catch (e) { if (P.mic && (e as DOMException).name === 'OverconstrainedError') { P.mic = ''; stream = await navigator.mediaDevices.getUserMedia({ audio: base }); } else throw e; }
    ctx = new AudioContext({ latencyHint: 'interactive' }); await ctx.resume();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })); await ctx.audioWorklet.addModule(url); URL.revokeObjectURL(url);
    const src = ctx.createMediaStreamSource(stream), node = new AudioWorkletNode(ctx, 'cap', { numberOfOutputs: 0 }); const c = ctx, st = stream;
    const pr = practice, metro = pr ? P.pmetro : P.tempo === 'metronome', countIn = !!pr || P.countIn, tempo = pr ? pr.bpm : P.bpm, mt = pr ? pr.solo.meter : P.meter; let timer = 0; const e = new Engine(ctx.sampleRate, P, P.gate); if (pr) { pr.take = []; pr.audio = []; pr.origin = undefined; pr.result = null; pr.done = false; hot = 0; } else { origin = undefined; events = []; score = null; systems = []; hot = -1; } scrollX = scrollY = 0; manual = 0; lastCount = 0;
    let accept = !metro || !countIn;
    const begin = (t0: number) => {
      if (!metro) return; const compound = mt !== 'auto' && mt.den === 8, beats = mt === 'auto' ? 4 : compound ? mt.num / 3 : mt.num, per = 60 / tempo; const first = c.currentTime + .25; let i = countIn ? -beats : 0; const down = first + (countIn ? beats * per : 0);
      if (pr) pr.origin = down - t0; else { origin = down - t0; e.scribe.origin = origin; }
      const plan = () => { while (first + (i + (countIn ? beats : 0)) * per < c.currentTime + .15) { const at = first + (i + (countIn ? beats : 0)) * per, strong = ((i % beats) + beats) % beats === 0; if (pr || P.click || i < 0) click(c, at, strong); const k = i; if (k <= 0) setTimeout(() => { if (live?.e !== e) return; $('count').hidden = k >= 0; $('count').textContent = String(k + beats + 1); $('empty').hidden = true; }, Math.max(0, (at - c.currentTime) * 1000)); i++; } };
      plan(); timer = window.setInterval(plan, 40);
      if (countIn) setTimeout(() => (accept = true), (down - c.currentTime - per * .6) * 1000);
    };
    const zero = new Float32Array(1024);
    node.port.onmessage = m => { if (!live) return; if (m.data.t !== undefined) begin(m.data.t); else e.push(accept ? m.data : zero); };
    live = { ctx, e, stream, stop() { clearInterval(timer); node.port.onmessage = null; src.disconnect(); st.getTracks().forEach(t => t.stop()); void c.close(); } };
    st.getAudioTracks()[0].onended = () => { if (live?.e === e) { stop(); toast('El micrófono se desconectó. La toma se guardó hasta ese momento.'); } };
    src.connect(node); if (pr) message(); else { eng.setScore(new Scribe(P).build([]), true); $('empty').hidden = false; $('emptyMsg').textContent = 'Escuchando…'; } ui(); window.Native?.keepAwake(true); dirty = true;
  } catch (err) {
    stream?.getTracks().forEach(t => t.stop()); void ctx?.close(); live = null; const n = (err as DOMException).name;
    toast(n === 'NotAllowedError' ? 'La app no tiene permiso para usar el micrófono. Actívalo en los ajustes del sistema y vuelve a pulsar Grabar.' : n === 'NotFoundError' ? 'No se encontró ningún micrófono. Conecta uno y vuelve a pulsar Grabar.' : `No se pudo abrir el micrófono (${n || err}). Cierra otras apps que lo usen e inténtalo de nuevo.`, 9000); ui();
  } finally { busy = false; }
}
function click(c: AudioContext, t: number, strong: boolean) { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = strong ? 3200 : 2500; g.gain.setValueAtTime(strong ? .5 : .3, t); g.gain.exponentialRampToValueAtTime(.001, t + .025); o.connect(g).connect(c.destination); o.start(t); o.stop(t + .03); }
function stop() {
  if (!live) return; const l = live; l.e.finish();
  if (practice) { const p = practice; p.take = l.e.seg.notes.slice(); p.audio = l.e.audio; p.rate = l.e.rate; live = null; l.stop(); hot = -2; manual = 0; $('count').hidden = true; window.Native?.keepAwake(false); judge(true); ui(); return; }
  events = l.e.seg.notes.slice(); audio = l.e.audio; rate = l.e.rate; live = null; l.stop(); hot = -2; $('count').hidden = true; window.Native?.keepAwake(false);
  rebuild(); autosave(); ui(); if (!events.length) { toast('No se detectó ninguna nota. Acerca el micrófono o sube la sensibilidad del micrófono en Ajustes.', 8000); }
}
function autosave() { try { localStorage.setItem('pv.last', project()); } catch { /* sin espacio */ } }
const project = () => JSON.stringify({ app: 'partitura-viva', version: 1, title, origin, settings: P, events });
function ui() {
  const on = !!live; $('rec').classList.toggle('on', on); $('recT').textContent = on ? 'Parar' : practice ? (practice.done ? 'Otra vez' : 'Tocar') : events.length ? 'Nueva toma' : 'Grabar'; $<HTMLButtonElement>('play').disabled = on || (practice ? !practice.audio.length || !practice.take.length : !audio.length || !events.length); $('play').textContent = player && !player.solo ? 'Parar' : 'Escuchar';
  $('fix').hidden = on || !!practice || !events.length; $('prac').hidden = !practice; $('hear').textContent = player?.solo ? 'Parar' : 'Oír el solo'; for (const id of ['hear', 'speed', 'pmetro', 'pexit', 'openPrac']) $<HTMLButtonElement>(id).disabled = on; $('view').textContent = P.view === 'strip' ? 'Ver página' : 'Ver tira'; if (!on) { $('empty').hidden = !!practice || !!events.length; $('emptyMsg').textContent = 'Pulsa Grabar y empieza a tocar. Mejor en una sala tranquila, con el micrófono a un metro del instrumento.'; }
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-exp]')) b.disabled = on || !events.length || (b.dataset.exp === 'wav' && !audio.length); $<HTMLButtonElement>('openMenu').disabled = on || !!practice; $<HTMLButtonElement>('openSet').disabled = $<HTMLButtonElement>('insBtn').disabled = on; resize();
}

// ---------- reproducción
let player: { ctx: AudioContext; t0: number; solo: boolean; at(t: number): number } | null = null;
const lastAt = (on: number[]) => (t: number) => { let k = -2; on.forEach((x, i) => { if (x <= t + .02) k = i; }); return k; };
function play() {
  const mine = player && !player.solo; stopPlay(); const pr = practice, src = pr ? pr.audio : audio, hz = pr ? pr.rate : rate; if (mine || !src.length) return; const n = src.reduce((a, c) => a + c.length, 0), ctx = new AudioContext(), b = ctx.createBuffer(1, n, hz), d = b.getChannelData(0); let o = 0; for (const c of src) for (let i = 0; i < c.length; i++) d[o++] = c[i] / 32768;
  const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(ctx.currentTime + .05); const me = player = { ctx, t0: ctx.currentTime + .05, solo: false, at: lastAt(pr ? (pr.result?.marks ?? []).map(m => (m.event === undefined ? Infinity : pr.take[m.event].on)) : score!.notes.map(x => x.on)) }; manual = 0; s.onended = () => { if (player === me) stopPlay(); }; ui();
}
function stopPlay() { if (!player) return; void player.ctx.close(); player = null; hot = -2; dirty = true; ui(); }

// ---------- práctica
const OKC = '#1f7a3d', LATE = '#9a5b00', BAD = '#b3261e', NOW = '#1d5fa8'; // NOW: la nota que toca ahora
interface Best { points: number; bpm: number }
const store = <T>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? d; } catch { return d; } };
const keep = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const best = (): Record<string, Best> => store('pv.points', {}), mySolos = (): Solo[] => store('pv.solos', []);
/** Colores de las notas ya evaluadas. */
function theme(): Theme {
  if (!practice) return TH; const r = practice.result, t = { ...TH, accent: NOW }; if (!r) return t;
  return { ...t, mark: i => { const m = r.marks[i]; if (!m || m.state === 'pending') return undefined; if (m.state !== 'ok') return { color: BAD, sign: 'x' }; if (m.dev !== undefined && m.timing < .6) return { color: LATE, sign: m.dev < 0 ? 'early' : 'late' }; return { color: OKC }; } };
}
function enter(s: Solo) {
  if (live) return; stopPlay(); practice = { solo: s, take: [], audio: [], rate: 24000, bpm: s.bpm * P.speed / 100, result: null, done: false, ins: P.instrument };
  scrollX = scrollY = 0; manual = 0; hot = -2; clock(0); $<HTMLDialogElement>('solos').close(); message(); rebuild(); ui();
}
function leave() { if (!practice || live) return; stopPlay(); practice = null; scrollX = scrollY = 0; hot = -2; clock(0); rebuild(); ui(); }
/** Evalúa la toma; en directo también mueve el cursor y termina sola al acabar el solo. */
function judge(final: boolean) {
  const p = practice!, e = live?.e, ev = e ? e.notes() : p.take, now = e?.seg.now ?? 0;
  const metro = p.origin !== undefined; p.result = grade(p.solo, p.ins, ev, { bpm: p.bpm, origin: p.origin, now: final ? undefined : now }); dirty = true;
  if (!final && e) {
    const t = score!.notes, n = t.length, tail = e.seg.notes[e.seg.notes.length - 1]; if (metro) hot = Math.max(0, lastAt(t.map(x => x.on + p.origin!))(now)); else hot = Math.min(n - 1, p.result.last + 1);
    message(); const end = metro ? now > p.origin! + t[n - 1].off + Math.max(.6, 60 / p.bpm) : p.result.last === n - 1 && !tail?.open && now - (tail?.off ?? now) > 1.2; if (end) stop(); return;
  }
  p.done = true; let record = false;
  if (ev.length) { const b = best(), old = b[p.solo.id]; if (p.result.points > (old?.points ?? 0)) { b[p.solo.id] = { points: p.result.points, bpm: Math.round(p.bpm) }; record = keep('pv.points', b); } }
  message(record);
}
function message(record = false) {
  const p = practice, m = $('pracMsg'); if (!p) return; const r = p.result, n = p.solo.notes.length, pct = (x: number) => `${Math.round(x * 100)} %`; m.replaceChildren();
  if (live) { m.textContent = r ? `Notas correctas: ${r.correct} de ${n}` : P.pmetro ? 'Entra después de la cuenta.' : 'Empieza cuando quieras.'; return; }
  if (!p.done || !r) { m.textContent = P.pmetro ? 'Pulsa Tocar: suena un compás de entrada. Usa auriculares para que el metrónomo no entre en el micrófono.' : 'Pulsa Tocar y empieza cuando quieras, a tu velocidad.'; return; }
  if (!p.take.length) { m.textContent = 'No se detectó ninguna nota. Acerca el micrófono o sube la sensibilidad en Ajustes.'; return; }
  const b = document.createElement('b'), bar = hardestBar(p.solo, r); b.textContent = `${r.points} puntos`;
  m.append(b, `${record ? ', tu mejor marca' : ''}. Notas: ${r.correct} de ${n}. Ritmo: ${pct(r.rhythm)}.${r.extras ? ` Notas de más: ${r.extras}.` : ''}${bar && r.points < 950 ? ` Repasa el compás ${bar}.` : ''}`);
}
/** Toca el solo con un sonido sencillo para aprenderlo de oído. */
function hear() {
  const on = player?.solo; stopPlay(); if (on || !practice) return; const p = practice, t = schedule(p.solo, p.bpm), N = place(p.solo, P.instrument), ctx = new AudioContext(), t0 = ctx.currentTime + .1, skip = t[0].on, out = ctx.createGain(); out.gain.value = .35; out.connect(ctx.destination);
  N.forEach((n, i) => { const o = ctx.createOscillator(), g = ctx.createGain(), a = t0 + t[i].on - skip, d = Math.max(.05, (t[i].off - t[i].on) * (n.staccato ? .5 : .95)); o.type = 'triangle'; o.frequency.value = 440 * 2 ** ((n.midi - 69) / 12); g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(1, a + .015); g.gain.setValueAtTime(.9, a + d * .7); g.gain.linearRampToValueAtTime(0, a + d); o.connect(g).connect(out); o.start(a); o.stop(a + d + .02); if (i === N.length - 1) o.onended = () => { if (player === me) stopPlay(); }; });
  const me = player = { ctx, t0, solo: true, at: lastAt(t.map(x => x.on - skip)) }; manual = 0; ui();
}
function listSolos() {
  const b = best(), box = $('soloList'), mine = mySolos(); box.replaceChildren();
  for (const s of [...SOLOS, ...mine]) {
    const row = document.createElement('div'), go = document.createElement('button'), t = document.createElement('span'), by = document.createElement('small'), pts = document.createElement('span'); row.className = 'solo'; go.type = 'button'; go.dataset.solo = s.id; pts.className = 'best';
    t.textContent = s.title; by.textContent = `${s.by}, ${s.meter.num}/${s.meter.den}, pulso ${s.bpm}`; pts.textContent = b[s.id] ? `${b[s.id].points} puntos` : 'Nuevo'; go.append(t, by, pts); go.onclick = () => enter(s); row.append(go);
    if (mine.includes(s)) { const del = document.createElement('button'); del.type = 'button'; del.textContent = 'Quitar'; del.setAttribute('aria-label', `Quitar ${s.title}`); del.onclick = () => { if (del.dataset.sure) { keep('pv.solos', mySolos().filter(x => x.id !== s.id)); const q = best(); delete q[s.id]; keep('pv.points', q); if (practice?.solo.id === s.id) leave(); listSolos(); } else { del.dataset.sure = '1'; del.textContent = '¿Seguro?'; } }; row.append(del); }
    box.append(row);
  }
  const ids = new Set([...SOLOS, ...mine].map(s => s.id)), all = Object.entries(b).filter(([k]) => ids.has(k)); $('total').textContent = all.length ? `Total: ${all.reduce((a, [, v]) => a + v.points, 0)} puntos en ${all.length} ${all.length === 1 ? 'solo' : 'solos'}` : 'Aún no tienes puntos.';
  $<HTMLButtonElement>('soloMine').disabled = !events.length;
}
function addSolo(s: Solo) { if (!keep('pv.solos', [...mySolos(), s])) toast('No queda espacio para guardar este solo, pero puedes practicarlo ahora.', 7000); enter(s); }
const newId = () => `mio-${Date.now().toString(36)}`;
function practiceMine() {
  if (!events.length) return; const s = new Scribe(P, origin).build(events, true);
  addSolo(soloFromScore(s, P.concertPitch, newId(), title.trim() || 'Solo sin título'));
}
async function practiceFile(f: File) {
  try { if (/\.mxl$/i.test(f.name)) throw new Error('Ese archivo está comprimido (.mxl). Expórtalo como MusicXML sin comprimir (.musicxml).'); const { solo, repeats } = parseMusicXML(await f.text(), newId(), f.name.replace(/\.[^.]+$/, '')); addSolo(solo); if (repeats) toast('Este solo tiene repeticiones. En la práctica se toca una sola vez, sin repetir.', 8000); }
  catch (e) { toast((e as Error).message, 8000); $<HTMLDialogElement>('solos').close(); }
}

// ---------- archivos
function save(name: string, mime: string, data: Uint8Array | string) {
  const u = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  if (window.Native) { let s = ''; for (let i = 0; i < u.length; i += 32766) s += btoa(String.fromCharCode(...u.subarray(i, i + 32766))); window.Native.save(name, mime, s); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([u as BlobPart], { type: mime })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function pdf() {
  const s0 = score!; const e = new Engraver(); e.setScore(s0, false); const w = 1654, h = 2339, u = 13.2, mx = 110, S = e.systems((w - 2 * mx) / u), pages: { jpg: Uint8Array; w: number; h: number }[] = []; let i = 0;
  while (i < S.length) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = '#000'; let y = 170;
    if (!pages.length) { g.textAlign = 'center'; g.font = '600 46px Georgia,"Noto Serif",serif'; g.fillText(title, w / 2, 150, w - 2 * mx); g.font = '26px Georgia,"Noto Serif",serif'; g.textAlign = 'left'; g.fillText(s0.instrument.name + (P.concertPitch ? ', sonido real' : ''), mx, 215); g.textAlign = 'right'; g.fillText(`${s0.meter.den === 8 ? 'Negra con puntillo' : 'Negra'} = ${Math.round(s0.bpm)}${s0.swing ? ', swing' : ''}`, w - mx, 215); y = 340; }
    for (; i < S.length && y < h - 190; i++, y += 13.6 * u) { g.save(); g.translate(mx, y); g.scale(u, u); e.system(g, S[i], { ink: '#000', accent: '#000', soft: '#000' }, { hot: -2, time: i === 0, end: true }); g.restore(); }
    g.textAlign = 'center'; g.font = '22px Georgia,serif'; g.fillStyle = '#000'; g.textBaseline = 'alphabetic'; g.fillText(String(pages.length + 1), w / 2, h - 60);
    const b = await new Promise<Blob>(r => c.toBlob(q => r(q!), 'image/jpeg', .9)); pages.push({ jpg: new Uint8Array(await b.arrayBuffer()), w, h });
  } return toPDF(pages);
}
async function exp(k: string) {
  if (!score) return; const f = (title.trim() || 'Solo').replace(/[\\/:*?"<>|]+/g, ' ');
  if (k === 'pdf') save(f + '.pdf', 'application/pdf', await pdf()); if (k === 'xml') save(f + '.musicxml', 'application/vnd.recordare.musicxml+xml', toMusicXML(score, title)); if (k === 'mid') save(f + '.mid', 'audio/midi', toMIDI(score)); if (k === 'wav') save(f + '.wav', 'audio/wav', toWAV(audio, rate)); if (k === 'json') save(f + '.json', 'application/json', project());
}
async function importAudio(file: File) {
  stopPlay(); toast('Transcribiendo…', 60000); await new Promise(r => setTimeout(r, 30));
  try {
    const c = new OfflineAudioContext(1, 1, 48000), b = await c.decodeAudioData(await file.arrayBuffer()), n = b.length, x = new Float32Array(n); for (let k = 0; k < b.numberOfChannels; k++) { const d = b.getChannelData(k); for (let i = 0; i < n; i++) x[i] += d[i] / b.numberOfChannels; }
    const e = new Engine(b.sampleRate, P, P.gate); const step = 48000 * 4; for (let i = 0; i < n; i += step) { e.push(x.subarray(i, i + step)); toast(`Transcribiendo… ${Math.round((100 * Math.min(n, i + step)) / n)} %`, 60000); await new Promise(r => setTimeout(r)); }
    e.push(new Float32Array(9600)); e.finish(); origin = undefined; events = e.seg.notes.slice(); audio = e.audio; rate = e.rate; title = file.name.replace(/\.[^.]+$/, ''); $<HTMLInputElement>('title').value = title; scrollX = scrollY = 0; rebuild(); autosave(); ui(); toast(events.length ? `${events.length} notas transcritas` : 'No se detectó ninguna melodía en este archivo.');
  } catch { toast('No se pudo leer ese archivo de audio. Prueba con WAV, MP3 u OGG.', 8000); }
}
function openProject(txt: string, quiet = false) {
  try { const j = JSON.parse(txt); if (j.app !== 'partitura-viva' || !Array.isArray(j.events)) throw 0; const ok = j.events.filter((e: NoteEvent) => [e.on, e.off, e.midi, e.db, e.attack].every(Number.isFinite)); for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) if (j.settings && k in j.settings) (P as unknown as Record<string, unknown>)[k] = j.settings[k]; P.instrument = instrument(P.instrument).id; stopPlay(); events = ok; origin = j.origin; title = String(j.title ?? 'Solo'); audio = []; $<HTMLInputElement>('title').value = title; scrollX = scrollY = 0; rebuild(); ui(); }
  catch { if (!quiet) toast('Ese archivo no es un proyecto de Partitura Viva.'); }
}

// ---------- ajustes
type F = { k: string; label: string; help?: string; opts?: [string, string][]; get(): string | boolean | number; set(v: string): void; type?: 'check' | 'range' | 'number'; min?: number; max?: number; step?: number; show?(): boolean };
const chk = (k: keyof Prefs, label: string, help?: string, show?: () => boolean): F => ({ k, label, help, show, type: 'check', get: () => P[k] as boolean, set: v => { (P as unknown as Record<string, unknown>)[k] = v === 'true'; } });
const METERS = ['4/4', '3/4', '2/4', '5/4', '6/8', '9/8', '12/8'];
let mics: MediaDeviceInfo[] = [];
const FIELDS: (F | string)[] = [
  { k: 'ins', label: 'Instrumento', opts: INSTRUMENTS.map(i => [i.id, i.name]), get: () => P.instrument, set: v => { P.instrument = v; } },
  { k: 'cp', label: 'Notas', help: 'El saxo tenor lee una novena más arriba de lo que suena', opts: [['0', 'Escritas para el instrumento'], ['1', 'Sonido real (concierto)']], get: () => (P.concertPitch ? '1' : '0'), set: v => { P.concertPitch = v === '1'; } },
  'Compás y tonalidad',
  { k: 'mt', label: 'Compás', opts: [['auto', 'Automático'], ...METERS.map(m => [m, m] as [string, string])], get: () => (P.meter === 'auto' ? 'auto' : `${P.meter.num}/${P.meter.den}`), set: v => { const [a, b] = v.split('/').map(Number); P.meter = v === 'auto' ? 'auto' : { num: a, den: b }; P.barShift = 0; } },
  { k: 'ky', label: 'Tonalidad', help: 'La que se ve escrita en la partitura', opts: [['auto', 'Automática'], ...[false, true].flatMap(m => [0, 1, 2, 3, 4, 5, 6, -1, -2, -3, -4, -5, -6].map(f => [`${f},${+m}`, `${keyName({ fifths: f, minor: m })}${f ? ` (${Math.abs(f)}${f > 0 ? '♯' : '♭'})` : ''}`] as [string, string]))], get: () => (P.key === 'auto' ? 'auto' : `${P.key.fifths},${+P.key.minor}`), set: v => { const [f, m] = v.split(',').map(Number); P.key = v === 'auto' ? 'auto' : { fifths: f, minor: !!m }; } },
  { k: 'ac', label: 'Alteraciones', opts: [['key', 'Según la tonalidad'], ['sharp', 'Preferir sostenidos'], ['flat', 'Preferir bemoles']], get: () => P.accidentals, set: v => { P.accidentals = v as Settings['accidentals']; } },
  'Pulso',
  { k: 'tp', label: 'Pulso', help: 'Con metrónomo el ritmo sale mucho más fiable', opts: [['auto', 'Libre (automático)'], ['metronome', 'Metrónomo']], get: () => P.tempo, set: v => { P.tempo = v as Settings['tempo']; } },
  { k: 'bpm', label: 'Pulsaciones por minuto', type: 'number', min: 40, max: 240, get: () => P.bpm, set: v => { P.bpm = Math.max(40, Math.min(240, Math.round(+v) || 120)); }, show: () => P.tempo === 'metronome' },
  chk('click', 'Sonido del metrónomo', 'Usa auriculares para que no entre en el micrófono', () => P.tempo === 'metronome'), chk('countIn', 'Un compás de entrada', undefined, () => P.tempo === 'metronome'),
  { k: 'hb', label: 'Velocidad aproximada', opts: [['', 'Que la decida el escriba'], ['60', 'Lenta (balada)'], ['95', 'Media'], ['140', 'Rápida'], ['200', 'Muy rápida']], get: () => (P.hintBpm === null ? '' : String([60, 95, 140, 200].reduce((a, b) => (Math.abs(Math.log(b / P.hintBpm!)) < Math.abs(Math.log(a / P.hintBpm!)) ? b : a)))), set: v => { P.hintBpm = v ? +v : null; }, show: () => P.tempo === 'auto' },
  'Ritmo',
  { k: 'fl', label: 'Corcheas', opts: [['auto', 'Automático'], ['straight', 'Iguales (clásico, latino)'], ['swing', 'Con swing (jazz)']], get: () => P.feel, set: v => { P.feel = v as Settings['feel']; } },
  { k: 'gr', label: 'Figura más corta', opts: [['eighth', 'Corchea (más limpio)'], ['sixteenth', 'Semicorchea'], ['thirtysecond', 'Fusa (más detalle)']], get: () => P.grid, set: v => { P.grid = v as Settings['grid']; } }, chk('triplets', 'Permitir tresillos'),
  'Expresión', chk('dynamics', 'Dinámicas', 'De pp a ff y reguladores, relativas a tu propia toma'), chk('articulations', 'Acentos y staccato'), chk('slurs', 'Ligaduras de expresión'),
  { k: 'se', label: 'Detalle de la expresión', help: 'Más a la derecha, más signos', type: 'range', min: 0, max: 1, step: .05, get: () => P.sensitivity, set: v => { P.sensitivity = +v; } },
  'Micrófono y pantalla',
  { k: 'mic', label: 'Micrófono', opts: [], get: () => P.mic, set: v => { P.mic = v; } },
  { k: 'gate', label: 'Sensibilidad', help: 'Bájala si el ruido de la sala crea notas', type: 'range', min: 30, max: 70, step: 1, get: () => -P.gate, set: v => { P.gate = -v; } },
  { k: 'zm', label: 'Tamaño de la música', type: 'range', min: .7, max: 1.6, step: .05, get: () => P.zoom, set: v => { P.zoom = +v; } },
];
function fields() {
  const box = $('fields'); box.replaceChildren();
  for (const f of FIELDS) {
    if (typeof f === 'string') { const h = document.createElement('h3'); h.textContent = f; box.append(h); continue; } if (f.show && !f.show()) continue;
    const l = document.createElement('label'); l.className = 'row'; const t = document.createElement('span'); t.textContent = f.label; if (f.help) { const s = document.createElement('small'); s.textContent = f.help; t.append(s); } l.append(t);
    let c: HTMLInputElement | HTMLSelectElement; const opts = f.k === 'mic' ? [['', 'El del sistema'], ...mics.filter(m => m.deviceId && m.deviceId !== 'default').map((m, i) => [m.deviceId, m.label || `Micrófono ${i + 1}`])] : f.opts;
    if (opts) { c = document.createElement('select'); for (const [v, n] of opts) c.append(new Option(n, v)); c.value = String(f.get()); if (c.selectedIndex < 0) c.selectedIndex = 0; }
    else { c = document.createElement('input'); c.type = f.type === 'check' ? 'checkbox' : f.type!; if (f.type === 'check') (c as HTMLInputElement).checked = !!f.get(); else { c.min = String(f.min); c.max = String(f.max); if (f.step) c.step = String(f.step); c.value = String(f.get()); } }
    c.dataset.k = f.k; c.onchange = () => { f.set(f.type === 'check' ? String((c as HTMLInputElement).checked) : c.value); savePrefs(); rebuild(); ui(); if (['tp', 'bpm'].includes(f.k)) fields(); }; l.append(c); box.append(l);
  }
}
async function openSettings(focus?: string) { try { mics = (await navigator.mediaDevices?.enumerateDevices() ?? []).filter(d => d.kind === 'audioinput'); } catch { mics = []; } fields(); $<HTMLDialogElement>('set').showModal(); if (focus) $('fields').querySelector<HTMLElement>(`[data-k=${focus}]`)?.focus(); }
function fix(k: string) {
  if (!score) return; if (k === 'undo') { events = events.slice(0, -1); }
  if (k === 'half' || k === 'double') { if (P.tempo === 'metronome') { toast('Con metrónomo el pulso es fijo. Cambia las pulsaciones en Ajustes.'); return; } const b = score.bpm * (score.meter.den === 8 ? 1.5 : 1) * (k === 'half' ? .5 : 2); if (b < 35 || b > 300) { toast('El pulso ya está en su límite.'); return; } P.hintBpm = Math.round(b / (P.meter !== 'auto' && P.meter.den === 8 ? 1.5 : 1)); P.barShift = 0; }
  if (k === 'left') P.barShift--; if (k === 'right') P.barShift++; savePrefs(); rebuild(); autosave(); ui();
}

// ---------- eventos
for (const v of [50, 60, 70, 80, 90, 100, 110, 120]) $<HTMLSelectElement>('speed').append(new Option(`${v} %`, String(v))); $<HTMLSelectElement>('speed').value = String(P.speed); $<HTMLInputElement>('pmetro').checked = P.pmetro;
/** Cambiar las condiciones empieza un intento nuevo. */
const retry = () => { savePrefs(); if (!practice) return; stopPlay(); practice.bpm = practice.solo.bpm * P.speed / 100; practice.result = null; practice.done = false; practice.take = []; practice.audio = []; message(); rebuild(); ui(); };
$('speed').onchange = e => { P.speed = +(e.target as HTMLSelectElement).value; retry(); }; $('pmetro').onchange = e => { P.pmetro = (e.target as HTMLInputElement).checked; retry(); };
$('openPrac').onclick = () => { listSolos(); $<HTMLDialogElement>('solos').showModal(); }; $('hear').onclick = hear; $('pexit').onclick = leave; $('soloMine').onclick = practiceMine; $('soloFile').onclick = () => $('fileS').click();
$<HTMLInputElement>('fileS').onchange = e => { const i = e.target as HTMLInputElement, f = i.files?.[0]; i.value = ''; if (f) void practiceFile(f); };
function resize() { const r = $('stage').getBoundingClientRect(), d = devicePixelRatio || 1; W = r.width; H = r.height; const a = Math.round(W * d), b = Math.round(H * d); if (cv.width !== a || cv.height !== b) { cv.width = a; cv.height = b; } relayout(); }
new ResizeObserver(resize).observe($('stage'));
$('rec').onclick = () => (live ? stop() : void start()); $('play').onclick = play; $('view').onclick = () => { P.view = P.view === 'strip' ? 'page' : 'strip'; savePrefs(); scrollX = scrollY = 0; manual = 0; ui(); };
$('openSet').onclick = () => void openSettings(); $('insBtn').onclick = () => void openSettings('ins'); $('openMenu').onclick = () => $<HTMLDialogElement>('menu').showModal();
$<HTMLInputElement>('title').oninput = e => { title = (e.target as HTMLInputElement).value; }; $<HTMLInputElement>('title').onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };
document.querySelectorAll<HTMLElement>('[data-exp]').forEach(b => (b.onclick = () => void exp(b.dataset.exp!))); document.querySelectorAll<HTMLElement>('[data-fix]').forEach(b => (b.onclick = () => fix(b.dataset.fix!)));
$('impA').onclick = () => $('fileA').click(); $('impP').onclick = () => $('fileP').click();
$<HTMLInputElement>('fileA').onchange = e => { const i = e.target as HTMLInputElement, f = i.files?.[0]; i.value = ''; if (f) { $<HTMLDialogElement>('menu').close(); void importAudio(f); } }; $<HTMLInputElement>('fileP').onchange = async e => { const i = e.target as HTMLInputElement, f = i.files?.[0]; i.value = ''; if (f) { $<HTMLDialogElement>('menu').close(); openProject(await f.text()); } };
let drag: { x: number; y: number } | null = null; cv.onpointerdown = e => { drag = { x: e.clientX, y: e.clientY }; cv.setPointerCapture(e.pointerId); }; cv.onpointermove = e => { if (!drag) return; if (P.view === 'strip') scrollX = Math.max(0, scrollX - (e.clientX - drag.x) / sp); else scrollY = Math.max(0, scrollY - (e.clientY - drag.y) / sp); drag = { x: e.clientX, y: e.clientY }; manual = performance.now(); dirty = true; }; cv.onpointerup = cv.onpointercancel = () => (drag = null);
cv.addEventListener('wheel', e => { const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; if (P.view === 'strip') scrollX = Math.max(0, scrollX + d / sp); else scrollY = Math.max(0, scrollY + d / sp); manual = performance.now(); dirty = true; e.preventDefault(); }, { passive: false });
addEventListener('keydown', e => { if (e.code === 'Space' && !document.querySelector('dialog[open]') && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); live ? stop() : void start(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden && window.Native && live) { stop(); toast('La grabación se paró porque la app pasó a segundo plano. Tu toma está guardada.', 8000); } });
window.__pv = { get score() { return score; }, get events() { return events; }, get practice() { return practice; }, toMusicXML: () => toMusicXML(score!, title), pdf };
document.fonts.load('4px Bravura', '\uE050').then(() => { dirty = true; }); document.fonts.ready.then(() => { dirty = true; });
{ const l = localStorage.getItem('pv.last'); if (l) openProject(l, true); } facts(); ui(); requestAnimationFrame(tick);
