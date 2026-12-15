import { generateLevel, type LevelConfig } from '../track/generator';
import { flattenFrames } from '../track/elements';

/**
 * Top-down track silhouette for the level select, generated from the level's seed (the same generator the game
 * uses, path only). Returns SVG path data in a 100 × 70 box (aspect kept, centred, start at the left when possible);
 * gaps break the line. Cached per level id; ~10–40 ms per level, computed lazily when a level comes into view.
 */
export interface Silhouette { d: string; start: [number, number]; end: [number, number]; ms: number; }

const cache = new Map<string, Silhouette>();
export const W = 100, H = 70;

export function silhouette(cfg: LevelConfig): Silhouette {
  const hit = cache.get(cfg.id);
  if (hit) return hit;
  const t0 = performance.now();
  const gen = generateLevel(cfg, true);
  const { frames, gap } = flattenFrames(gen.segments);
  // rotate so the overall start → end direction points right (reads as a route), then fit the box
  const a = frames[0].pos, b = frames[frames.length - 1].pos;
  const ang = Math.atan2(b.z - a.z, b.x - a.x);
  const c = Math.cos(-ang), s = Math.sin(-ang);
  const pts: number[] = [];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < frames.length; i++) {
    const p = frames[i].pos, x = (p.x - a.x) * c - (p.z - a.z) * s, y = (p.x - a.x) * s + (p.z - a.z) * c;
    pts.push(x, y);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const pad = 6, k = Math.min((W - 2 * pad) / Math.max(1, x1 - x0), (H - 2 * pad) / Math.max(1, y1 - y0));
  const ox = (W - (x1 - x0) * k) / 2 - x0 * k, oy = (H - (y1 - y0) * k) / 2 - y0 * k;
  const P = (i: number): [number, number] => [pts[i * 2] * k + ox, pts[i * 2 + 1] * k + oy];
  let d = '', pen = false, lastX = 1e9, lastY = 1e9;
  const n = frames.length;
  for (let i = 0; i < n; i++) {
    if (gap[i]) { pen = false; continue; }
    const [x, y] = P(i);
    if (pen && Math.hypot(x - lastX, y - lastY) < 0.7 && i < n - 1) continue; // thin out (~0.7 px steps)
    d += `${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = true; lastX = x; lastY = y;
  }
  const out: Silhouette = { d, start: P(0), end: P(n - 1), ms: performance.now() - t0 };
  cache.set(cfg.id, out);
  return out;
}
