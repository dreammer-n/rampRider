import * as THREE from 'three';
import { useVariantDepth } from '../scene/depthMaterials';
import { whiteMap } from '../scene/whiteMap';
import { ACCENT as ACCENT_CSS } from '../ui/theme';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DISPLAY_FONT, UI_FONT } from '../ui/fonts';
import type { Frame } from './path';
import type { Track } from './TrackBuilder';

/**
 * Start gate (countdown lamps), checkpoint arches and the finish gate, all code-made, in the UI's style (GAME_DESIGN
 * "UI style"): slim graphite frames, navy banners with the stencil display face, one coral accent.
 * Every gate has light strips on the inside of its posts and a glowing line across the deck; on a checkpoint both are
 * the coral accent and turn mint when it is passed (one unlit material per checkpoint). The steel of every gate is one
 * merged mesh; banners one mesh per gate type. Brand on the start banner: RAMPWORKS / SKYLINE (our fake brands).
 */
export interface Gates {
  /** Checkpoint index (track.checkpoints) → its lights passed / not passed. */
  setPassed(cp: number, on: boolean): void;
  /** Countdown lamps: 0 = off, 1..3 = red lamps lit, 4 = all green (GO). */
  setLamps(state: number): void;
}

const H = 5.6, POST = 0.32, BEAM = 0.34, BANNER_H = 1.15;
const INK = '#0b1a2b', ACCENT = ACCENT_CSS;
// unlit HDR colours (the scene is tone mapped at a low exposure): they read as light, not paint
const LIGHT_CP = new THREE.Color(1.9, 0.42, 0.02), LIGHT_PASSED = new THREE.Color(0.45, 2.5, 1.3), LIGHT_WHITE = new THREE.Color(2.2, 2.2, 2.2);

function own<T extends THREE.Material>(m: T): T { m.userData.owned = true; return m; }

function drawBanner(c: HTMLCanvasElement, kind: 'start' | 'cp' | 'finish'): void {
  const g = c.getContext('2d')!, W = c.width, Hc = c.height;
  g.clearRect(0, 0, W, Hc);
  g.fillStyle = INK; g.fillRect(0, 0, W, Hc);
  if (kind === 'finish') {                               // thin checker bands top and bottom
    const s = 16;
    for (let x = 0; x < W / s; x++) for (const [y, o] of [[0, 0], [s, 1], [Hc - 2 * s, 0], [Hc - s, 1]]) {
      g.fillStyle = (x + o) % 2 ? '#0b0f14' : '#f2f2f2'; g.fillRect(x * s, y, s, s);
    }
  } else {
    g.fillStyle = ACCENT; g.fillRect(0, Hc - 12, W, 12);
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(0, 0, W, 3);
  }
  // chevrons toward the centre (» … «), the UI's motion cue
  g.fillStyle = kind === 'finish' ? '#f2f2f2' : ACCENT;
  const chev = (x: number, dir: number) => {
    const y = Hc / 2 - (kind === 'finish' ? 0 : 4), a = 22, b = 14;
    g.beginPath(); g.moveTo(x, y - a); g.lineTo(x + dir * b, y - a); g.lineTo(x + dir * (b + a), y); g.lineTo(x + dir * b, y + a); g.lineTo(x, y + a); g.lineTo(x + dir * a, y); g.closePath(); g.fill();
  };
  const textW = kind === 'cp' ? 330 : kind === 'start' ? 150 : 210;
  for (let k = 0; k < (kind === 'start' ? 2 : 3); k++) { chev(W / 2 - textW - 60 - k * 46, 1); chev(W / 2 + textW + 60 + k * 46, -1); }
  g.globalAlpha = 1;
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `82px "${DISPLAY_FONT}", "${UI_FONT}", system-ui, sans-serif`;
  (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '4px';
  g.fillText(kind === 'start' ? 'START' : kind === 'cp' ? 'CHECKPOINT' : 'FINISH', W / 2, Hc / 2 + (kind === 'finish' ? 2 : -2));
  if (kind === 'start') {
    g.font = `italic 900 30px "${UI_FONT}", system-ui, sans-serif`; g.fillStyle = 'rgba(255,255,255,0.7)';
    g.fillText('RAMPWORKS', 96, Hc / 2 - 4); g.fillText('SKYLINE', W - 96, Hc / 2 - 4);
  }
}

function bannerTexture(kind: 'start' | 'cp' | 'finish'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 128;
  drawBanner(c, kind);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  // the display face may still be loading on the very first level: redraw once it is there
  const fonts = document.fonts;
  if (fonts && !fonts.check(`82px "${DISPLAY_FONT}"`)) fonts.load(`82px "${DISPLAY_FONT}"`).then(() => { drawBanner(c, kind); t.needsUpdate = true; }).catch(() => {});
  return t;
}

/** Box of size (w, h, d) placed on frame f at lateral x, height y (gate space: right, up, fwd). Stands vertical. */
function boxOn(f: Frame, x: number, y: number, w: number, h: number, d: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Matrix4().makeBasis(f.right.clone().negate(), new THREE.Vector3(0, 1, 0), f.fwd.clone().setY(0).normalize());
  const p = f.pos.clone().addScaledVector(f.right, x);
  p.y += y;
  m.setPosition(p);
  g.applyMatrix4(m);
  return g;
}

/** A thin strip lying on the deck across the road at frame f (follows the deck's slope and bank). */
function lineOn(f: Frame, w: number, d: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, 0.03, d);
  const m = new THREE.Matrix4().makeBasis(f.right.clone().negate(), f.up, f.fwd);
  m.setPosition(f.pos.clone().addScaledVector(f.up, 0.03));
  g.applyMatrix4(m);
  return g;
}

