import type { AudioSystem } from './AudioSystem';
import type { Samples } from './samples';

/**
 * Rider voice (V1–V14). One line at a time; a line with higher priority cuts in, an equal or lower one waits its turn
 * or is dropped. A short global gap and per-line cooldowns keep her from talking too much; `chance` lets frequent
 * moments (near miss, combo) speak only sometimes. Music ducks ~3 dB while she talks.
 */
export interface SayOpts { priority?: number; chance?: number; cooldown?: number }

export class Voice {
  private until = 0;
  private prio = 0;
  private next = new Map<string, number>();
  private cur: GainNode | null = null;
  /** debug: last line spoken */
  last = '';

  constructor(private sys: AudioSystem, private samples: Samples) {}

  /** Preload every voice file (small) once the context exists. */
  preload(codes: string[]): void { for (const c of codes) if (this.samples.has(c)) void this.samples.load(c); }

  say(code: string, o: SayOpts = {}): boolean {
    if (!this.sys.ready) return false;
    const now = this.sys.now, prio = o.priority ?? 1;
    if ((o.chance ?? 1) < 1 && Math.random() > (o.chance ?? 1)) return false;
    if ((this.next.get(code) ?? 0) > now) return false;
    if (now < this.until + 0.35 && prio <= this.prio) return false;
    if (this.cur && now < this.until) { const c = this.cur; c.gain.setTargetAtTime(0, now, 0.03); setTimeout(() => c.disconnect(), 200); }
    const g = this.sys.ctx!.createGain();
    g.connect(this.sys.voice);
    const len = this.samples.play(code, g);
    if (!len) {
      // no file yet: silent (only listed as a placeholder in the debug overlay) – no synthetic voice in the mix
      if (this.samples.has(code)) void this.samples.load(code);   // first time: still decoding
      this.samples.placeholder(code);
      g.disconnect();
      return false;
    }
    this.cur = g;
    this.until = now + len;
    this.prio = prio;
    this.next.set(code, now + (o.cooldown ?? 5));
    this.sys.duckMusic(len + 0.1);
    this.last = code;
    return true;
  }
}
