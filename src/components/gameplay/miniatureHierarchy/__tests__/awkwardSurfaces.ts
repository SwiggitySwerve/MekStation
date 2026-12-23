/**
 * Surfaces that are hard to cut and weld: closed blocks whose faces share no
 * vertex, tiny and flat blocks, triangles given twice, and both zeros.
 */
import { createHash } from 'node:crypto';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

/** Repeatable numbers from 0 to 1. */
export function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

export type Block = readonly [
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
];

/** Two outward triangles for each side, with corners as bits of x, y, z. */
const SIDES = [
  [0, 2, 3, 1],
  [4, 5, 7, 6],
  [0, 1, 5, 4],
  [3, 2, 6, 7],
  [2, 0, 4, 6],
  [1, 3, 7, 5],
];

export function surface(
  group: G,
  material: M,
  blocks: readonly Block[],
  repeated = false,
): IMiniatureSurface {
  const positions: number[] = [],
    normals: number[] = [],
    indices: number[] = [];
  for (const [x, y, z, dx, dy, dz] of blocks)
    SIDES.forEach((side, s) => {
      const base = positions.length / 3;
      for (const corner of side) {
        positions.push(
          x + (corner & 1 ? dx : 0),
          y + (corner & 2 ? dy : 0),
          z + (corner & 4 ? dz : 0),
        );
        normals.push(
          ...[0, 1, 2].map((axis) =>
            axis === 2 - (s >> 1) ? (s & 1 ? 1 : -1) : s & 1 ? 0 : -0,
          ),
        );
      }
      const faces = [base, base + 1, base + 2, base, base + 2, base + 3];
      indices.push(...faces);
      if (repeated) indices.push(...faces);
    });
  return {
    group,
    material,
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
  };
}

export function awkwardSurfaces(): readonly IMiniatureSurface[] {
  const next = numbers(23);
  const scattered = Array.from({ length: 60 }, (): Block => {
    const size = 0.2 + next();
    return [
      next() * 8 - 4,
      next() * 8 - 4,
      next() * 8 - 4,
      size,
      size * (0.5 + next()),
      size * (0.5 + next()),
    ];
  });
  return [
    surface(G.Upper, M.Armor, scattered.slice(0, 30)),
    // One long block through every cut, and one that starts at -0.
    surface(G.Upper, M.Frame, [
      [-5, -0.5, -0.5, 10, 1, 1],
      [-0, -0, -0, 1, 1, 1],
      [0, 0, 0, -1, 1, -1],
    ]),
    surface(
      G.Upper,
      M.Trim,
      Array.from(
        { length: 40 },
        (): Block => [
          next() * 1e-3,
          next() * 1e-3,
          next() * 1e-3,
          1e-6,
          2e-6,
          1e-6,
        ],
      ),
    ),
    // Flat blocks, some in the plane of a cut.
    surface(
      G.Upper,
      M.Eye,
      Array.from(
        { length: 20 },
        (_, i): Block => [
          next() * 6 - 3,
          i % 2 ? 1 : next(),
          i % 3 ? 0.5 : next(),
          i % 2 ? 1 : 0,
          0,
          1,
        ],
      ),
    ),
    surface(G.Upper, M.Glint, scattered.slice(20, 30), true),
    surface(G.Lower, M.Armor, scattered.slice(30)),
  ];
}

/** One mark for every bit and the order of a result. */
export function bits(value: unknown): string {
  const hash = createHash('sha256');
  const add = (v: unknown): void => {
    if (v instanceof Float32Array || v instanceof Uint32Array)
      hash.update(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    else if (v && typeof v === 'object')
      for (const [key, own] of Object.entries(v)) {
        hash.update(key);
        add(own);
      }
    else hash.update(Object.is(v, -0) ? '-0' : String(v));
  };
  add(value);
  return hash.digest('hex').slice(0, 16);
}
