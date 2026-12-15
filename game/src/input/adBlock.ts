/**
 * While a full-screen ad is open (or loading) no input reaches the game: a capture-phase listener on window swallows
 * pointer, touch, mouse, wheel and key events before any handler sees them (menus, HUD buttons, touch pads, keyboard).
 * Held controls are released when the block starts, so nothing stays pressed when the ad closes.
 */
const TYPES = ['pointerdown', 'pointerup', 'pointermove', 'touchstart', 'touchend', 'touchmove', 'mousedown', 'mouseup',
  'click', 'dblclick', 'contextmenu', 'wheel', 'keydown', 'keypress'] as const;

let blocked = false;
const swallow = (e: Event) => {
  if (!blocked) return;
  if ((e.target as HTMLElement | null)?.id === 'fakeAd') return;   // the dev fake-ad card itself
  e.stopImmediatePropagation();
  if (e.cancelable) e.preventDefault();
};
for (const t of TYPES) addEventListener(t, swallow, { capture: true, passive: false });

export function setInputBlocked(on: boolean, release: () => void): void {
  if (on === blocked) return;
  blocked = on;
  release();
}
export function isInputBlocked(): boolean { return blocked; }
