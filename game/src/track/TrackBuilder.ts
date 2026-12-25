import * as THREE from 'three';
import type { PhysicsWorld, RAPIER } from '../physics/world';
import type { TrackMaterials } from './materials';
import { bermAt, sampleSegments, type Frame, type Segment } from './path';
import type { Surface } from '../bike/bikeConfig';
import { useVariantDepth } from '../scene/depthMaterials';
import { drawLook, drawPipe, ROAD, UNDER, type Look } from './look';
import { drawSurface, glassMaterial } from './surfaces';

type P2 = [number, number]; // (lateral x: + = right, height y)

const DECK_T = 1.4;        // slab thickness under the lowest surface point
// No railings (M5, for a sense of danger): the deck's edges curve up instead, a concrete lip like the rim of a bowl.
// Tangent to the deck, it rises LIP_H over LIP_W (35° at the top): drift into it and it banks you back in; hit it
// fast and steep and you ride up and off into the sky. Part of the driving surface and its collider.
export const LIP_W = 1.3;
export const LIP_H = 0.45;
const LIP_N = 5;           // samples across a lip
export const LIP_TOP = 0.15;      // flat top of the lip before the slab edge
export const RIBBON_LIP = { w: 0.55, h: 0.14 };
const TEX = 4;             // concrete texture repeats every 4 m

const COL_TOP: [number, number, number] = [1, 1, 1];
const COL_SIDE: [number, number, number] = [0.62, 0.62, 0.64];
const COL_UNDER: [number, number, number] = [0.42, 0.42, 0.45];

/** Deck thickness of a piece: bridges are thin slabs, so their exposed edges and the drop below read at a glance. */
export const deckThickness = (seg: Segment) => (seg.style === 'bridge' || seg.style === 'ribbon' ? 0.55 : DECK_T);
/** Honeycomb pipe: the yellow strip on its floor (m wide) and the radius of its round walls (they close over the top). */
export const TUBE = { strip: 1.8, radius: 3.9 };
const COL_ASPHALT: [number, number, number] = [0.12, 0.125, 0.14]; // linear: × the concrete texture ≈ dark asphalt
const COL_STRIP: [number, number, number] = [1.6, 0.95, 0.05];

/** Width of a split piece's open middle at u (0 at both ends: the lanes part and meet again gradually). */
export function splitVoid(seg: Segment, u: number): number {
  if (!seg.split) return 0;
  const x = u * seg.len, ramp = Math.min(28, seg.len / 3);
  return seg.split * smooth01(x / ramp) * smooth01((seg.len - x) / ramp);
}
const smooth01 = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * Broken lips (crumble > 0): along the piece the lip is missing in 2.5 m bites (deterministic from the position), so the
 * edge there is a bare drop. Returns the lip scale 0..1 for one side at arc length s.
 */
function lipScale(seg: Segment, s: number, side: number): number {
  if (!seg.crumble) return 1;
  const cell = Math.floor(s / 2.5), t = s / 2.5 - cell;
  const bitten = (c: number) => hash(c * 2 + (side > 0 ? 1 : 0)) < seg.crumble!;
  const a = bitten(cell) ? 0 : 1, b = bitten(cell + 1) ? 0 : 1;
  return a + (b - a) * smooth01((t - 0.8) / 0.2);
}
const hash = (n: number) => { let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16; return (x >>> 0) / 4294967296; };

/** Outline(s) of the driving surface at a frame: one polyline, or two for a split piece (left lane, right lane). */
export function crossParts(seg: Segment, f: Frame): P2[][] {
  if (!seg.split) {
    const cs = crossSection(seg, f.width, lipScale(seg, f.s, -1), lipScale(seg, f.s, 1));
    if (seg.berm) { const k = bermAt(seg, f.u); for (const q of cs) if (q[1] > 0) q[1] *= k; }
    return [cs];
  }
  const W = f.width, v = Math.max(0, splitVoid(seg, f.u)) / 2, n = 4, kb = bermAt(seg, f.u);
  const lip = (c: number): P2[] => {
    const out: P2[] = [];
    for (let i = 1; i <= LIP_N; i++) { const t = i / LIP_N; out.push([W / 2 + LIP_W * t * c, LIP_H * t * t * c * kb]); }
    out.push([W / 2 + (LIP_W + LIP_TOP) * c, LIP_H * c * kb]);
    return out;
  };
  const deck: P2[] = [[W / 2, 0]];
  for (let i = 0; i <= n; i++) deck.push([W / 2 - 0.5 - ((W / 2 - 1.5 - v) * i) / n, 0]);
  // the hole has a raised, rounded edge as well
  const q = 0.5 * Math.min(1, v / 0.6);
  deck.push([v + 0.55, q * 0.22], [v + 0.2, q * 0.8], [v, q]);
  const right = [...lip(lipScale(seg, f.s, 1)).reverse(), ...deck].reverse();   // inner edge → outer lip
  const left = [...lip(lipScale(seg, f.s, -1)).reverse(), ...deck].map(([x, y]) => [-x, y] as P2);
  return [left, right];
}

