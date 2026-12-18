import * as RAPIER from '@dimforge/rapier3d';
import { __rrLoadWasm } from '@dimforge/rapier3d/rapier_wasm3d.js';

/**
 * Start downloading + compiling the physics engine (.wasm, ~0.85 MiB brotli) at once: boot calls this first thing, in
 * parallel with Bridge init and the model downloads. PhysicsWorld.create() awaits the same promise.
 */
export function preloadPhysics(): Promise<void> { return __rrLoadWasm(); }

export { RAPIER };
export type R = typeof RAPIER;

/** Collision layers (16-bit membership | 16-bit filter, Rapier InteractionGroups). */
// RIDER = torso + head, RIDER_ARM / RIDER_LEG = limbs (selective ragdoll self-collision: arms vs torso, legs vs legs)
// PROP = light knock-over props (and the loose helmet); OBSTACLE = heavy / moving obstacles (crash on a hard hit)
export const Layer = { TRACK: 1, BIKE: 2, RIDER: 4, PROP: 8, RIDER_ARM: 16, RIDER_LEG: 32, OBSTACLE: 64 } as const;
export const RIDER_ALL = Layer.RIDER | Layer.RIDER_ARM | Layer.RIDER_LEG;
export const groups = (member: number, filter: number) => ((member & 0xffff) << 16) | (filter & 0xffff);

export const GRAVITY = 9.81;

export class PhysicsWorld {
  readonly world: RAPIER.World;
  /** For wheel rays and the head check: hit only the track (props are knocked away, obstacles are hit by colliders). */
  readonly trackOnly = groups(0xffff, Layer.TRACK);
  /** Shape queries against heavy / moving obstacles (rider body check). */
  readonly obstacleOnly = groups(0xffff, Layer.OBSTACLE);

  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = 1 / 60;
  }

  static async create(): Promise<PhysicsWorld> {
    await __rrLoadWasm();
    return new PhysicsWorld();
  }

  /** Sub-steps per fixed step (2 while a ragdoll is active: keeps its joints closed in hard impacts). */
  substeps = 1;

  step(): void {
    const n = this.substeps;
    this.world.timestep = 1 / 60 / n;
    for (let i = 0; i < n; i++) this.world.step();
  }

  /** Static triangle-mesh collider (track pieces). */
  addStaticTrimesh(vertices: Float32Array, indices: Uint32Array, friction = 0.9): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.trimesh(vertices, indices)
      .setFriction(friction)
      .setCollisionGroups(groups(Layer.TRACK, 0xffff));
    return this.world.createCollider(desc);
  }
}
