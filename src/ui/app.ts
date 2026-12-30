import { Engine } from '../core/engine.ts';
import { toMIDI, toMusicXML, toPDF, toWAV } from '../core/export.ts';
import { INSTRUMENTS, instrument } from '../core/instruments.ts';
import { keyName, wrapFifths } from '../core/key.ts';
import { DEFAULTS, Scribe, type Score, type Settings } from '../core/score.ts';
import type { NoteEvent } from '../core/segmenter.ts';
import { Engraver, type Sys, type Theme } from './engrave.ts';

const $ = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
declare global { interface Window { Native?: { save(name: string, mime: string, b64: string): void; keepAwake(on: boolean): void }; __pv?: unknown } }
interface Prefs extends Settings { view: 'strip' | 'page'; click: boolean; countIn: boolean; gate: number; mic: string; zoom: number; }
const load = (): Prefs => { const d: Prefs = { ...DEFAULTS, view: innerWidth > innerHeight ? 'strip' : 'page', click: true, countIn: true, gate: -52, mic: '', zoom: 1 }; try { return { ...d, ...JSON.parse(localStorage.getItem('pv.prefs') ?? '{}') }; } catch { return d; } };
const P = load(); const savePrefs = () => { try { localStorage.setItem('pv.prefs', JSON.stringify(P)); } catch { /* almacenamiento lleno o bloqueado */ } };
const TH: Theme = { ink: '#17130f', accent: '#b3261e', soft: '#8b7d6b' };
const cv = $<HTMLCanvasElement>('cv'), cx = cv.getContext('2d')!; const eng = new Engraver();
let events: NoteEvent[] = [], audio: Int16Array[] = [], rate = 24000, score: Score | null = null, scribe = new Scribe(P), origin: number | undefined, title = 'Solo sin título';
let live: { ctx: AudioContext; e: Engine; stream: MediaStream; stop(): void } | null = null;
let systems: Sys[] = [], hot = -2, scrollX = 0, scrollY = 0, manual = 0, dirty = true, W = 0, H = 0, sp = 10, busy = false;