const isPipe = (seg: Segment) => seg.style === 'tube' || seg.style === 'pipe';

function crossSection(seg: Segment, W: number, cl = 1, cr = 1): P2[] {
  if (seg.section === 'halfpipe') {
    const tubeWall = isPipe(seg);
    // the pipe: narrow flat floor, walls round to the top (180°) and a ceiling closing it (last point back to the start)
    const F = W / 2, R = tubeWall ? TUBE.radius : 6, maxA = THREE.MathUtils.degToRad(tubeWall ? 180 : 72), deck = 2.5, N = tubeWall ? 18 : 12;
    const right: P2[] = [];
    for (let i = 0; i <= N; i++) {
      const a = (maxA * i) / N;
      right.push([F + R * Math.sin(a), R * (1 - Math.cos(a))]);
    }
    const [ex, ey] = right[right.length - 1];
    if (!tubeWall) right.push([ex + 0.35, ey + 0.12], [ex + deck, ey + 0.12]); // coping lip + deck
    const left = right.map(([x, y]) => [-x, y] as P2).reverse();
    return tubeWall ? [...left, ...right, left[0]] : [...left, ...right];
  }
  // banked pieces twist along their length: a wide deck quad between two rows is then a saddle, and its two triangles
  // sag up to 7 cm below the true surface between the rows (a washboard that unloaded the wheels at the bank's entry
  // and exit). Split the deck into ~1 m columns there; flat pieces stay one quad wide.
  const n = seg.bank || seg.roll ? 12 : 1, pts: P2[] = [[-W / 2, 0]];
  for (let i = 0; i <= n; i++) pts.push([-W / 2 + 0.5 + ((W - 1) * i) / n, 0]);
  pts.push([W / 2, 0]);
  // curved lips outside the deck width (W stays the flat riding width: obstacles, gates and the autopilot use it);
  // scaled to nothing where a crumbling edge has lost its lip
  // the sky ribbon has thin, low curbs (0.55 m, 14 cm): they barely catch a tyre – the drop is right there
  const lw = seg.style === 'ribbon' ? RIBBON_LIP.w : LIP_W, lh = seg.style === 'ribbon' ? RIBBON_LIP.h : LIP_H;
  const lip = (c: number): P2[] => {
    const out: P2[] = [];
    for (let i = 1; i <= LIP_N; i++) { const t = i / LIP_N; out.push([W / 2 + lw * t * c, lh * t * t * c]); }
    out.push([W / 2 + (lw + LIP_TOP) * c, lh * c]);
    return out;
  };
  return [...lip(cl).map(([x, y]) => [-x, y] as P2).reverse(), ...pts, ...lip(cr)];
}

/**
 * Smooth vertex normals: the same result as BufferGeometry.computeVertexNormals() (area-weighted face normals summed
 * per vertex, then normalised) on plain arrays – three's generic version costs ≈ 10× more (a method call per value).
 */
