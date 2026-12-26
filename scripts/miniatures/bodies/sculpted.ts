/**
 * Bodies sculpted outside MekStation. The models repository holds the shape:
 * one STL with every part, one after the other, and parts.json, which pins the
 * STL and names its parts in order. MekStation keeps a copy of parts.json and
 * paints the parts by name.
 */
import { z } from 'zod';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IVertexFinish } from '../convert';
import type { IPinnedInput } from '../sourceFiles';
import type { IIndexedMesh } from '../stl';

import { fromIndexed, type IPart } from './mesh';

/** A name starts with the section that the part belongs to. */
const partName = z.string().regex(/^(ct|lt|rt|hd|la|ra|ll|rl)(-[a-z0-9]+)+$/);

const partList = z.object({
  original: z.string().regex(/^[a-z0-9-]+\.stl$/),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  parts: z
    .array(z.tuple([partName, z.int().positive()]))
    .nonempty()
    .refine(
      (parts) => new Set(parts.map(([name]) => name)).size === parts.length,
    ),
});

export interface ISculptedBody extends IPinnedInput {
  /** Name and triangle count of every part, in the order of the STL. */
  readonly parts: readonly (readonly [name: string, triangles: number])[];
  readonly finish: (part: string) => IVertexFinish;
  /** Small parts that keep their full shape on the size for the map, where
   * they would otherwise collapse. */
  readonly keeps?: RegExp;
}

/** A body from its parts.json. The names carry the paint: `-glass` is glass,
 * `-frame-` a dark joint, throat or vent, `-rim` and `-bearing` bare metal, and
 * the rest armor. The legs, `ll-` and `rl-`, stay when the torso turns, as do
 * the parts of the centre that `lower` names. */
export function sculptedBody(list: unknown, lower: RegExp): ISculptedBody {
  const material = (name: string): M => {
    if (/-glass(-|$)/.test(name)) return M.Eye;
    if (/-frame-/.test(name)) return M.Frame;
    return /-(rim|bearing)(-|$)/.test(name) ? M.Weapon : M.Armor;
  };
  return {
    ...partList.parse(list),
    finish: (name) => ({
      group: /^[lr]l-/.test(name) || lower.test(name) ? G.Lower : G.Upper,
      material: material(name),
    }),
  };
}

/** Each part's name and its share of the triangles. A reader drops triangles
 * without area, so a file that held one no longer fits its list. */
function* shares(
  { original, parts }: ISculptedBody,
  { indices }: IIndexedMesh,
): Generator<[name: string, corners: Uint32Array]> {
  const total = 3 * parts.reduce((sum, [, triangles]) => sum + triangles, 0);
  if (total !== indices.length)
    throw Error(
      `${original} has ${indices.length / 3} triangles, its parts ${total / 3}`,
    );
  let from = 0;
  for (const [name, triangles] of parts)
    yield [name, indices.subarray(from, (from += 3 * triangles))];
}

export const splitParts = (body: ISculptedBody, mesh: IIndexedMesh): IPart[] =>
  Array.from(shares(body, mesh), ([name, indices]) => ({
    name,
    mesh: fromIndexed({ positions: mesh.positions, indices }),
  }));

/** For each triangle, whether its part keeps its full shape. */
export const keptTriangles = (
  body: ISculptedBody,
  mesh: IIndexedMesh,
): boolean[] =>
  Array.from(shares(body, mesh), ([name, { length }]) =>
    Array<boolean>(length / 3).fill(!!body.keeps?.test(name)),
  ).flat();

/** The finish of every corner that is left after simplification, which keeps
 * some of the STL's welded corners. `remap` gives a corner's new place. */
export function partFinishes(
  body: ISculptedBody,
  mesh: IIndexedMesh,
  remap: Uint32Array,
): IVertexFinish[] {
  // One object for each finish: parts of the same finish may share a corner.
  const shared = new Map<string, IVertexFinish>();
  const result: IVertexFinish[] = [];
  for (const [name, corners] of shares(body, mesh)) {
    const own = body.finish(name);
    const key = own.group + own.material;
    const finish = shared.get(key) ?? own;
    shared.set(key, finish);
    for (const corner of corners) {
      const place = remap[corner];
      // A corner that simplification removed.
      if (place >= remap.length) continue;
      if ((result[place] ??= finish) !== finish)
        throw Error(`${name} shares a corner with a part of another finish`);
    }
  }
  return result;
}