// ---------- partitura
function rebuild(final = true) {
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
    eng.system(cx, s, TH, { hot, time: false, view: [scrollX - 2, scrollX + W / sp], end: true, staffTo: live ? Math.max(s.w, scrollX + W / sp) : s.w }); cx.restore();
    cx.save(); cx.translate(0, y); cx.scale(sp, sp); cx.strokeStyle = cx.fillStyle = TH.ink; eng.staff(cx, 0, hw); eng.head(cx, true); cx.restore();
  } else systems.forEach((s, i) => { const y = (5 + i * SYS - scrollY) * sp; if (y < -9 * sp || y > H + 6 * sp) return; cx.save(); cx.translate(sp, y); cx.scale(sp, sp); eng.system(cx, s, TH, { hot, time: i === 0, end: true, staffTo: live && i === systems.length - 1 ? W / sp - 2 : undefined }); cx.restore(); });
}
/** Lleva la vista hacia la nota actual con un desplazamiento continuo. */
function follow(dt: number) {
  if (!systems.length || !score) return; const n = hot >= 0 ? hot : live ? score.notes.length - 1 : -1; const vw = W / sp, vh = H / sp;
  const maxX = Math.max(0, systems[0].w - vw + eng.headWidth(true) + 2), maxY = Math.max(0, systems.length * SYS + 1 - vh); let tx = scrollX, ty = scrollY;
  if (n >= 0 && performance.now() - manual > 2500) {
    if (P.view === 'strip') { const x = eng.noteX(systems[0], n); if (x != null) tx = Math.max(0, x - (vw - eng.headWidth(true)) * (live ? .72 : .4)); if (!live) tx = Math.min(tx, maxX); }
    else { const i = systems.findIndex(s => eng.noteX(s, n) != null); if (i >= 0) ty = Math.max(0, Math.min(live ? 1e9 : maxY, i * SYS + 7 - vh * .6)); }
    const k = 1 - Math.exp(-dt * 3.2); if (Math.abs(tx - scrollX) > .01) { scrollX += (tx - scrollX) * k; dirty = true; } if (Math.abs(ty - scrollY) > .01) { scrollY += (ty - scrollY) * k; dirty = true; }
  } else { const a = Math.max(0, Math.min(maxX, scrollX)), b = Math.max(0, Math.min(maxY, scrollY)); if (!live && (a !== scrollX || b !== scrollY)) { scrollX = a; scrollY = b; dirty = true; } }
}
function facts() {
  const f = $('facts'); $('insBtn').textContent = instrument(P.instrument).name;
  if (!score || !score.notes.length) { f.textContent = P.tempo === 'metronome' ? `Metrónomo a ${P.bpm}` : 'Pulso, compás y tonalidad automáticos'; f.textContent = [P.meter === 'auto' ? 'Compás automático' : `${P.meter.num}/${P.meter.den}`, P.key === 'auto' ? 'tonalidad automática' : keyName(P.key), P.tempo === 'metronome' ? `metrónomo a ${P.bpm}` : 'pulso libre'].join(', '); return; }
  const s = score; f.textContent = `${s.meter.num}/${s.meter.den}, ${keyName(s.key)}, pulso ${Math.round(s.bpm)}${s.swing ? ', swing' : ''}`;
  f.title = P.concertPitch || !s.instrument.fifths ? '' : `Suena en ${keyName({ fifths: wrapFifths(s.key.fifths - s.instrument.fifths), minor: s.key.minor })}`;
}
const NAMES = ['Do', 'Do♯', 'Re', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];
let lastT = 0, lastBuild = 0, lastCount = 0;
function tick(t: number) {
  const dt = Math.min(.1, (t - lastT) / 1000); lastT = t;
  if (live) {
    const e = live.e, f = e.seg.last; const n = e.seg.notes.length;
    if (n && (n !== lastCount || t - lastBuild > 180) && t - lastBuild > 45) { lastBuild = t; lastCount = n; rebuild(false); $('empty').hidden = true; }
    if (f) { const v = f.conf > .7 && f.db > e.seg.gate; const m = f.midi + (score?.transpose ?? (P.concertPitch ? 0 : instrument(P.instrument).transpose)); $('note').textContent = v ? NAMES[((Math.round(m) % 12) + 12) % 12] : '–'; const c = Math.round((m - Math.round(m)) * 100); $('cents').textContent = v ? `${c > 0 ? '+' : ''}${c} cents` : ''; $('lvl').style.transform = `scaleX(${Math.max(0, Math.min(1, (f.db + 65) / 60))})`; }
    clock(e.seg.now);
  }
  if (player) { const p = player.ctx.currentTime - player.t0; clock(Math.max(0, p)); let k = -2; for (let i = 0; i < (score?.notes.length ?? 0); i++) if (score!.notes[i].on <= p + .02) k = i; if (k !== hot) { hot = k; dirty = true; } }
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
    const metro = P.tempo === 'metronome'; let timer = 0; const e = new Engine(ctx.sampleRate, P, P.gate); origin = undefined; events = []; score = null; systems = []; scrollX = scrollY = 0; hot = -1; lastCount = 0;
    let accept = !metro || !P.countIn;
    const begin = (t0: number) => {
      if (!metro) return; const compound = P.meter !== 'auto' && P.meter.den === 8, beats = P.meter === 'auto' ? 4 : compound ? P.meter.num / 3 : P.meter.num, per = 60 / P.bpm; const first = c.currentTime + .25; let i = P.countIn ? -beats : 0; const down = first + (P.countIn ? beats * per : 0);
      origin = down - t0; e.scribe.origin = origin;
      const plan = () => { while (first + (i + (P.countIn ? beats : 0)) * per < c.currentTime + .15) { const at = first + (i + (P.countIn ? beats : 0)) * per, strong = ((i % beats) + beats) % beats === 0; if (P.click || i < 0) click(c, at, strong); const k = i; if (k <= 0) setTimeout(() => { if (live?.e !== e) return; $('count').hidden = k >= 0; $('count').textContent = String(k + beats + 1); $('empty').hidden = true; }, Math.max(0, (at - c.currentTime) * 1000)); i++; } };
      plan(); timer = window.setInterval(plan, 40);
      if (P.countIn) setTimeout(() => (accept = true), (down - c.currentTime - per * .6) * 1000);
    };
    const zero = new Float32Array(1024);
    node.port.onmessage = m => { if (!live) return; if (m.data.t !== undefined) begin(m.data.t); else e.push(accept ? m.data : zero); };
    live = { ctx, e, stream, stop() { clearInterval(timer); node.port.onmessage = null; src.disconnect(); st.getTracks().forEach(t => t.stop()); void c.close(); } };
    st.getAudioTracks()[0].onended = () => { if (live?.e === e) { stop(); toast('El micrófono se desconectó. La toma se guardó hasta ese momento.'); } };
    src.connect(node); eng.setScore(new Scribe(P).build([]), true); $('empty').hidden = false; $('emptyMsg').textContent = 'Escuchando…'; ui(); window.Native?.keepAwake(true); dirty = true;
  } catch (err) {
    stream?.getTracks().forEach(t => t.stop()); void ctx?.close(); live = null; const n = (err as DOMException).name;
    toast(n === 'NotAllowedError' ? 'La app no tiene permiso para usar el micrófono. Actívalo en los ajustes del sistema y vuelve a pulsar Grabar.' : n === 'NotFoundError' ? 'No se encontró ningún micrófono. Conecta uno y vuelve a pulsar Grabar.' : `No se pudo abrir el micrófono (${n || err}). Cierra otras apps que lo usen e inténtalo de nuevo.`, 9000); ui();
  } finally { busy = false; }
}
function click(c: AudioContext, t: number, strong: boolean) { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = strong ? 3200 : 2500; g.gain.setValueAtTime(strong ? .5 : .3, t); g.gain.exponentialRampToValueAtTime(.001, t + .025); o.connect(g).connect(c.destination); o.start(t); o.stop(t + .03); }
function stop() {
  if (!live) return; const l = live; l.e.finish(); events = l.e.seg.notes.slice(); audio = l.e.audio; rate = l.e.rate; live = null; l.stop(); hot = -2; $('count').hidden = true; window.Native?.keepAwake(false);
  rebuild(); autosave(); ui(); if (!events.length) { toast('No se detectó ninguna nota. Acerca el micrófono o sube la sensibilidad del micrófono en Ajustes.', 8000); }
}
function autosave() { try { localStorage.setItem('pv.last', project()); } catch { /* sin espacio */ } }
const project = () => JSON.stringify({ app: 'partitura-viva', version: 1, title, origin, settings: P, events });
function ui() {
  const on = !!live; $('rec').classList.toggle('on', on); $('recT').textContent = on ? 'Parar' : events.length ? 'Nueva toma' : 'Grabar'; $<HTMLButtonElement>('play').disabled = on || !audio.length || !events.length; $('play').textContent = player ? 'Parar' : 'Escuchar';
  $('fix').hidden = on || !events.length; $('view').textContent = P.view === 'strip' ? 'Ver página' : 'Ver tira'; if (!on) { $('empty').hidden = !!events.length; $('emptyMsg').textContent = 'Pulsa Grabar y empieza a tocar. Mejor en una sala tranquila, con el micrófono a un metro del instrumento.'; }
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-exp]')) b.disabled = on || !events.length || (b.dataset.exp === 'wav' && !audio.length); $<HTMLButtonElement>('openSet').disabled = $<HTMLButtonElement>('openMenu').disabled = $<HTMLButtonElement>('insBtn').disabled = on; resize();
}

// ---------- reproducción
let player: { ctx: AudioContext; t0: number } | null = null;
function play() {
  if (player) return stopPlay(); if (!audio.length) return; const n = audio.reduce((a, c) => a + c.length, 0), ctx = new AudioContext(), b = ctx.createBuffer(1, n, rate), d = b.getChannelData(0); let o = 0; for (const c of audio) for (let i = 0; i < c.length; i++) d[o++] = c[i] / 32768;
  const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(ctx.currentTime + .05); const me = player = { ctx, t0: ctx.currentTime + .05 }; manual = 0; s.onended = () => { if (player === me) stopPlay(); }; ui();
}
function stopPlay() { if (!player) return; void player.ctx.close(); player = null; hot = -2; dirty = true; ui(); }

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
window.__pv = { get score() { return score; }, get events() { return events; }, toMusicXML: () => toMusicXML(score!, title), pdf };
document.fonts.load('4px Bravura', '\uE050').then(() => { dirty = true; }); document.fonts.ready.then(() => { dirty = true; });
{ const l = localStorage.getItem('pv.last'); if (l) openProject(l, true); } facts(); ui(); requestAnimationFrame(tick);