function vertexNormals(pos: Float32Array, idx: number[]): Float32Array {
  const nrm = new Float32Array(pos.length);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    // (c − b) × (a − b), as three does
    const cbx = pos[c] - pos[b], cby = pos[c + 1] - pos[b + 1], cbz = pos[c + 2] - pos[b + 2];
    const abx = pos[a] - pos[b], aby = pos[a + 1] - pos[b + 1], abz = pos[a + 2] - pos[b + 2];
    const x = cby * abz - cbz * aby, y = cbz * abx - cbx * abz, z = cbx * aby - cby * abx;
    nrm[a] += x; nrm[a + 1] += y; nrm[a + 2] += z;
    nrm[b] += x; nrm[b + 1] += y; nrm[b + 2] += z;
    nrm[c] += x; nrm[c + 1] += y; nrm[c + 2] += z;
  }
  for (let i = 0; i < nrm.length; i += 3) {
    const l = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) || 1;
    nrm[i] /= l; nrm[i + 1] /= l; nrm[i + 2] /= l;
  }
  return nrm;
}

/** Accumulates triangles for a render mesh and, optionally, a collider. */
class Geo {
  pos: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  cpos: number[] = []; cidx: number[] = [];

  private v(p: THREE.Vector3, u: number, w: number, c: [number, number, number]) {
    this.pos.push(p.x, p.y, p.z); this.uv.push(u, w); this.col.push(c[0], c[1], c[2]);
    return this.pos.length / 3 - 1;
  }

  /** Collider only (the tube's walls: drawn as the see-through hex shell in decor.ts). */
  gridCollider(rows: THREE.Vector3[][]) {
    const cbase = this.cpos.length / 3, nc = rows[0].length;
    for (const row of rows) for (const p of row) this.cpos.push(p.x, p.y, p.z);
    for (let r = 0; r < rows.length - 1; r++)
      for (let c = 0; c < nc - 1; c++) {
        const a = r * nc + c, b = (r + 1) * nc + c, cc = r * nc + c + 1, d = (r + 1) * nc + c + 1;
        this.cidx.push(cbase + a, cbase + cc, cbase + b, cbase + cc, cbase + d, cbase + b);
      }
  }

  /** grid of rows × cols vertices; tris face "up" when cols run left→right and rows run forward. */
  grid(rows: THREE.Vector3[][], uv: (r: number, c: number) => [number, number], color: [number, number, number], collide: boolean, flip = false) {
    const base = this.pos.length / 3, cbase = this.cpos.length / 3;
    const nc = rows[0].length;
    for (let r = 0; r < rows.length; r++)
      for (let c = 0; c < nc; c++) {
        const [u, w] = uv(r, c);
        this.v(rows[r][c], u, w, color);
        if (collide) this.cpos.push(rows[r][c].x, rows[r][c].y, rows[r][c].z);
      }
    for (let r = 0; r < rows.length - 1; r++)
      for (let c = 0; c < nc - 1; c++) {
        const a = r * nc + c, b = (r + 1) * nc + c, cc = r * nc + c + 1, d = (r + 1) * nc + c + 1;
        const tris = flip ? [a, b, cc, cc, b, d] : [a, cc, b, cc, d, b];
        for (const t of tris) this.idx.push(base + t);
        if (collide) for (const t of tris) this.cidx.push(cbase + t);
      }
  }

  /** Single quad/triangle-fan polygon (flat), ordered so the normal faces `facing`. */
  quad(pts: THREE.Vector3[], facing: THREE.Vector3, color: [number, number, number], collide: boolean) {
    const n = new THREE.Vector3().subVectors(pts[1], pts[0]).cross(new THREE.Vector3().subVectors(pts[2], pts[0]));
    const order = n.dot(facing) >= 0 ? pts : [...pts].reverse();
    const base = this.pos.length / 3, cbase = this.cpos.length / 3;
    for (const p of order) {
      this.v(p, p.x / TEX + p.z / TEX, p.y / TEX, color);
      if (collide) this.cpos.push(p.x, p.y, p.z);
    }
    for (let i = 1; i < order.length - 1; i++) {
      this.idx.push(base, base + i, base + i + 1);
      if (collide) this.cidx.push(cbase, cbase + i, cbase + i + 1);
    }
  }

  /** One flat face with its own corners (crisp edges), evenly coloured: the texture is sampled at a single clean spot. */
  face(p: THREE.Vector3[], c: [number, number, number], out: THREE.Vector3): void {
    const n = _e1.subVectors(p[1], p[0]).cross(_e2.subVectors(p[2], p[0])), base = this.pos.length / 3, flip = n.dot(out) < 0;
    for (const q of p) this.v(q, 0.3, 0.3, c);
    for (let i = 1; i < p.length - 1; i++) this.idx.push(base, base + (flip ? i + 1 : i), base + (flip ? i : i + 1));
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(this.pos);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.setAttribute('normal', new THREE.BufferAttribute(vertexNormals(pos, this.idx), 3));
    g.computeBoundingSphere();
    return g;
  }
}

