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

/** Opt in to restoring damaged board shells after the ordinary reduction.
 * @spec docs/miniature-weapon-mounts.md */
export interface IBodyRepairPlan {
  /** Also restore folds and lost contacts seen at display scale. */
  readonly restore?: readonly string[];
  /** Restore and hold these contact surfaces fixed in the second pass. */
  readonly lock?: readonly string[];
  /** Parts with a collinear face closing a split edge in the source. */
  readonly splitEdges?: readonly string[];
}

export interface ISculptedBody extends IPinnedInput {
  /** Source triangle indices of parts whose contact surfaces must survive simplification. */
  readonly keepFaces: ReadonlySet<number>;
  /** Per-part source face counts for a dense sculpture simplified piece by piece. */
  readonly boardParts?: readonly number[];
  readonly repairs?: IBodyRepairPlan & {
    readonly parts: ISculptedBody['parts'];
  };
  /** Name and triangle count of every part, in the order of the STL. */
  readonly parts: readonly (readonly [name: string, triangles: number])[];
  readonly finish: (part: string) => IVertexFinish;
}

/** A body from its parts.json. The names carry the paint: `-glass` is glass,
 * `-frame-` a dark joint, throat or vent, `-rim` and `-bearing` bare metal, and
 * the rest armor. The legs, `ll-` and `rl-`, stay when the torso turns, as do
 * the parts of the centre that `lower` names. */
export function sculptedBody(
  list: unknown,
  lower: RegExp,
  attachments: readonly string[] = [],
  reduction: 'whole' | 'parts' | IBodyRepairPlan = 'whole',
): ISculptedBody {
  const parsed = partList.parse(list);
  const repairs =
    typeof reduction === 'object'
      ? { ...reduction, parts: parsed.parts }
      : undefined;
  if (repairs) {
    const names = new Set(parsed.parts.map(([name]) => name));
    for (const name of [
      ...(repairs.restore ?? []),
      ...(repairs.lock ?? []),
      ...(repairs.splitEdges ?? []),
    ])
      if (!names.has(name))
        throw Error(`Unknown repair in ${parsed.original}: ${name}`);
  }
  const requested = new Set(attachments);
  const keepFaces = new Set<number>();
  let offset = 0;
  for (const [name, count] of parsed.parts) {
    if (requested.delete(name))
      for (let i = 0; i < count; i++) keepFaces.add(offset + i);
    offset += count;
  }
  if (requested.size)
    throw Error(
      `Unknown attachment in ${parsed.original}: ${[...requested].join(', ')}`,
    );
  const material = (name: string): M => {
    if (/-glass(-|$)/.test(name)) return M.Eye;
    if (/-frame-/.test(name)) return M.Frame;
    return /-(rim|bearing)(-|$)/.test(name) ? M.Weapon : M.Armor;
  };
  return {
    ...parsed,
    keepFaces,
    repairs,
    boardParts:
      reduction === 'parts'
        ? parsed.parts.map(([, count]) => count)
        : undefined,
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
