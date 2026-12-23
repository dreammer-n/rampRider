import type * as THREE from 'three';
import type { Environment } from '../scene/environment';
import type { Quality } from '../gameplay/save';

/**
 * Quality tiers (settings): render resolution and sun shadow map size.
 *   low: 1× pixels, 512² shadow · medium: ≤1.5×, 1024² · high: ≤2×, 2048²
 * The 2048² map costs ≈ 4 ms of GPU time a frame on an integrated GPU for 0.2 % of the pixels: only when the player picks
 * High; auto uses at most 1024² (2026-12-23).
 * Auto starts at medium on phones / tablets and high on desktop, then steps down a tier each time the ride runs below
 * ~48 fps for 5 s (never back up in a session, so it can't oscillate).
 */
type Tier = Exclude<Quality, 'auto'>;
const TIERS: Record<Tier, { dpr: number; shadow: number }> = {
  low: { dpr: 1, shadow: 512 },
  medium: { dpr: 1.5, shadow: 1024 },
  high: { dpr: 2, shadow: 2048 },
};
const ORDER: Tier[] = ['low', 'medium', 'high'];

export class QualityManager {
  tier: Tier;
  private setting: Quality = 'auto';
  private acc = 0;
  private frames = 0;

  constructor(private renderer: THREE.WebGLRenderer, private env: Environment, private coarse: boolean, private onResize: () => void) {
    this.tier = coarse ? 'medium' : 'high';
  }

  set(q: Quality): void {
    this.setting = q;
    this.apply(q === 'auto' ? (this.coarse ? 'medium' : 'high') : q);
  }

  /** Per rendered frame while riding (auto only). */
  sample(frameDt: number): void {
    if (this.setting !== 'auto' || this.tier === 'low') return;
    this.acc += frameDt;
    this.frames++;
    if (this.acc < 5) return;
    const fps = this.frames / this.acc;
    this.acc = 0;
    this.frames = 0;
    if (fps < 48) {
      const down = ORDER[ORDER.indexOf(this.tier) - 1];
      console.info(`[quality] auto: ${fps.toFixed(0)} fps → ${down}`);
      this.apply(down);
    }
  }

  private apply(t: Tier): void {
    this.tier = t;
    const c = TIERS[t];
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, c.dpr));
    this.env.setShadowSize(this.setting === 'auto' ? Math.min(1024, c.shadow) : c.shadow);
    this.onTier?.(t);
    this.onResize();
  }

  /** Called after a tier change. */
  onTier?: (t: Tier) => void;
}
