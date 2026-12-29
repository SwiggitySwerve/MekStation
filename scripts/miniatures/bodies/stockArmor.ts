/** @spec docs/miniature-weapon-mounts.md
 * The two removable armor plates have their own reduction budgets. Simplifying
 * a plate together with the frame changes the frame when a plate is replaced.
 * All surfaces use the same scale and part names as the reviewed sculpture.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';

import type { MiniatureLevel } from '@/components/gameplay/miniatureAssets/format';

import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import { isChassisHardpointTable } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';

import type { IModelTreatment } from '../convert';
import type { IIndexedMesh } from '../stl';

import { simplifyBoardParts } from '../boardParts';
import { TRIANGLE_TARGETS } from '../convert';
import { hash } from '../digest';
import { partition } from '../partition';
import { weldCorners } from './measure';
import { sculptedBody, splitParts } from './sculpted';

const armorPlan = z.strictObject({
  partsHash: z.string().regex(/^[a-f0-9]{64}$/),
  height: z.number().positive().finite(),
  coreTriangles: z.int().positive(),
  panels: z.record(z.string(), z.int().positive()),
  locked: z.array(z.string()),
  damage: z.unknown(),
});

/** A damage-only table is never a fitted weapon assembly. */
export function armorDamage(value: unknown, id: string) {
  if (
    !isChassisHardpointTable(value) ||
    value.chassisId !== id ||
    value.hardpoints.length ||
    value.joints.length ||
    !value.sectionCuts?.length
  ) {
    throw Error('Missing or mismatched stock armor damage table for ' + id);
  }
  return value;
}

interface INamedMesh extends IIndexedMesh {
  readonly name: string;
}

/** Collapse within each named solid, preserving the original winding and
 * vertex order when splitting the result back into individually painted parts. */
function reduceParts(
  parts: readonly INamedMesh[],
  locked: ReadonlySet<string>,
  target: number,
) {
  const positions = new Float32Array(
    parts.reduce((n, p) => n + p.positions.length, 0),
  );
  const owners = new Uint32Array(positions.length / 3);
  const offsets: number[] = [];
  let offset = 0;
  const source = parts.map((part, i) => {
    const start = offset / 3;
    offsets.push(start);
    positions.set(part.positions, offset);
    offset += part.positions.length;
    owners.fill(i, start, offset / 3);
    return {
      corners: part.indices.map((v) => v + start),
      fixed: locked.has(part.name),
    };
  });
  const corners = parts.map((): number[] => []);
  for (const v of simplifyBoardParts(positions, source, target)) {
    const owner = owners[v];
    corners[owner].push(v - offsets[owner]);
  }
  return parts.map((part, i) => ({
    ...part,
    indices: Uint32Array.from(corners[i]),
  }));
}

function checked(path: string, expected: string): unknown {
  const bytes = readFileSync(path);
  if (hash(bytes) !== expected)
    throw Error('Changed stock armor input ' + path);
  return JSON.parse(bytes.toString('utf8'));
}

export function stockArmor(
  path: string,
  expected: string,
  id: string,
  sourceHash: string,
  raw: IIndexedMesh,
  frame: IModelTreatment,
) {
  const dir = dirname(path);
  const plan = armorPlan.parse(checked(join(dir, 'armor.json'), expected));
  const damage = armorDamage(plan.damage, id);
  const body = sculptedBody(
    checked(join(dir, 'parts.json'), plan.partsHash),
    /^ct-(pelvis|hip|groin|skirt|waist)(-|$)/,
  );
  if (body.sha256 !== sourceHash || plan.height > frame.height)
    throw Error('Wrong stock armor body or scale for ' + id);
  const parts = splitParts(body, raw).map(({ name, mesh }) => {
    const { points, indices } = weldCorners(mesh);
    return {
      name,
      positions: Float32Array.from(points.flat()),
      indices: Uint32Array.from(indices),
    };
  });
  const known = new Set(parts.map((p) => p.name));
  const panels = Object.keys(plan.panels);
  if (
    panels.length !== 2 ||
    [...panels, ...plan.locked].some((n) => !known.has(n))
  )
    throw Error('Invalid stock armor part selection for ' + id);
  const locked = new Set(plan.locked);
  const core = reduceParts(
    parts.filter((p) => !Object.hasOwn(plan.panels, p.name)),
    locked,
    plan.coreTriangles,
  );
  const board = new Map(core.map((p) => [p.name, p]));
  for (const part of parts) {
    if (!Object.hasOwn(plan.panels, part.name)) continue;
    const target = plan.panels[part.name];
    const plate =
      target === part.indices.length / 3
        ? part
        : reduceParts([part], locked, target)[0];
    if (plate.indices.length !== 3 * target)
      throw Error('Wrong panel reduction for ' + part.name);
    board.set(part.name, plate);
  }
  const profile = { ...frame, height: plan.height, paint: [] };
  const surfaces = (level: MiniatureLevel) => {
    const painted = parts.map((p) => {
      const piece = level === 'studio' ? p : board.get(p.name)!;
      const result = partition(
        piece,
        profile,
        Array(piece.positions.length / 3).fill(body.finish(p.name)),
      );
      if (
        result.length !== 1 ||
        result[0].indices.length !== piece.indices.length
      )
        throw Error('Lost a solid in ' + id + '/' + p.name);
      return result[0];
    });
    if (
      painted.reduce((n, p) => n + p.indices.length / 3, 0) >
      TRIANGLE_TARGETS[level]
    )
      throw Error('Wrong reduction for ' + id + '/' + level);
    return merge(painted).sort(
      (a, b) =>
        Number(a.group === MechPartGroup.Upper) -
        Number(b.group === MechPartGroup.Upper),
    );
  };
  return { damage, surfaces };
}
