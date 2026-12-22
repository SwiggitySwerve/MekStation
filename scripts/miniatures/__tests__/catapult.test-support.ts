/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { BODY_SIDES, sideOf } from '../gallery/bodySides';
import { HIP_LOSSES } from '../gallery/hipTops';
import { loseSections } from '../gallery/sectionLoss';
import { stripMesh, type IStripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { StripSupports } from '../gallery/stripSupports';
import { countOpenSeams } from '../gallery/verifySeams';

type Surfaces = readonly IMiniatureSurface[];

export type V = readonly [number, number, number];

/** A closed six-sided solid: four bottom corners, then the four above. */
export function solid(corners: readonly V[]): V[][] {
  return [
    [0, 3, 2],
    [0, 2, 1],
    [4, 5, 6],
    [4, 6, 7],
    [0, 1, 5],
    [0, 5, 4],
    [2, 3, 7],
    [2, 7, 6],
    [3, 0, 4],
    [3, 4, 7],
    [1, 2, 6],
    [1, 6, 5],
  ].map((face) => face.map((i) => corners[i]));
}

/** A span across the Mech, measured outward from centre on one side. */
export const mirrored = (
  sign: number,
  [a, b]: readonly [number, number],
): [number, number] => (sign < 0 ? [-b, -a] : [a, b]);

export function box(
  [x0, x1]: readonly [number, number],
  [y0, y1]: readonly [number, number],
  [z0, z1]: readonly [number, number],
): V[][] {
  const at = (z: number): V[] => [
    [x0, y0, z],
    [x1, y0, z],
    [x1, y1, z],
    [x0, y1, z],
  ];
  return solid([...at(z0), ...at(z1)]);
}

export function surface(
  group: G,
  ...solids: readonly V[][][]
): IMiniatureSurface {
  const points = solids.flat(2);
  return {
    group,
    material: M.Armor,
    positions: Float32Array.from(points.flat()),
    normals: Float32Array.from(points.flatMap(() => [0, 0, 1])),
    indices: Uint32Array.from(points.map((_, i) => i)),
  };
}

/** A clip may subdivide a retained face while preserving every source vertex. */
export function vertices(
  mesh: IStripMesh,
  triangles?: readonly number[],
): Set<string> {
  const point = (i: number) =>
    pointKey(
      mesh.positions[3 * i],
      mesh.positions[3 * i + 1],
      mesh.positions[3 * i + 2],
    );
  return new Set(
    triangles
      ? triangles.flatMap((t) =>
          [0, 1, 2].map((i) => point(mesh.indices[3 * t + i])),
        )
      : Array.from(mesh.indices, point),
  );
}

interface IDrawnTriangle {
  readonly shape: string;
  readonly look: string;
  readonly group: G;
}

/** Start at the smallest corner and keep the winding. */
function inOrder<T extends string>(corners: readonly T[]): T[] {
  const first = [0, 1, 2].sort((a, b) =>
    corners[a].localeCompare(corners[b]),
  )[0];
  return [0, 1, 2].map((k) => corners[(first + k) % 3]);
}

/** Each drawn triangle: where it is, and how it looks (paint and shading). */
export function drawnTriangles(surfaces: Surfaces): IDrawnTriangle[] {
  return surfaces.flatMap(
    ({ positions: p, normals: n, indices, material, group }) =>
      Array.from({ length: indices.length / 3 }, (_, t) => {
        const corners = inOrder(
          [0, 1, 2].map((j) => {
            const i = 3 * indices[3 * t + j];
            return [
              pointKey(p[i], p[i + 1], p[i + 2]),
              pointKey(n[i], n[i + 1], n[i + 2]),
            ].join('/');
          }),
        );
        return {
          shape: corners.map((c) => c.split('/')[0]).join('|'),
          look: material + '|' + corners.join('|'),
          group,
        };
      }),
  );
}

interface IHipTop {
  readonly id: number;
  readonly shapes: readonly string[];
}

/** Artist shells that start on the waist split, outboard of the pelvis. */
export function printedHipTops(original: Surfaces): IHipTop[] {
  const waist = groupBounds(original, G.Lower).hi[2];
  const mesh = stripMesh(original, G.Upper);
  return mesh.shells
    .filter(
      (s) =>
        s.lo[2] === waist &&
        sideOf(s) !== 0 &&
        Math.max(Math.abs(s.lo[0]), Math.abs(s.hi[0])) > 6.7,
    )
    .map((shell) => ({
      id: shell.id,
      shapes: shell.triangles.map((t) =>
        inOrder(
          [0, 1, 2].map((j) => {
            const i = 3 * mesh.indices[3 * t + j];
            const p = mesh.positions;
            return pointKey(p[i], p[i + 1], p[i + 2]);
          }),
        ).join('|'),
      ),
    }));
}

/** Shells that neither touch nor sit inside the main body, both motion
 * groups together so a hip resting on the lower half is supported. */
export function loosePieces(surfaces: Surfaces): Set<string> {
  const mesh = stripMesh(
    surfaces.map((s) => ({ ...s, group: G.Upper })),
    G.Upper,
  );
  const supports = new StripSupports(mesh),
    { shells } = mesh;
  const span = (s: IStripMesh['shells'][number]) =>
    Math.max(...s.hi.map((h, k) => h - s.lo[k]));
  const widest = Math.max(...shells.map(span));
  const most = Math.max(...shells.map((s) => s.triangles.length));
  const held = new Set(
    shells
      .filter((s) => s.triangles.length === most || span(s) > 0.3 * widest)
      .map((s) => s.id),
  );
  for (const id of held) {
    for (const next of supports.neighbors(id)) held.add(next);
    for (const other of shells)
      if (
        !held.has(other.id) &&
        (supports.embedded(id, other.id) || supports.embedded(other.id, id))
      )
        held.add(other.id);
  }
  return new Set(
    shells
      .filter((s) => !held.has(s.id))
      .map((s) => s.triangles.length + ':' + [...s.lo, ...s.hi].join(',')),
  );
}

interface ILevel {
  readonly original: Surfaces;
  readonly body: Surfaces;
  readonly table: {
    readonly configuration: MechConfiguration;
    readonly sectionCuts?: readonly ISectionCut[];
  };
  readonly stock: { readonly surfaces: Surfaces };
  assemble(omitted?: readonly S[]): { readonly surfaces: Surfaces };
}

/** Damage the bare body exactly as the app does for these lost sections. */
export function damage(
  level: Pick<ILevel, 'body' | 'table'>,
  lost: readonly S[],
): { readonly cuts: readonly ISectionCut[]; readonly surfaces: Surfaces } {
  const { sectionCuts = [], configuration } = level.table;
  const loss = loseSections(level.body, lost, sectionCuts, configuration);
  return { cuts: loss.selected, surfaces: loss.after };
}

/** The assembled print has every torso shell the artist made, and the bare
 * body has all but the `detached` weapons. Neither has the hip tops, which
 * travel with the legs. */
export function expectTorsoShells(
  level: ILevel,
  detached: readonly number[],
): void {
  const print = stripMesh(level.original, G.Upper);
  const restored = stripMesh(level.stock.surfaces, G.Upper),
    bare = stripMesh(level.body, G.Upper);
  const tops = printedHipTops(level.original).map((t) => t.id);
  const whole = print.shells.length - tops.length;
  expect(restored.shells).toHaveLength(whole);
  expect(bare.shells).toHaveLength(whole - detached.length);
  for (const shell of print.shells) {
    const witness = shellWitness(shell);
    const hip = tops.includes(shell.id);
    expect(!!witnessedShell(restored, witness)).toBe(!hip);
    expect(!!witnessedShell(bare, witness)).toBe(
      !hip && !detached.includes(shell.id),
    );
  }
}

/** A side torso or an arm may be lost without slicing the top off a hip,
 * and the intact print must look as it did. `leaving` counts the tops that
 * stand on a thigh casting and so go with that leg. */
export function expectWholeHipTops(
  level: ILevel,
  count: number,
  leaving: Partial<Record<S, number>> = {},
): void {
  const tops = printedHipTops(level.original);
  expect(tops).toHaveLength(count);
  const topShapes = new Set(tops.flatMap((t) => t.shapes));

  // Intact: same triangles, paint and shading. Only the hip tops change
  // motion group, from the torso to the legs.
  const before = drawnTriangles(level.original),
    after = drawnTriangles(level.stock.surfaces);
  expect(after.map((t) => t.look).sort()).toEqual(
    before.map((t) => t.look).sort(),
  );
  const groups = new Map(before.map((t) => [t.look, t.group]));
  const regrouped = after.filter((t) => groups.get(t.look) !== t.group);
  expect(regrouped.map((t) => t.shape).sort()).toEqual([...topShapes].sort());
  expect(regrouped.every((t) => t.group === G.Lower)).toBe(true);

  const missing = (surfaces: Surfaces) => {
    const shapes = new Set(drawnTriangles(surfaces).map((t) => t.shape));
    return tops
      .filter((t) => !t.shapes.every((s) => shapes.has(s)))
      .map((t) => t.id);
  };
  const intact = loosePieces(level.body);
  for (const lost of HIP_LOSSES) {
    const { surfaces, cuts } = damage(level, lost);
    expect({
      lost,
      missing: missing(level.assemble(lost).surfaces).length,
    }).toEqual({
      lost,
      missing: lost.reduce((n, section) => n + (leaving[section] ?? 0), 0),
    });
    expect({
      lost,
      open: countOpenSeams(level.body, surfaces, cuts),
      loose: [...loosePieces(surfaces)].filter((p) => !intact.has(p)),
    }).toEqual({ lost, open: 0, loose: [] });
  }

  // A lost leg takes only the tops that stand on a casting it takes.
  for (const { thigh } of BODY_SIDES) {
    const { surfaces } = damage(level, [thigh]);
    expect({ thigh, tops: missing(surfaces).length }).toEqual({
      thigh,
      tops: leaving[thigh] ?? 0,
    });
  }
}

/** Triangles in each print's two hip drums, left then right, measured from
 * the original print; no other casting on that side has as many. The rule that
 * picks the drum takes the side casting that reaches the waist and hangs down
 * the least, so a thin plate lying on the waist would be taken instead. These
 * counts catch that on these four prints only. */
export const HIP_DRUMS = {
  'catapult-cplt-h2': { studio: [856, 868], board: [218, 204] },
  'catapult-cplt-k2': { studio: [1287, 1284], board: [404, 433] },
  'catapult-cplt-k3': { studio: [1403, 1397], board: [424, 430] },
  'catapult-cplt-k5': { studio: [1016, 1018], board: [320, 334] },
} as const;

/** Losing a leg leaves the hip drum on that side, and nothing else. */
export function expectDrumOnly(
  level: ILevel,
  drums: readonly [number, number],
): void {
  const waist = groupBounds(level.original, G.Lower).hi[2];
  const print = stripMesh(level.original, G.Lower);
  const pelvis = print.shells.filter((s) => !sideOf(s));
  for (const [i, { sign, thigh }] of BODY_SIDES.entries()) {
    const triangles = drums[i];
    const pinned = print.shells.filter(
      (s) => sideOf(s) === sign && s.triangles.length === triangles,
    );
    expect(pinned).toHaveLength(1);
    const [drum] = pinned;
    expect(drum.hi[2]).toBe(waist);
    const lost = stripMesh(damage(level, [thigh]).surfaces, G.Lower);
    const left = lost.shells.filter((s) => sideOf(s) === sign);
    expect({ thigh, shells: left.map((s) => s.lo[2] >= drum.lo[2]) }).toEqual({
      thigh,
      shells: [true],
    });
    const points = vertices(lost);
    const whole = (s: IStripMesh['shells'][number]) =>
      [...vertices(print, s.triangles)].every((p) => points.has(p));
    // Of this side's castings, only the drum is still there.
    expect({
      thigh,
      stays: print.shells
        .filter((s) => sideOf(s) === sign && whole(s))
        .map((s) => s.id),
    }).toEqual({ thigh, stays: [drum.id] });
    const otherSide = print.shells.filter((s) => sideOf(s) === -sign);
    for (const shell of [...pelvis, ...otherSide])
      expect(whole(shell)).toBe(true);
  }
}