const at = (f: Frame, x: number, y: number) => f.pos.clone().addScaledVector(f.right, x).addScaledVector(f.up, y);

const _d = new THREE.Vector3(), _e1 = new THREE.Vector3(), _e2 = new THREE.Vector3();


export interface Checkpoint { frame: number; name: string; speed: number; }

/** Merged geometry of ~CHUNK metres of track: one deck mesh and one collider. */
const CHUNK = 160;

export class Track {
  readonly frames: Frame[] = [];
  readonly checkpoints: Checkpoint[] = [];
  readonly group = new THREE.Group();
  readonly gapFrames = new Set<number>();
  /** Frame index of the finish line (−1: no finish, e.g. the test track ends at a wall). */
  finishFrame = -1;
  triangles = 0;
  readonly colliders: RAPIER.Collider[] = [];
  private physics: PhysicsWorld | null = null;
  private waiting: [vertices: Float32Array, indices: Uint32Array, friction: number][] = [];
  /** Static collider of a track piece. Kept until attach() while the physics engine is still downloading. */
  addCollider(vertices: Float32Array, indices: Uint32Array, friction: number): void {
    if (this.physics) this.colliders.push(this.physics.addStaticTrimesh(vertices, indices, friction));
    else this.waiting.push([vertices, indices, friction]);
  }
  /** The physics engine is there: create the colliders built so far; later ones are created directly. */
  attach(physics: PhysicsWorld): void {
    this.physics = physics;
    for (const [v, i, f] of this.waiting) this.addCollider(v, i, f);
    this.waiting.length = 0;
  }
  /** Distance (m) up to which the deck meshes and colliders exist; Infinity once the whole track is built. */
  builtTo = Infinity;
  /** Builds more of the deck for about `ms` milliseconds (Infinity: the rest). Returns true when the track is complete. */
  buildMore: (ms: number) => boolean = () => true;
  get building(): boolean { return this.builtTo !== Infinity; }

  /** Index of the frame closest to `p`, searching near `hint` first (cheap per-frame use). */
  nearest(p: THREE.Vector3, hint = -1): number {
    const F = this.frames;
    let best = 0, bd = Infinity;
    const lo = hint < 0 ? 0 : Math.max(0, hint - 60), hi = hint < 0 ? F.length : Math.min(F.length, hint + 60);
    for (let i = lo; i < hi; i++) {
      const d = F[i].pos.distanceToSquared(p);
      if (d < bd) { bd = d; best = i; }
    }
    if (hint >= 0 && bd > 30 * 30) return this.nearest(p, -1);
    return best;
  }

  get length(): number { return this.frames[this.frames.length - 1].s; }
  /** Segments the track was built from (for per-piece data such as the surface). */
  segments: Segment[] = [];

  /** Tyre surface at frame `i` and world position `p`: the segment's surface, wood on a kicker ramp. */
  surfaceAt(i: number, p: THREE.Vector3): Surface {
    const f = this.frames[i], seg = this.segments[f.seg];
    if (!seg) return 'concrete';
    const k = seg.kicker;
    if (k && f.u >= k.at && f.u <= k.at + k.length / seg.len) {
      _d.subVectors(p, f.pos);
      if (Math.abs(_d.dot(f.right) - (k.x ?? 0)) < k.width / 2) return 'wood';
    }
    return seg.surface ?? 'concrete';
  }

  /** Removes the track from the scene and the physics world and frees its GPU buffers (level change). */
  dispose(physics: PhysicsWorld): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | undefined;
      if (mat && (mat.userData as { owned?: boolean }).owned) { (mat as THREE.MeshStandardMaterial).map?.dispose(); mat.dispose(); }
    });
    for (const c of this.colliders) physics.world.removeCollider(c, false);
    this.colliders.length = 0;
  }
}

