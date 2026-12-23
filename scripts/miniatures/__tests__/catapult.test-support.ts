/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type {
  ISeatHardpoint,
  ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import {
  artistReach,
  gunExtents,
  gunFactors,
  isPortFace,
} from '@/components/gameplay/miniatureAssets/weaponSize';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IMeasuredMouth } from '../gallery/measuredMouth';

import { BODY_SIDES, sideOf } from '../gallery/bodySides';
import { HIP_LOSSES, onWaist } from '../gallery/hipTops';
import { newlyLoose } from '../gallery/loosePieces';
import { loseSections } from '../gallery/sectionLoss';
import { stripMesh, type IStripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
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

/** Shells that start on the print's waist split, on one side of centre. */
export function sideShellsOnWaist(
  print: Surfaces,
  torso: IStripMesh,
): IStripMesh['shells'] {
  return onWaist(print, torso).filter((s) => sideOf(s) !== 0);
}

export function printedHipTops(original: Surfaces): IHipTop[] {
  const mesh = stripMesh(original, G.Upper);
  return sideShellsOnWaist(original, mesh).map((shell) => ({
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

interface ILevel {
  readonly original: Surfaces;
  readonly body: Surfaces;
  readonly table: {
    readonly chassisId: string;
    readonly configuration: MechConfiguration;
    readonly sectionCuts?: readonly ISectionCut[];
  };
  readonly stock: { readonly surfaces: Surfaces };
  readonly pieces: readonly {
    readonly style: ModuleStyle;
    readonly seat: ISeatHardpoint;
    readonly surfaces: Surfaces;
  }[];
  hardware(
    seat: ISeatHardpoint,
    styles: readonly ModuleStyle[],
    level: MountLevel,
    sizing: { readonly tonnage: number; readonly chassisId: string },
  ): { readonly mouths?: readonly IMeasuredMouth[] };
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

type Shell = IStripMesh['shells'][number];

/** The shell's corners along the seat axes. */
export function seatCorners(
  mesh: IStripMesh,
  shell: Shell,
  seat: ISeatHardpoint,
): number[][] {
  const inverse = invertFrame({ ...seat.anchor.rest, scale: 1 });
  const at = new Set(
    shell.triangles.flatMap((t) =>
      [0, 1, 2].map((j) => mesh.indices[3 * t + j]),
    ),
  );
  return Array.from(at, (i) => [
    ...applyFrame(inverse, [
      mesh.positions[3 * i],
      mesh.positions[3 * i + 1],
      mesh.positions[3 * i + 2],
    ]),
  ]);
}

function extent(points: readonly number[][]) {
  const along = (a: number) => points.map((p) => p[a]);
  return {
    lo: [0, 1, 2].map((a) => Math.min(...along(a))),
    hi: [0, 1, 2].map((a) => Math.max(...along(a))),
  };
}

/** The corners in the shell's own box, so a scale along the seat axes does
 * not change them. */
function shapeOf(points: readonly number[][]): number[][] {
  const { lo, hi } = extent(points);
  return points.map((p) =>
    p.map((v, a) => (v - lo[a]) / Math.max(hi[a] - lo[a], 1e-3)),
  );
}

const covers = (a: readonly number[][], b: readonly number[][]) =>
  a.every((p) => b.some((q) => p.every((v, i) => Math.abs(v - q[i]) < 0.02)));

const paints = (mesh: IStripMesh, shell: Shell) =>
  shell.triangles.map((t) => mesh.materialByTriangle[t]).sort();

const middle = (points: readonly number[][], a: number) => {
  const { lo, hi } = extent(points);
  return (lo[a] + hi[a]) / 2;
};

export interface ISizedShell {
  /** Where the sized shell is, in the assembled print. */
  readonly witness: ReturnType<typeof shellWitness>;
  /** Its corners, as `vertices` names them. */
  readonly points: readonly string[];
  /** The piece it belongs to stands on this seat, scaled across by this. */
  readonly seat: ISeatHardpoint;
  readonly scale: number;
}

/** Print shells the bare body lacks, apart from the hip tops. */
function gunShellIds(level: ILevel): number[] {
  const print = stripMesh(level.original, G.Upper),
    bare = stripMesh(level.body, G.Upper);
  const tops = printedHipTops(level.original).map((t) => t.id);
  return print.shells
    .filter(
      (s) => !tops.includes(s.id) && !witnessedShell(bare, shellWitness(s)),
    )
    .map((s) => s.id);
}

/**
 * The sized pieces are the `detached` print shells and nothing else: each
 * shell keeps its shape and paint, scaled along the seat axes to the table
 * box of its weapon. The muzzle stays where the artist's barrel was measured,
 * and a launcher is sized by its tubes. Returns the sized shell that stands
 * for each print shell.
 */
export function expectSizedGuns(
  level: ILevel,
  detail: MountLevel,
  detached: readonly number[],
  tonnage: number,
): Map<number, ISizedShell> {
  const print = stripMesh(level.original, G.Upper);
  const sized = new Map<number, ISizedShell>();
  const sizing = { tonnage, chassisId: level.table.chassisId };
  for (const { seat, style, surfaces } of level.pieces) {
    const mesh = stripMesh(surfaces, G.Upper);
    const drawn: number[][] = [],
      printed: number[][] = [],
      matched: number[] = [];
    for (const shell of mesh.shells) {
      const points = seatCorners(mesh, shell, seat);
      const shape = shapeOf(points);
      const off = (id: number) => {
        const other = seatCorners(print, print.shells[id], seat);
        return Math.hypot(
          middle(points, 0) - middle(other, 0),
          middle(points, 2) - middle(other, 2),
        );
      };
      const [match] = detached
        .filter((id) => {
          if (sized.has(id)) return false;
          const source = print.shells[id];
          if (source.triangles.length !== shell.triangles.length) return false;
          const other = shapeOf(seatCorners(print, source, seat));
          return covers(shape, other) && covers(other, shape);
        })
        .sort((a, b) => off(a) - off(b));
      expect({ style, seat: seat.id, match }).toEqual({
        style,
        seat: seat.id,
        match: expect.any(Number),
      });
      expect(paints(mesh, shell)).toEqual(paints(print, print.shells[match]));
      sized.set(match, {
        witness: shellWitness(shell),
        points: [...vertices(mesh, shell.triangles)],
        seat,
        scale: 1,
      });
      matched.push(match);
      drawn.push(...points);
      printed.push(...seatCorners(print, print.shells[match], seat));
    }
    const now = extent(drawn),
      before = extent(printed);
    const size = (box: typeof now, a: number) => box.hi[a] - box.lo[a];
    expect(middle(drawn, 0)).toBeCloseTo(middle(printed, 0), 2);
    for (const match of matched)
      sized.set(match, {
        ...sized.get(match)!,
        scale: size(now, 0) / size(before, 0),
      });
    const { mouths } = level.hardware(seat, [style], detail, sizing);
    if (isLauncherStyle(style) && mouths?.length) {
      const radius =
        mouths.reduce((sum, m) => sum + m.radius, 0) / mouths.length;
      expect(radius).toBeCloseTo(gunFactors(style, sizing).mouth! / 2, 3);
      const factor = size(now, 0) / size(before, 0);
      for (const a of [1, 2])
        expect(size(now, a) / size(before, a)).toBeCloseTo(factor, 3);
      continue;
    }
    const box = gunExtents(style, detail, sizing);
    // One factor across: the print keeps its shape at the table's width
    // times height.
    const across = Math.sqrt(
      (box.width / size(before, 0)) * (box.height / size(before, 2)),
    );
    expect(size(now, 0)).toBeCloseTo(size(before, 0) * across, 2);
    expect(size(now, 2)).toBeCloseTo(size(before, 2) * across, 2);
    expect(size(now, 0) * size(now, 2)).toBeCloseTo(box.width * box.height, 1);
    const reach = artistReach(seat, style);
    if (reach) expect(now.hi[1]).toBeCloseTo(reach, 2);
    else if (seat.barrelFit && isPortFace(seat.barrelFit))
      expect(size(now, 1)).toBeCloseTo(size(before, 1), 2);
    else expect(size(now, 1)).toBeCloseTo(box.length, 2);
  }
  expect([...sized.keys()].sort((a, b) => a - b)).toEqual(
    [...detached].sort((a, b) => a - b),
  );
  return sized;
}

/** The print's triangles without the `detached` weapons. */
function printWithout(
  level: ILevel,
  detached: readonly number[],
): IDrawnTriangle[] {
  const mesh = stripMesh(level.original, G.Upper);
  const gone = new Set(
    detached.flatMap((id) =>
      mesh.shells[id].triangles.map((t) =>
        inOrder(
          [0, 1, 2].map((j) => {
            const i = 3 * mesh.indices[3 * t + j];
            const p = mesh.positions;
            return pointKey(p[i], p[i + 1], p[i + 2]);
          }),
        ).join('|'),
      ),
    ),
  );
  return drawnTriangles(level.original).filter((t) => !gone.has(t.shape));
}

const looks = (triangles: readonly IDrawnTriangle[]) =>
  triangles.map((t) => t.look).sort();

/** The assembled print is the bare body plus the sized pieces. */
function expectBodyPlusPieces(level: ILevel): void {
  const grouped = (surfaces: Surfaces) =>
    drawnTriangles(surfaces)
      .map((t) => t.group + '|' + t.look)
      .sort();
  expect(grouped(level.stock.surfaces)).toEqual(
    grouped([...level.body, ...level.pieces.flatMap((p) => p.surfaces)]),
  );
}

/** The bare body has every torso shell the artist made but the `detached`
 * weapons, and the assembled print has those back at their table size.
 * Neither has the hip tops, which travel with the legs. Returns the sized
 * shell that stands for each detached print shell. */
export function expectTorsoShells(
  level: ILevel,
  detail: MountLevel,
  detached: readonly number[],
  tonnage: number,
): Map<number, ISizedShell> {
  const print = stripMesh(level.original, G.Upper);
  const restored = stripMesh(level.stock.surfaces, G.Upper),
    bare = stripMesh(level.body, G.Upper);
  const tops = printedHipTops(level.original).map((t) => t.id);
  const whole = print.shells.length - tops.length;
  expect(restored.shells).toHaveLength(whole);
  expect(bare.shells).toHaveLength(whole - detached.length);
  const sized = expectSizedGuns(level, detail, detached, tonnage);
  for (const shell of print.shells) {
    const witness = shellWitness(shell);
    const hip = tops.includes(shell.id);
    const gun = sized.get(shell.id);
    expect(!!witnessedShell(restored, gun?.witness ?? witness)).toBe(!hip);
    expect(!!witnessedShell(bare, witness)).toBe(!hip && !gun);
    if (gun) expect(witnessedShell(bare, gun.witness)).toBeUndefined();
  }
  expectBodyPlusPieces(level);
  return sized;
}

/** A side torso or an arm may be lost without slicing the top off a hip,
 * and the intact print must look as it did. `leaving` counts the tops that
 * stand on a thigh casting and so go with that leg. */
export function expectWholeHipTops(
  level: ILevel,
  detail: MountLevel,
  tonnage: number,
  count: number,
  leaving: Partial<Record<S, number>> = {},
): void {
  const tops = printedHipTops(level.original);
  expect(tops).toHaveLength(count);
  const topShapes = new Set(tops.flatMap((t) => t.shapes));

  // Intact: the bare body is the print without its guns, in the same paint
  // and shading, and the stock is that body plus the sized guns. Only the hip
  // tops change motion group, from the torso to the legs.
  const guns = gunShellIds(level);
  expectSizedGuns(level, detail, guns, tonnage);
  const before = printWithout(level, guns),
    after = drawnTriangles(level.body);
  // A face with two corners at one point has no area and draws nothing. The
  // cut-out guns may leave such faces out; nothing else differs.
  const unmatched = looks(before);
  for (const look of looks(after)) {
    const at = unmatched.indexOf(look);
    expect(at).toBeGreaterThanOrEqual(0);
    unmatched.splice(at, 1);
  }
  const flat = new Set(
    before
      .filter((t) => new Set(t.shape.split('|')).size < 3)
      .map((t) => t.look),
  );
  expect(unmatched.filter((look) => !flat.has(look))).toEqual([]);
  const groups = new Map(before.map((t) => [t.look, t.group]));
  const regrouped = after.filter((t) => groups.get(t.look) !== t.group);
  expect(regrouped.map((t) => t.shape).sort()).toEqual([...topShapes].sort());
  expect(regrouped.every((t) => t.group === G.Lower)).toBe(true);
  expectBodyPlusPieces(level);

  const missing = (surfaces: Surfaces) => {
    const shapes = new Set(drawnTriangles(surfaces).map((t) => t.shape));
    return tops
      .filter((t) => !t.shapes.every((s) => shapes.has(s)))
      .map((t) => t.id);
  };
  const looseAfter = newlyLoose(level.body);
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
      loose: looseAfter(surfaces),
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
