/** The only surface game code uses to talk to the host platform (TECH_PLAN.md "Platform layer"). */
export type Cb = () => void;

export interface Platform {
  /** 'web' (local dev) or the Bridge platform id ('youtube', 'playgama', 'standalone', 'qa_tool', ...). */
  readonly name: string;
  init(): Promise<void>;
  /** 0..1 */
  loadingProgress(p: number): void;
  /** Loading finished and the first playable frame is on screen. Call exactly once. */
  gameReady(): void;
  /** Host pause (tab hidden, app backgrounded, platform overlay). Game pauses its loop and audio, saves. */
  onPause(cb: Cb): void;
  onResume(cb: Cb): void;
  /** Host audio on/off (platform mute). Read at start and follow the change event. */
  isAudioEnabled(): boolean;
  onAudioEnabledChange(cb: (enabled: boolean) => void): void;
  /** Values are strings (we store JSON text); missing keys are null. */
  storageGet(keys: string[]): Promise<Record<string, string | null>>;
  storageSet(key: string, value: string): Promise<void>;
  /** Push batched storage writes now (host pause, level end). */
  storageFlush(): void;
  interstitialSupported(): boolean;
  /** Resolves when the ad is closed, failed or was skipped by the host's frequency limits. Never rejects. */
  showInterstitial(placement: string): Promise<void>;
  /** True when the host can show rewarded ads. Every rewarded button is hidden otherwise. */
  rewardedSupported(): boolean;
  /** Resolves true only when the host reports the rewarded view as completed. Never rejects. */
  showRewarded(placement: string): Promise<boolean>;
  /** true while any full-screen ad is loading or open: pause, mute, block input. */
  onAdStateChange(cb: (open: boolean) => void): void;
  /** One of our own events for the host's analytics: stable snake_case name, flat data, no personal data. */
  track(event: string, data: Record<string, string | number | boolean>): void;
  leaderboardSupported(): boolean;
  sendScore(n: number): void;
  /** ISO 639-1 language of the host (or the browser on plain web). */
  language(): string;
}
