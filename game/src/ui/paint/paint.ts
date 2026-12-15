// Paint-kit helpers: per-instance tilt (painted things are never machine-perfect), count-up numbers, entry animations.
import './paint.css';

export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Seeded per element (stable across re-renders): small random tilt ±maxDeg and one of the stroke variants. */
export function jitter(root: ParentNode, maxDeg = 1.6): void {
  root.querySelectorAll<HTMLElement>('.pa-primary, .pa-stencil, .pa-gaffer, .pa-tape, .pa-icon .disc, [data-jitter]').forEach((el, i) => {
    const key = (el.textContent ?? '') + i;
    let h = 2166136261;
    for (let k = 0; k < key.length; k++) h = Math.imul(h ^ key.charCodeAt(k), 16777619);
    const u = ((h >>> 0) % 1000) / 1000;
    const base = el.classList.contains('pa-tape') ? -2.5 : 0;
    if (!el.style.getPropertyValue('--rot')) el.style.setProperty('--rot', `${(base + (u * 2 - 1) * maxDeg).toFixed(2)}deg`);
    if (el.classList.contains('pa-primary') && !el.dataset.v) el.dataset.v = String(1 + ((h >>> 3) % 3));
  });
}

/** Restarts the entry animations of a screen (adds .anim on the next frame). */
export function animateIn(el: HTMLElement): void {
  el.classList.remove('anim');
  void el.offsetWidth;
  el.classList.add('anim');
}

/**
 * Counts a number up from 0 to `to` over `ms` (ease-out), writing `fmt(value)` into `el`. Returns a cancel function.
 * With reduced motion the final value is written at once.
 */
export function countUp(el: HTMLElement, to: number, ms: number, fmt: (v: number) => string, delay = 0): () => void {
  if (reducedMotion() || ms <= 0) { el.textContent = fmt(to); return () => {}; }
  let raf = 0, t0 = 0;
  el.textContent = fmt(0);
  const tick = (now: number) => {
    if (!t0) t0 = now + delay;
    const u = Math.min(1, Math.max(0, (now - t0) / ms));
    el.textContent = fmt(to * (1 - (1 - u) ** 3));
    if (u < 1) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}

export const fmtInt = (v: number): string => Math.round(v).toLocaleString('en-US');