/**
 * Builds a track. The layout (frames, checkpoints, gaps, finish) is complete on return; the deck meshes and
 * colliders are built up to `firstMetres` (default: all) and the rest by track.buildMore(), a few ms per frame while
 * riding (main.ts), so a level starts without waiting for the whole deck. Needs no physics engine: the colliders are
 * created by track.attach(physics).
 */
export function buildTrack(segs: Segment[], mats: TrackMaterials, firstMetres = Infinity, look: Look | null = null): Track {
  const track = new Track();
  track.segments = segs;
  const all = sampleSegments(segs, new THREE.Vector3(0, 0, 0), 0);
  // layout first: every frame, checkpoint and the finish (cheap; the game, decor and obstacles need all of it)
  for (let si = 0; si < segs.length; si++) {
    const seg = segs[si], frames = all[si];
    // flatten frames (skip the duplicated first frame of every segment after the first)
    for (let i = si === 0 ? 0 : 1; i < frames.length; i++) {
      if (seg.section === 'none' && !seg.deck) track.gapFrames.add(track.frames.length);
      if (i === (si === 0 ? 0 : 1) && seg.checkpoint) track.checkpoints.push({ frame: track.frames.length, name: seg.name, speed: seg.spawnSpeed ?? 0 });
      if (seg.finish && track.finishFrame < 0 && frames[i].s - frames[0].s >= 5) track.finishFrame = track.frames.length;
      track.frames.push(frames[i]);
    }
  }

  // chunk accumulators
  let geo = new Geo(), panes = new Geo(), chunkStart = 0, chunkNo = 0;
  const flush = function* () {
    if (geo.idx.length) {
      const mesh = new THREE.Mesh(geo.geometry(), mats.concrete);
      mesh.name = 'track_' + chunkNo;
      mesh.receiveShadow = true;
      // (the deck casts no shadow: nothing of the track lies under it inside the 28 m shadow box – 214 spots on all levels
      // compared, no pixel changed – and it was a third of the shadow pass)
      useVariantDepth(mesh);
      track.group.add(mesh);
      track.triangles += geo.idx.length / 3;
      yield;
    }
    if (panes.idx.length) {                          // glass road: its panes are see-through, so they are a mesh of their own
      const mesh = new THREE.Mesh(panes.geometry(), glassMaterial());
      mesh.name = 'track_glass_' + chunkNo; mesh.renderOrder = 1;
      track.group.add(mesh);
      track.triangles += panes.idx.length / 3;
      panes = new Geo();
    }
    if (geo.cidx.length) track.addCollider(new Float32Array(geo.cpos), new Uint32Array(geo.cidx), 0.9);
    geo = new Geo(); chunkNo++;
  };

  // deck geometry + colliders, one segment at a time; each `yield` is a point where the work can stop until the next frame
  // (a whole segment, or a chunk's mesh plus its collider, took 20-40 ms in one go)
  let si = 0;
  const buildSeg = function* () {
    const seg = segs[si], frames = all[si];
    if (seg.section === 'none') return;
    if (frames[frames.length - 1].s - chunkStart > CHUNK) { yield* flush(); yield; chunkStart = frames[0].s; }

    // cross-section(s) per frame: the width eases between segments, so the deck and its lips never step sideways
    const partsOf = frames.map((f) => crossParts(seg, f));
    const nParts = partsOf[0].length, thick = look ? 0.8 : deckThickness(seg);
    const prev = segs[si - 1], next = segs[si + 1];
    const sec = (x?: Segment) => x?.section ?? 'road';
    const thickOf = (x?: Segment) => (x && x.section !== 'none' && !look ? deckThickness(x) : thick);
    for (let p = 0; p < nParts; p++) {
      const csAt = (r: number) => partsOf[r][p];
      const cs0 = csAt(0);
      const yMin = Math.min(...cs0.map((q) => q[1])) - thick;

      // driving surface; U = cumulative lateral distance (half-pipe walls are not stretched)
      const latOf = (cs: P2[]) => {
        const lat: number[] = [0];
        for (let j = 1; j < cs.length; j++) lat.push(lat[j - 1] + Math.hypot(cs[j][0] - cs[j - 1][0], cs[j][1] - cs[j - 1][1]));
        const mid = lat[lat.length - 1] / 2;
        return lat.map((l) => (l - mid) / TEX);
      };
      const lats = frames.map((_, r) => latOf(csAt(r)));
      const tubeSeg = seg.style === 'tube';
      if (tubeSeg) {
        // the pipe: collider for the whole round section (rows every 1 m: ~40 columns × 700 m), drawn here is only the
        // yellow strip down the middle (the walls are the see-through hex shell, tube.ts)
        const cr = frames.map((_, r) => r).filter((r) => r % 2 === 0 || r === frames.length - 1);
        geo.gridCollider(cr.map((r) => csAt(r).map(([x, y]) => at(frames[r], x, y))));
        const hs = TUBE.strip / 2;
        geo.grid(frames.map((f) => [at(f, -hs, 0.012), at(f, hs, 0.012)]), (r, c) => [c * TUBE.strip / TEX, frames[r].s / TEX], COL_STRIP, false);
        continue;   // next part
      }
      if (look && isPipe(seg)) {
        const cr = frames.map((_, r) => r).filter((r) => r % 2 === 0 || r === frames.length - 1);
        geo.gridCollider(cr.map((r) => csAt(r).map(([x, y]) => at(frames[r], x, y))));
        geo.grid(frames.map((f) => [at(f, -f.width / 2, 0.005), at(f, f.width / 2, 0.005)]), (r, c) => [(c * frames[r].width) / TEX, frames[r].s / TEX], ROAD, false);
        yield;
        drawPipe(geo, frames, look, TUBE.radius, { start: !prev || !isPipe(prev), end: !next || !isPipe(next) });
        yield;
        continue;
      }
      if (look) {
        // the raised edges are part of the collider only: the coloured blocks are drawn over them
        geo.gridCollider(frames.map((f, r) => csAt(r).map(([x, y]) => at(f, x, y))));
        const flat = csAt(0).map((q, j) => (Math.abs(q[0]) <= frames[0].width / 2 + 1e-4 && Math.abs(q[1]) < 1e-6 ? j : -1)).filter((j) => j >= 0);
        if (!drawSurface(geo, panes, seg.surface, frames, look)) geo.grid(frames.map((f, r) => flat.map((j) => at(f, csAt(r)[j][0], 0))), (r, c) => [lats[r][flat[c]], frames[r].s / TEX], ROAD, false);
        yield;
        if (p === 0) drawLook(geo, seg, frames, look, {
          gapBefore: prev?.section === 'none' && !prev.deck, gapAfter: next?.section === 'none' && !next.deck, void: seg.split ? (f) => splitVoid(seg, f.u) : undefined,
        });
      } else geo.grid(frames.map((f, r) => csAt(r).map(([x, y]) => at(f, x, y))), (r, c) => [lats[r][c], frames[r].s / TEX], seg.style === 'ribbon' ? COL_ASPHALT : COL_TOP, true);
      yield;

      // every 4th frame (2 m) is enough for the skirts; the driving surface keeps full resolution
      const coarse = frames.map((_, i) => i).filter((i) => i % (seg.loop ? 1 : 4) === 0 || i === frames.length - 1);
      const edge = (r: number, side: number): P2 => { const cs = csAt(r); return side < 0 ? cs[0] : cs[cs.length - 1]; };

      // skirts: each edge of the outline below the surface is its own strip (sharp corners)
      const skirt: [(r: number) => [P2, P2], [number, number, number]][] = [
        [(r) => [edge(r, 1), [edge(r, 1)[0], yMin]], COL_SIDE],
        [(r) => [[edge(r, 1)[0], yMin], [edge(r, -1)[0], yMin]], COL_UNDER],
        [(r) => [[edge(r, -1)[0], yMin], edge(r, -1)], COL_SIDE],
      ];
      for (const [ab, col0] of skirt) {
        if (col0 === COL_UNDER && look && (seg.surface === 'glass' || seg.loop)) continue;   // glass shows the clouds; a loop's panels cover it (look.ts)
        const col = look ? UNDER : col0;
        geo.grid(coarse.map((r) => { const [a, b] = ab(r); return [at(frames[r], a[0], a[1]), at(frames[r], b[0], b[1])]; }),
          (r, c) => (look ? [0.3, 0.3] : [frames[coarse[r]].s / TEX, (ab(coarse[r])[c][1]) / TEX]), col, false);
        yield;
      }

      // end caps where the surface stops (gaps, section changes, track ends) or the slab thickness changes
      const capStart = !prev || sec(prev) !== sec(seg);
      const capEnd = !next || sec(next) !== sec(seg);
      const cap = (r: number, facing: THREE.Vector3, collide: boolean) => {
        const cs = csAt(r), f = frames[r];
        for (let j = 0; j < cs.length - 1; j++) {
          const a = cs[j], b = cs[j + 1];
          if (Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4) continue;
          geo.quad([at(f, a[0], a[1]), at(f, b[0], b[1]), at(f, b[0], yMin), at(f, a[0], yMin)], facing, COL_SIDE, collide);
        }
      };
      const last = frames.length - 1;
      if (capStart) cap(0, frames[0].fwd.clone().negate(), true);
      else if (thickOf(prev) < thick) cap(0, frames[0].fwd.clone().negate(), false);
      if (capEnd) cap(last, frames[last].fwd, true);
      else if (thickOf(next) < thick) cap(last, frames[last].fwd, false);
    }

    // kicker ramp sitting on the road
    if (seg.kicker) {
      const k = seg.kicker;
      const f0 = frames[Math.round(k.at * (frames.length - 1))];
      const n = 14;
      const rows: THREE.Vector3[][] = [];
      const hAt = (t: number) => k.height * t * t;
      const pAt = (t: number, x: number, y: number) =>
        f0.pos.clone().addScaledVector(f0.fwd, t * k.length).addScaledVector(f0.right, x + (k.x ?? 0)).addScaledVector(f0.up, y);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        rows.push([pAt(t, -k.width / 2, hAt(t) + 0.01), pAt(t, k.width / 2, hAt(t) + 0.01)]);
      }
      geo.grid(rows, (r, c) => [c * k.width / TEX, r / n * k.length / TEX], [1.25, 1.0, 0.55], true);
      for (const side of [-1, 1]) {
        for (let i = 0; i < n; i++) {
          const t0 = i / n, t1 = (i + 1) / n, x = side * k.width / 2;
          geo.quad([pAt(t0, x, 0), pAt(t1, x, 0), pAt(t1, x, hAt(t1)), pAt(t0, x, hAt(t0))], f0.right.clone().multiplyScalar(side), COL_SIDE, true);
        }
      }
      geo.quad([pAt(1, -k.width / 2, 0), pAt(1, k.width / 2, 0), pAt(1, k.width / 2, k.height), pAt(1, -k.width / 2, k.height)], f0.fwd, COL_SIDE, true);
    }

    // end wall on the very last segment
    if (!next) {
      const f = frames[frames.length - 1];
      const W = (seg.width ?? 10) / 2 + 0.3;
      const back = f.pos.clone().addScaledVector(f.fwd, -0.6);
      const wp = (x: number, y: number, d: number) => back.clone().addScaledVector(f.fwd, d).addScaledVector(f.right, x).addScaledVector(f.up, y);
      geo.quad([wp(-W, 0, 0), wp(W, 0, 0), wp(W, 2.4, 0), wp(-W, 2.4, 0)], f.fwd.clone().negate(), [1, 0.85, 0.2], true);
      geo.quad([wp(-W, 2.4, 0), wp(W, 2.4, 0), wp(W, 2.4, 0.6), wp(-W, 2.4, 0.6)], f.up, COL_SIDE, true);
    }
  };
  const work = (function* () {
    while (si < segs.length) { yield* buildSeg(); si++; yield; }
    yield* flush();
  })();
  track.buildMore = (ms) => {
    const t0 = performance.now();
    do {
      if (work.next().done) { track.builtTo = Infinity; return true; }
    } while (performance.now() - t0 < ms);
    // built so far: up to the start of the open chunk (its geometry is flushed later)
    track.builtTo = chunkStart;
    return false;
  };
  // the first stretch now (whole segments, then up to the end of the chunk being filled so it is flushed too)
  const now = (g: Generator) => { while (!g.next().done); };
  while (si < segs.length && all[si][0].s < firstMetres) { now(buildSeg()); si++; }
  if (si < segs.length) { now(flush()); chunkStart = all[si][0].s; track.builtTo = chunkStart; }
  else track.buildMore(Infinity);

  return track;
}
