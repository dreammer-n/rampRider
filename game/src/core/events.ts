/** Tiny typed event bus. Listeners are stored per event; emit does not allocate. */
export type GameEvents = {
  respawn: { reason: 'manual' | 'fell' | 'crash' | 'revive' };
  checkpoint: { index: number };
  pause: { paused: boolean };
  /** a full-screen ad opened (or is loading) / closed: game paused, audio suspended, input blocked meanwhile */
  ad: { open: boolean };
  cameraMode: { mode: string };
  land: { impact: number };
  /** crashed bike sliding on the ground (sound hook; emitted on start, every 0.1 s while sliding, and on stop) */
  scrape: { active: boolean; speed: number };
  /** race flow (sound hooks): countdown n = 3, 2, 1; go; finish with time (s) and medal */
  countdown: { n: number };
  go: Record<string, never>;
  finish: { time: number; medal: 'gold' | 'silver' | 'bronze' | null };
  level: { id: string };
  /** M4 (sound / UI hooks): boost, stunt ring, near miss, landing grade, banked or lost combo */
  boost: Record<string, never>;
  /** thrown up by a trampoline (short levels) */
  bounce: Record<string, never>;
  ring: Record<string, never>;
  /** a track cash bill picked up (M8) */
  cash: Record<string, never>;
  nearMiss: { clearance: number };
  landing: { grade: 'perfect' | 'good' | 'crash'; angle: number; impact: number; air: number; tricks: number };
  /**
   * The rider celebrates on the bike after a jump / stunt landing (pre-M6). Audio hook: a short voice line with the clip
   * (docs/AUDIO.md "Rider voice": big = whoa / yeah, perfect = yes!). `clip` is the played clip name.
   */
  celebrate: { clip: string; reason: 'stunt' | 'perfect' | 'bigair' | 'finish'; points: number; voice?: string[] };
  combo: { text: string; points: number; coins: number; banked: boolean };
  obstacleHit: { kind: string; speed: number };
  /** the rider came off (sound hook): reason as CrashDirector's, speed = bike speed (m/s) */
  crash: { reason: string; speed: number };
};

type Handler<T> = (payload: T) => void;

export class EventBus<E extends Record<string, unknown>> {
  private handlers: { [K in keyof E]?: Handler<E[K]>[] } = {};

  on<K extends keyof E>(name: K, fn: Handler<E[K]>): () => void {
    (this.handlers[name] ??= []).push(fn);
    return () => this.off(name, fn);
  }

  off<K extends keyof E>(name: K, fn: Handler<E[K]>): void {
    const list = this.handlers[name];
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }

  emit<K extends keyof E>(name: K, payload: E[K]): void {
    const list = this.handlers[name];
    if (!list) return;
    for (let i = 0; i < list.length; i++) list[i](payload);
  }
}

export const events = new EventBus<GameEvents>();
