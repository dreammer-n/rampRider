// Saira Condensed (labels, small text) + Saira Stencil One (display: logo, titles, big numbers, primary buttons; the
// "sprayed stencil" look of the UI style), both SIL OFL 1.1 via @fontsource, bundled locally. Subset to the
// characters the UI shows (printable ASCII + · – × …, scripts/subset_fonts.mjs): 43 KB for the four faces.
// Loaded with the FontFace API so the UI can wait for it (no flash of the fallback face). Italic is a CSS skew
// (the family has no italic cut).
import w500 from '@assets/fonts/saira-condensed-500.woff2?url';
import w700 from '@assets/fonts/saira-condensed-700.woff2?url';
import w900 from '@assets/fonts/saira-condensed-900.woff2?url';
import stencil from '@assets/fonts/saira-stencil-one-400.woff2?url';

export const UI_FONT = 'Saira Condensed';
export const DISPLAY_FONT = 'Saira Stencil One';

let ready: Promise<void> | null = null;

/** Loads the UI font once; resolves even if a face fails (the fallback stack still renders). */
export function loadFonts(): Promise<void> {
  if (ready) return ready;
  const faces: [string, string, string][] = [[UI_FONT, '500', w500], [UI_FONT, '700', w700], [UI_FONT, '900', w900], [DISPLAY_FONT, '400', stencil]];
  ready = Promise.all(faces.map(async ([family, weight, url]) => {
    try {
      // the display face has one cut: register it for every weight so 'font: 900 …' rules still pick it
      const f = new FontFace(family, `url(${url}) format("woff2")`, { weight: family === DISPLAY_FONT ? '100 1000' : weight, display: 'block' });
      await f.load();
      document.fonts.add(f);
    } catch (e) { console.warn('[ramp-rider] font', weight, e); }
  })).then(() => undefined);
  return ready;
}
