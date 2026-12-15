/**
 * The one UI accent colour, for code that can't read CSS (3D gates, rings, lamps, swatches).
 * "Skyline coral": a warm sunset red that sits against the blue sky and white cloud sea (replaced hazard orange
 * in M8). Keep in step with --accent / --accent-hi / --accent-lo / --accent-rgb in ui/style.css.
 */
export const ACCENT = '#ff4b5c';
export const ACCENT_HEX = 0xff4b5c;
export const ACCENT_HI = 0xff8a95;
/** Over-bright linear RGB for the unlit ring hoops (bloom-free "glow"). */
export const ACCENT_GLOW: readonly [number, number, number] = [1.9, 0.36, 0.5];
