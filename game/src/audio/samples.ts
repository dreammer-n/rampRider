import type { AudioSystem } from './AudioSystem';
import { CODES, fileCodes } from './codes';

/**
 * Provided sound files (assets/sounds/, mapped by codes.ts FILE_CODES / fileCodes(); audio/elevenlabs/, named by code). The build picks
 * up every audio file in those folders; nothing is downloaded until a code is first needed (after the first interaction, never in the initial load).
 * Each file is decoded once and normalised to its code's loudness target. Codes without a file report themselves as
 * placeholders (`placeholders`, shown in the debug overlay and logged once to the console).
 */
const FILES = import.meta.glob('../../../audio/elevenlabs/*.{mp3,ogg,m4a,aac,wav,webm,opus}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const SOUNDS = import.meta.glob('../../../assets/sounds/**/*.{mp3,ogg,m4a,aac,wav,webm,opus}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

/** `name`: the file's name without folder or extension (music loop points are keyed by it). */
export interface Clip { buf: AudioBuffer; gain: number; name: string }

const RX = /^([A-Za-z]{1,2}\d{1,2})(?=$|[_\-. ])/;

export class Samples {
  /** code → file urls */
  readonly urls = new Map<string, string[]>();
  /** files whose name starts with no known code (debug overlay) */
  readonly unknown: string[] = [];
  readonly placeholders = new Set<string>();
  private clips = new Map<string, Clip[]>();
  private loading = new Map<string, Promise<Clip[]>>();
  private last = new Map<string, number>();
  /** url → file name without folder / extension */
  private names = new Map<string, string>();

  constructor(private sys: AudioSystem) {
    const add = (code: string, url: string) => (this.urls.get(code) ?? this.urls.set(code, []).get(code)!).push(url);
    for (const [path, url] of [...Object.entries(SOUNDS), ...Object.entries(FILES)]) this.names.set(url, path.split('/').pop()!.replace(/\.[^.]+$/, ''));
    for (const [path, url] of Object.entries(SOUNDS)) {
      const rel = path.split('/assets/sounds/')[1].replace(/\.[^.]+$/, '');
      const codes = fileCodes(rel).filter((c) => c in CODES);
      if (codes.length) for (const c of codes) add(c, url); else this.unknown.push('sounds/' + rel);
    }
    for (const [path, url] of Object.entries(FILES)) {
      const name = path.split('/').pop()!;
      const m = RX.exec(name), code = m?.[1].toUpperCase();
      if (!code || !(code in CODES)) { this.unknown.push(name); continue; }
      add(code, url);
    }
  }

  has(code: string): boolean { return this.urls.has(code); }

  /** Decoded clips of a code (fetches + decodes on first call); [] when no file exists or decoding failed. */
  load(code: string): Promise<Clip[]> {
    const done = this.clips.get(code);
    if (done) return Promise.resolve(done);
    let p = this.loading.get(code);
    if (p) return p;
    const urls = this.urls.get(code);
    if (!urls || !this.sys.ctx) return Promise.resolve([]);
    const ctx = this.sys.ctx, target = CODES[code].target, peak = !!CODES[code].peak;
    p = Promise.all(urls.map(async (u) => {
      try {
        const buf = await ctx.decodeAudioData(await (await fetch(u)).arrayBuffer());
        return { buf, gain: peak ? normalisePeak(buf, target) : normalise(buf, target), name: this.names.get(u) ?? '' };
      } catch (e) {
        console.warn(`[audio] ${code}: could not decode ${u}`, e);
        return null;
      }
    })).then((list) => {
      const ok = list.filter((x): x is Clip => !!x);
      this.clips.set(code, ok);
      return ok;
    });
    this.loading.set(code, p);
    return p;
  }

  /** Loaded clip of a code (random variation, not the same one twice in a row); null if not loaded / no file. */
  pick(code: string): Clip | null {
    const list = this.clips.get(code);
    if (!list || !list.length) return null;
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this.last.get(code)) i = (i + 1) % list.length;
    this.last.set(code, i);
    return list[i];
  }

  /** Play a loaded clip once into `dest`. Returns its length (s), or 0 if there is no clip (caller uses a placeholder). */
  play(code: string, dest: AudioNode, vol = 1, rate = 1, when = 0): number {
    const c = this.pick(code);
    if (!c || !this.sys.ctx) return 0;
    const ctx = this.sys.ctx, src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = c.buf;
    src.playbackRate.value = rate;
    g.gain.value = c.gain * vol;
    src.connect(g).connect(dest);
    src.start(when || ctx.currentTime);
    return c.buf.duration / rate;
  }

  /** Mark a code as played from a placeholder (debug overlay; console once). */
  placeholder(code: string): void {
    if (this.placeholders.has(code)) return;
    this.placeholders.add(code);
    console.info(`[audio] placeholder ${code} (${CODES[code]?.what ?? '?'}): add audio/elevenlabs/${code}*.mp3 or map a file in codes.ts FILE_CODES`);
  }
}

/** Gain that brings the RMS of the non-silent part of `buf` to `targetDb` dBFS (clamped to ±18 dB). */
function normalise(buf: AudioBuffer, targetDb: number): number {
  const ch = buf.getChannelData(0), step = Math.max(1, Math.floor(ch.length / 400000));
  let ss = 0, n = 0;
  for (let i = 0; i < ch.length; i += step) {
    const x = ch[i];
    if (Math.abs(x) > 0.004) { ss += x * x; n++; }
  }
  if (!n) return 1;
  const db = 10 * Math.log10(ss / n);
  return Math.min(8, Math.max(0.125, Math.pow(10, (targetDb - db) / 20)));
}

/** Gain that brings the peak of `buf` (all channels) to `targetDb` dBFS (clamped to ±18 dB). Short impacts. */
function normalisePeak(buf: AudioBuffer, targetDb: number): number {
  let pk = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > pk) pk = a; } }
  if (pk < 1e-5) return 1;
  return Math.min(8, Math.max(0.125, Math.pow(10, targetDb / 20) / pk));
}
