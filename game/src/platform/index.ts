import type { Platform } from './Platform';
import { BridgePlatform, isBridgeAvailable } from './bridge';
import { WebPlatform } from './web';

/**
 * Production build: Bridge (its script is first in <head>). Dev server, or `?web`: the plain web stand-in.
 * If Bridge fails to initialise the game still runs, on the web stand-in (no ads, local saves).
 */
export async function initPlatform(): Promise<Platform> {
  if (isBridgeAvailable()) {
    const b = new BridgePlatform();
    try { await b.init(); return b; } catch (e) { console.error('[platform] Bridge init failed, using the web stand-in', e); }
  }
  const w = new WebPlatform();
  await w.init();
  return w;
}
export type { Platform };
