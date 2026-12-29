/**
 * Orbit pick surfaces. Keep one event target, indexed by the current token list.
 * Pick fitted bodies at their rendered triangles, with a shallow target at the
 * feet for near misses. Marker cylinders catch misses only after every
 * visible surface has been tested.
 */
import * as THREE from 'three';

import type { IToken3D } from './battleView3d.model';
import type { ISculptLocalMesh } from './BattleView3D.sculptGeometry';
import type { SculptedTokens } from './BattleView3D.sculpts';

import { SCULPT_BUCKETS, sculptLocalMesh } from './BattleView3D.sculptGeometry';

export const SCULPT_BASE_HEIGHT = 0.1;

const material = new THREE.MeshBasicMaterial();
const surfaces = new WeakMap<ISculptLocalMesh, readonly THREE.Mesh[]>();

/** CPU only. Share the immutable, posed, indexed arrays with the renderer. */
function pickSurfaces(mesh: ISculptLocalMesh): readonly THREE.Mesh[] {
  const cached = surfaces.get(mesh);
  if (cached) return cached;
  const meshes: THREE.Mesh[] = [];
  for (const bucket of SCULPT_BUCKETS) {
    const { positions, indices } = mesh.buckets[bucket];
    if (!indices.length) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    meshes.push(new THREE.Mesh(geometry, material));
  }
  surfaces.set(mesh, meshes);
  return meshes;
}

interface IPickPlacement {
  readonly index: number;
  readonly translation: THREE.Matrix4;
  readonly meshes: readonly THREE.Mesh[];
}

interface IMarkerBucket {
  readonly matrices: readonly THREE.Matrix4[];
  readonly owners: readonly string[];
}

/** The renderer already applied facing, posture, twist and scale. */
export function sculptPicker(
  tokens: readonly IToken3D[],
  sculpted: SculptedTokens,
  markers: readonly IMarkerBucket[],
  box: THREE.BoxGeometry,
): THREE.InstancedMesh['raycast'] {
  if (sculpted.size === 0) return THREE.InstancedMesh.prototype.raycast;
  const placements: IPickPlacement[] = [];
  const indices = new Map<string, number>();
  tokens.forEach(({ unitId, world, baseY }, index) => {
    const miniature = sculpted.get(unitId)?.miniature;
    if (!miniature) {
      indices.set(unitId, index);
      return;
    }
    const mesh = sculptLocalMesh(miniature.parts, miniature.pose);
    placements.push({
      index,
      translation: new THREE.Matrix4().makeTranslation(world.x, baseY, world.z),
      meshes: pickSurfaces(mesh),
    });
  });
  // Reuse the exact per-part matrices from the marker batches. Their order
  // differs from the token list and includes several boxes per unit.
  if (indices.size) {
    const meshes = [new THREE.Mesh(box, material)];
    for (const { owners, matrices } of markers) {
      matrices.forEach((translation, i) => {
        const index = indices.get(owners[i]);
        if (index !== undefined)
          placements.push({ index, translation, meshes });
      });
    }
  }

  return function raycast(
    this: THREE.InstancedMesh,
    ray: THREE.Raycaster,
    hits: THREE.Intersection[],
  ): void {
    // Hit-testing meshes are not added to the scene or uploaded to the GPU.
    // Keep world depth so the ground can still occlude an intervening unit.
    const contacts: THREE.Intersection[] = [];
    let nearest: THREE.Intersection | undefined;
    for (const { index, translation, meshes } of placements) {
      for (const mesh of meshes) {
        contacts.length = 0;
        mesh.matrixWorld.multiplyMatrices(this.matrixWorld, translation);
        mesh.raycast(ray, contacts);
        for (const hit of contacts) {
          if (nearest && hit.distance >= nearest.distance) continue;
          hit.object = this;
          hit.instanceId = index;
          nearest = hit;
        }
      }
    }
    // Only empty space needs a forgiving target. A box in the foreground
    // still wins over a visible miniature behind it at its true depth.
    if (!nearest) {
      contacts.length = 0;
      THREE.InstancedMesh.prototype.raycast.call(this, ray, contacts);
      for (const hit of contacts) {
        if (!nearest || hit.distance < nearest.distance) nearest = hit;
      }
    }
    if (nearest) hits.push(nearest);
  };
}
