/** Synthetic prints, box surfaces and seats for the mount tests. */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import type { V3 } from '@/components/gameplay/tabletop/mechMeshGround';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IMountRecipe, ISeat } from '../mounts/contract';

import { enumerateShells, type ILoadedSource } from '../mounts/source';

export type Box = readonly [V3, V3];

/** A closed box surface, twelve triangles, unit normals from its centre. The
 * faces wind inward; readings taken on these boxes must not depend on
 * winding. */
export function box(group: G, material: M, [lo, hi]: Box): IMiniatureSurface {
  const positions: number[] = [],
    normals: number[] = [];
  for (let k = 0; k < 8; k++) {
    const p = [0, 1, 2].map((a) => ((k >> a) & 1 ? hi[a] : lo[a]));
    const d = p.map((v, a) => v - (lo[a] + hi[a]) / 2);
    const n = Math.hypot(...d);
    positions.push(...p);
    normals.push(...d.map((v) => v / n));
  }
  // Two triangles per face, corners indexed by their x, y, z bits.
  const faces = [
    [0, 2, 6, 4],
    [1, 5, 7, 3],
    [0, 4, 5, 1],
    [2, 3, 7, 6],
    [0, 1, 3, 2],
    [4, 6, 7, 5],
  ];
  const indices = faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]);
  return {
    group,
    material,
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    indices: Uint32Array.from(indices),
  };
}

/** A seat fixed to `parent` which faces forward and keeps its print. */
export function syntheticSeat(
  id: string,
  parent: G,
  point: V3,
  support: number,
  allowed: readonly string[],
  fixtures: readonly string[] = [],
): ISeat {
  return {
    id,
    parent,
    location: parent === G.Lower ? 'Left Leg' : 'Left Torso',
    side: 'left',
    facing: 'front',
    source: { point, pitch: 0, roll: 0, scale: 1 },
    rest: { origin: point, forward: [0, 1, 0], up: [0, 0, 1], scale: 1 },
    profile: { id: 'weapon-plug', revision: 1 },
    support,
    fixtures,
    allowed,
    empty: { treatment: 'original' },
  } as unknown as ISeat;
}

const sha = 'a'.repeat(64);

/** Four disconnected triangles, the last two sharing an edge: three shells. */
export function synthetic(): ILoadedSource {
  const positions = Float32Array.from([
    0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 0, 0, 6, 0, 0, 5, 1, 2, 9, 9, 9, 10, 9, 9, 9,
    10, 9, 10, 10, 11,
  ]);
  const indices = Uint32Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 7, 9, 8]);
  return {
    modelId: 'synthetic',
    sha256: sha,
    positions,
    indices,
    shells: enumerateShells(positions, indices),
    recipe: undefined as never,
    model: undefined as never,
    tonnage: 20,
    treatment: {
      forward: '-y',
      waist: 50,
      height: 50,
      paint: [],
      pivot: [0, 0],
    },
  };
}

/** Points the body of a recipe at the synthetic print. */
export function onSynthetic(r: IMountRecipe): IMountRecipe {
  r.body = {
    ...r.body,
    source: { ...r.body.source, sha256: sha, shells: 3, triangles: 4 },
    remove: [{ shell: 2, triangles: 2, last: true }],
    supports: [{ shell: 1, triangles: 1 }],
  };
  return r;
}
