import { instrument } from './instruments.ts';
import { PitchTracker, type Frame } from './pitch.ts';
import { Segmenter, type NoteEvent } from './segmenter.ts';
import { Scribe, type Score, type Settings } from './score.ts';

/** Une audio → alturas → notas → partitura. Se usa igual en directo y con archivos. */
export class Engine {
  readonly seg: Segmenter; scribe: Scribe; private pt: PitchTracker;
  audio: Int16Array[] = []; frame: Frame | null = null; readonly rate: number;
  constructor(sampleRate: number, s: Settings, gateDb = -52, origin?: number) {
    const i = instrument(s.instrument);
    this.seg = new Segmenter({ gateDb }); this.scribe = new Scribe(s, origin);
    this.pt = new PitchTracker(sampleRate, i.lo, i.hi, f => { this.frame = f; this.seg.push(f); }, b => { const o = new Int16Array(b.length); for (let k = 0; k < b.length; k++) o[k] = Math.max(-32768, Math.min(32767, b[k] * 32767)); this.audio.push(o); });
    this.rate = this.pt.rate;
  }
  push(x: Float32Array) { this.pt.push(x); }
  finish() { this.seg.flush(); }
  notes(): NoteEvent[] { return this.seg.snapshot().filter(n => !n.open || this.seg.now - n.on > .06); }
  score(final = false): Score { return this.scribe.build(this.notes(), final); }
}
