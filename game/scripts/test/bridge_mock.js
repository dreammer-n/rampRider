// A scriptable stand-in for playgama-bridge.js (same public surface the game uses, names from SDK 2.5.3), served in place
// of the real file by scripts/bridge_test.mjs. Tests drive it through window.__mock: emit platform events, choose how the
// next ad plays out, read what the game called.
(() => {
  const q = new URLSearchParams(location.search);
  const bus = () => { const h = {}; return { on: (n, f) => (h[n] ??= []).push(f), off() {}, once() {}, emit: (n, ...a) => (h[n] ?? []).forEach((f) => f(...a)) }; };
  const plat = bus(), ads = bus();
  const calls = [];
  const store = JSON.parse(q.get('mockstore') || '{}');
  const mock = {
    calls, store,
    audio: q.get('mockaudio') !== '0', paused: false,
    // ad script: list of [state, delayMs] steps played after show*; default: a normal completed view
    next: null,
    emitPause(p) { mock.paused = p; plat.emit('pause_state_changed', p); },
    emitAudio(a) { mock.audio = a; plat.emit('audio_state_changed', a); },
  };
  const play = (kind, steps) => {
    let t = 0;
    for (const [state, ms] of steps) { t += ms; setTimeout(() => { calls.push(`${kind}:${state}`); ads.emit(`${kind}_state_changed`, state); }, t); }
  };
  const DEFAULT = { interstitial: [['loading', 50], ['opened', 100], ['closed', 800]], rewarded: [['loading', 50], ['opened', 100], ['rewarded', 800], ['closed', 100]] };
  window.bridge = {
    version: 'mock', isInitialized: false,
    EVENT_NAME: { PAUSE_STATE_CHANGED: 'pause_state_changed', AUDIO_STATE_CHANGED: 'audio_state_changed', INTERSTITIAL_STATE_CHANGED: 'interstitial_state_changed', REWARDED_STATE_CHANGED: 'rewarded_state_changed' },
    PLATFORM_MESSAGE: { GAME_READY: 'game_ready' },
    initialize() { calls.push('initialize'); this.isInitialized = true; return new Promise((r) => setTimeout(r, 30)); },
    setGameLoadingProgress(p) { calls.push(`progress:${p}`); },
    platform: Object.assign(plat, {
      id: q.get('mockid') || 'youtube', language: q.get('mocklang') || 'de',
      get isAudioEnabled() { return mock.audio; }, get isPaused() { return mock.paused; },
      sendMessage(m) { calls.push(`message:${m}`); return Promise.resolve(); },
    }),
    storage: {
      get(keys, parse) { calls.push(`storage.get:${[].concat(keys).join(',')}:${parse}`); return Promise.resolve([].concat(keys).map((k) => store[k] ?? null)); },
      set(k, v) { calls.push(`storage.set:${k}`); store[k] = v; return Promise.resolve(); },
      delete() { return Promise.resolve(); },
      flush() { calls.push('storage.flush'); return Promise.resolve(); },
    },
    advertisement: Object.assign(ads, {
      isInterstitialSupported: q.get('mockinter') !== '0', isRewardedSupported: q.get('mockrewarded') !== '0',
      showInterstitial(p) { calls.push(`showInterstitial:${p}`); play('interstitial', mock.next ?? DEFAULT.interstitial); mock.next = null; },
      showRewarded(p) { calls.push(`showRewarded:${p}`); play('rewarded', mock.next ?? DEFAULT.rewarded); mock.next = null; },
    }),
    analytics: { send(event) { calls.push(`analytics:${event}`); return Promise.resolve(); } },
    leaderboards: { type: q.get('mocklb') || 'native', setScore(id, n) { calls.push(`setScore:${id}:${n}`); return Promise.resolve(); } },
  };
  window.__mock = mock;
})();