export function buildGates(track: Track): Gates {
  const frames = track.frames;
  const group = track.group;
  const steel: THREE.BufferGeometry[] = [];
  const banners: Record<'start' | 'cp' | 'finish', THREE.BufferGeometry[]> = { start: [], cp: [], finish: [] };
  const lightMats: THREE.MeshBasicMaterial[] = [];

  /** Arch at f; returns the light geometry (post strips + deck line) for the caller's material. */
  const arch = (f: Frame, kind: 'start' | 'cp' | 'finish'): THREE.BufferGeometry => {
    const half = f.width / 2 + 0.5;
    for (const s of [-1, 1]) steel.push(boxOn(f, s * half, H / 2, POST, H, POST));
    steel.push(boxOn(f, 0, H + BEAM / 2, half * 2 + POST, BEAM, POST));
    banners[kind].push(boxOn(f, 0, H - BANNER_H / 2 - 0.05, half * 2 - POST - 0.1, BANNER_H, 0.06));
    const lights = [-1, 1].map((s) => boxOn(f, s * (half - POST / 2 - 0.06), (H - BANNER_H) / 2, 0.08, H - BANNER_H - 0.3, 0.14));
    lights.push(lineOn(f, f.width, 0.35));
    return mergeGeometries(lights);
  };
  const lightMesh = (geo: THREE.BufferGeometry, col: THREE.Color, name: string) => {
    const m = own(new THREE.MeshBasicMaterial({ color: col.clone() }));
    const mesh = new THREE.Mesh(geo, m);
    mesh.name = name;
    group.add(mesh);
    return m;
  };

  const cps = track.checkpoints;
  // start gate a few metres ahead of the start spawn point
  const startF = frames[Math.min(frames.length - 1, cps[0].frame + 56)];   // 28 m ahead: small near the horizon, clear of the HUD
  lightMesh(arch(startF, 'start'), LIGHT_WHITE, 'start_lights');
  // countdown lamps on top of the start beam
  const white = whiteMap();   // same shader as the banners
  const lampMat = own(new THREE.MeshStandardMaterial({ map: white, emissiveMap: white, color: 0x1a1f26, emissive: 0x000000, roughness: 0.4 }));
  const lampGeo = mergeGeometries([-1, 0, 1].map((k) => boxOn(startF, k * 1.0, H + BEAM + 0.32, 0.6, 0.6, 0.26)));
  const lamps = new THREE.Mesh(lampGeo, lampMat);
  lamps.name = 'start_lamps';
  group.add(lamps);

  // landing decks of mega jumps (`*_deck`) are checkpoints too, but get only the deck line, no arch: the menus park the
  // bike there and an arch would frame every menu shot
  for (let i = 1; i < cps.length; i++) {
    const f = frames[cps[i].frame];
    lightMats[i] = lightMesh(/_deck$/.test(cps[i].name) ? lineOn(f, f.width, 0.35) : arch(f, 'cp'), LIGHT_CP, 'cp_lights_' + i);
  }
  if (track.finishFrame >= 0) lightMesh(arch(frames[track.finishFrame], 'finish'), LIGHT_WHITE, 'finish_lights');

  const steelMesh = new THREE.Mesh(mergeGeometries(steel), own(new THREE.MeshStandardMaterial({ map: white, emissiveMap: white, color: 0x1c2430, roughness: 0.45, metalness: 0.5 })));
  steelMesh.name = 'gates';
  steelMesh.castShadow = true;
  useVariantDepth(steelMesh);
  group.add(steelMesh);
  for (const k of ['start', 'cp', 'finish'] as const) {
    if (!banners[k].length) continue;
    const map = bannerTexture(k);
    const mat = own(new THREE.MeshStandardMaterial({ map, roughness: 0.7, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.35 }));
    const b = new THREE.Mesh(mergeGeometries(banners[k]), mat);
    b.name = 'banner_' + k;
    group.add(b);
  }

  return {
    setPassed(cp, on) { lightMats[cp]?.color.copy(on ? LIGHT_PASSED : LIGHT_CP); },
    setLamps(state) {
      lampMat.emissive.setHex(state === 0 ? 0x000000 : state >= 4 ? 0x20ff60 : 0xff2a10);
      lampMat.emissiveIntensity = state === 0 ? 0 : 1.5 + state * 0.4;
    },
  };
}
