// Simple solid icons, slanted ~10° (UI style: "simple solid slanted SVG icons"). 24×24, fill = currentColor.
const SKEW = 'transform="translate(2.1 0) skewX(-10)"';

const P: Record<string, string> = {
  pause: '<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  back: '<path d="M14.5 4L6 12l8.5 8 2.6-2.7L11.3 12l5.8-5.3z"/>',
  respawn: '<path d="M12 4a8 8 0 1 1-7.4 5H2l4-5 4 5H7.4A5.5 5.5 0 1 0 12 6.5z"/>',
  camera: '<path d="M8.5 5L7 7.5H3.5A1.5 1.5 0 0 0 2 9v9.5A1.5 1.5 0 0 0 3.5 20h17a1.5 1.5 0 0 0 1.5-1.5V9a1.5 1.5 0 0 0-1.5-1.5H17L15.5 5zM12 9.3a4.2 4.2 0 1 1 0 8.4 4.2 4.2 0 0 1 0-8.4zm0 2.2a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"/>',
  settings: '<path d="M10.3 2h3.4l.5 2.6 1.9.8 2.2-1.5 2.4 2.4-1.5 2.2.8 1.9 2.6.5v3.4l-2.6.5-.8 1.9 1.5 2.2-2.4 2.4-2.2-1.5-1.9.8-.5 2.6h-3.4l-.5-2.6-1.9-.8-2.2 1.5-2.4-2.4 1.5-2.2-.8-1.9L1.4 13.7v-3.4l2.6-.5.8-1.9-1.5-2.2 2.4-2.4 2.2 1.5 1.9-.8zM12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z"/>',
  garage: '<path d="M12 2.5L1.5 8v13h3.5v-10h14v10h3.5V8zM6.5 12.5h11v2h-11zm0 3.5h11v2h-11zm0 3.5h11V21h-11z"/>',
  levels: '<path d="M3 4h7v7H3zm11 0h7v7h-7zM3 13h7v7H3zm11 0h7v7h-7z"/>',
  lock: '<path d="M12 2a5 5 0 0 0-5 5v3H5v12h14V10h-2V7a5 5 0 0 0-5-5zm-2.5 8V7a2.5 2.5 0 1 1 5 0v3zM11 14h2v4h-2z"/>',
  exit: '<path d="M4 3h9v4h-2.5V5.5h-4v13h4V17H13v4H4zm11 4l5 5-5 5v-3.5H9v-3h6z"/>',
  restart: '<path d="M12 4a8 8 0 1 1-7.4 5H2l4-5 4 5H7.4A5.5 5.5 0 1 0 12 6.5zM10 9.5l5 2.5-5 2.5z"/>',
  // M8: shop, title left stack, power-ups
  shop: '<path d="M7 7V6a5 5 0 0 1 10 0v1h3.5l-1.2 14H4.7L3.5 7zm2.5 0h5V6a2.5 2.5 0 0 0-5 0zM8 10v2.5h2.5V10zm5.5 0v2.5H16V10z"/>',
  gift: '<path d="M3 8h18v4H3zm1.5 5h6.8v8H4.5zm8.2 0h6.8v8h-6.8zM11.3 8V21h1.4V8zM12 7.5C10 4 6.5 3 6.5 5.5S10 7.5 12 7.5c2 0 5.5 0 5.5-2S14 4 12 7.5z"/>',
  star: '<path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7.1L12 17.3 5.8 21l1.6-7.1L2 9.2l7.1-.6z"/>',
  magnet: '<path d="M4 3h5v8a3 3 0 0 0 6 0V3h5v8a8 8 0 0 1-16 0zm0 0v3.5h5V3zm11 0v3.5h5V3z"/>',
  double: '<path d="M2.5 6h3.2l2 3.6 2-3.6h3.2l-3.5 6 3.5 6h-3.2l-2-3.6-2 3.6H2.5L6 12zm12.3 3.2c.4-2.2 2-3.4 4-3.4 2.3 0 3.8 1.4 3.8 3.4 0 1.7-1 2.8-2.5 4L18 15.2h4.6V18h-8.8v-2.4l3.9-3.4c1-.9 1.5-1.5 1.5-2.3 0-.8-.5-1.3-1.3-1.3s-1.3.6-1.4 1.5z"/>',
  revive: '<path d="M12 21L3.6 12.6A5.3 5.3 0 0 1 12 6a5.3 5.3 0 0 1 8.4 6.6zM11 9v3H8v2.4h3v3h2.4v-3h3V12h-3V9z"/>',
  shield: '<path d="M12 2l8.5 3.2v6.3c0 5-3.6 9-8.5 10.5C7.1 20.5 3.5 16.5 3.5 11.5V5.2zm0 3v14c3.3-1.3 5.6-4.2 5.6-7.6V7.2z"/>',
  nitro: '<path d="M13.5 2L5 13.5h5.5L9 22l9.5-12.5H13z"/>',
};

/** Inline SVG markup for an icon (white by default via currentColor). */
export function icon(name: keyof typeof P | string, cls = 'ico'): string {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><g ${SKEW}>${P[name] ?? ''}</g></svg>`;
}

/**
 * The currency: a banded stack of cash (original design – plain green bills with an oval mark, a cream paper band with
 * green edges; no real banknote, portrait or brand). Seen from a three-quarter angle like the other props; not skewed.
 */
export function cashIcon(cls = 'pa-cash'): string {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">` +
    // sides (paper edges) then the top bill
    `<path d="M1.8 10.2L8.4 14v5.2L1.8 15.4z" fill="#7fa66b"/><path d="M8.4 14l13.8-4.3v5.2L8.4 19.2z" fill="#a3c78c"/>` +
    `<path d="M2.4 12.1l6 3.4 13.2-4.1M2.4 13.8l6 3.4 13.2-4.1" fill="none" stroke="#e6f1d8" stroke-width=".55" stroke-opacity=".85"/>` +
    `<path d="M1.8 10.2L15.6 6l6.6 3.7L8.4 14z" fill="#d3e8b6"/>` +
    `<path d="M3.5 10.2L15.4 6.6l4.9 2.8L8.5 13z" fill="none" stroke="#6f9a5c" stroke-width=".45"/>` +
    `<ellipse cx="6.6" cy="10.6" rx="1.5" ry=".85" transform="rotate(-14 6.6 10.6)" fill="#8db577"/>` +
    `<ellipse cx="17.3" cy="8.7" rx="1.3" ry=".75" transform="rotate(-14 17.3 8.7)" fill="#8db577"/>` +
    // the paper band: over the top and down the front-right side
    `<path d="M7.6 8.1l2.2-.7 6.6 3.7v5.2l-2.2.7v-5.2z" fill="#f6f2e4"/><path d="M14.2 11.8l2.2-.7v5.2l-2.2.7z" fill="#ddd6c0"/>` +
    `<path d="M7.6 8.1l6.6 3.7v5.2M9.8 7.4l6.6 3.7v5.2" fill="none" stroke="#4f8f45" stroke-width=".6"/></svg>`;
}
