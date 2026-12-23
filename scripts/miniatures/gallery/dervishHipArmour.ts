/**
 * The Dervish's raised hip armour is sculpted into the waist plate, so it
 * turns off the legs with the torso and a side-torso loss slices it.
 *
 * Cut it free along the plate's own side walls and underside, then hand it to
 * the legs under the shared hip rules (hipTops). The walls lean outward going
 * up. Every cut here is upright, because a leaning one also divides the
 * armour's waist rim, which must stay edge for edge with the legs. So each
 * wall is cut upright just outboard of its widest line. The plate keeps its
 * whole sculpted wall plus a wedge of armour: 0.12 thick at the underside,
 * 0.02 at the armour's top (the body is 49.5 tall). Climbing the wall in several
 * steps thins the wedge, but every step is another plane through the whole
 * upper group, and two steps open four edges at the studio level. The walls,
 * the underside and the clear air over the armour are measured on the body. A
 * body without them, with walls that do not mirror each other, or with
 * anything in the way of a cut that should pass through air, is an error. So is
 * a body that the cuts leave open: an edge of the upper group without a
 * partner that the uncut body did not have, as where armour is missing.
 *
 * The cuts are plain planes, so upper faces away from the hips that cross a
 * cut height (the arms among them) are split too. Their shape does not change.
 *
 * The two halves of each cut are kept a small slot apart. Faces that shared
 * their points would weld the armour straight back onto the hull.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  groupBounds,
  merge,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { BODY_SIDES, sideOf } from './bodySides';
import { handOver, type MeasuredLegs } from './hipTops';
import { clipToHalfPlane } from './launcherClearance';
import { stripMesh } from './stripMesh';

type Surfaces = readonly IMiniatureSurface[];
type Vec = [number, number, number];

// In body units (the body is 49.5 tall).
/** A cut stands this far off the plate face it follows. Much closer and a
 * cut meets a sculpted corner of the wall and leaves a pinhole. */
const NUDGE = 0.01;
/** The slot between the two halves of a cut. */
const SLOT = 0.002;
/** The plate's underside lies this close above the waist split. */
const PLATE_RISE = 1;
/** Least area of the underside and of each side wall. A body without the
 * plate shows far less. */
const UNDERSIDE_AREA = 30;
const WALL_AREA = 3;
/** The two walls mirror each other this closely, in offset and in rise. */
const WALL_OFFSET_MATCH = 0.05;
const WALL_RISE_MATCH = 0.01;
/** Least clear height over the armour. The body has 0.23. */
const CLEAR = 0.04;
const FAR = 100;

/** The pelvis and both legs are one casting. This is what is left of the legs
 * after losing the left one, the right one and both, as measured and tested. */
const MEASURED_LEGS: Readonly<Record<MountLevel, MeasuredLegs>> = {
  board: {
    left: 'c2e238ade908e5a2d15fa747282b0765113cdee9548d617ef484dd9831ec8b3b',
    right: '2f4609e7bb915dec9efdd143f75aa7e1116f3ea5cfd9cecd36a6e4b220263cdd',
    both: 'abca9fa57b305d1701b9d058c062fbf26708bec104ad2ad423eb142c615b56a0',
  },
  studio: {
    left: '0476d678f93d0bbdfec69b555325e97f4fcb13e5f1291c6ad311baf815a7cc92',
    right: '00d91de83eef6bdf9389c7b27da953c22886f4fc7c79de2ee6b073cdbfccebb7',
    both: '1d0d41f4b21f8a8d5296be73f174021e76ad9b68ef1427a37f4c098f6603397c',
  },
};

/** A side wall of the plate: its distance from centre at height z is
 * offset + rise * z. */
export interface IWall {
  readonly offset: number;
  readonly rise: number;
}

export interface IWaistPlate {
  /** Where the plate's underside lies. */
  readonly under: number;
  /** The side walls, left then right. */
  readonly walls: readonly [IWall, IWall];
  /** Halfway up the clear gap between the armour and the torso over it. */
  readonly above: number;
  /** A plane between the centre casting and the armour. */
  readonly inner: number;
  /** A plane beyond the armour and short of the arms. */
  readonly outer: number;
}

function refuse(reason: string): never {
  throw Error('Dervish hip armour: ' + reason);
}

interface IFace {
  readonly corners: Vec[];
  readonly normal: Vec;
  readonly area: number;
}

function faces(surfaces: Surfaces): IFace[] {
  const { positions: p, indices } = stripMesh(surfaces, G.Upper);
  return Array.from({ length: indices.length / 3 }, (_, t) => {
    const corners = [0, 1, 2].map((k) => {
      const i = 3 * indices[3 * t + k];
      return [p[i], p[i + 1], p[i + 2]] as Vec;
    });
    const [a, b, c] = corners;
    const u = b.map((v, k) => v - a[k]),
      w = c.map((v, k) => v - a[k]);
    const n: Vec = [
      u[1] * w[2] - u[2] * w[1],
      u[2] * w[0] - u[0] * w[2],
      u[0] * w[1] - u[1] * w[0],
    ];
    const length = Math.hypot(...n) || 1;
    return {
      corners,
      normal: n.map((v) => v / length) as Vec,
      area: length / 2,
    };
  });
}

/** The value, to 0.01, that carries the most face area, and that area. */
function largest(
  found: readonly (readonly [number, number])[],
): readonly [number, number] {
  const bins = new Map<number, { area: number; sum: number }>();
  for (const [value, area] of found) {
    const key = Math.round(value * 100);
    const bin = bins.get(key) ?? { area: 0, sum: 0 };
    bins.set(key, {
      area: bin.area + area,
      sum: bin.sum + value * area,
    });
  }
  const best = [...bins.values()].sort((a, b) => b.area - a.area)[0];
  return best ? [best.sum / best.area, best.area] : [NaN, 0];
}

/** The height ranges, lowest first, that one side's faces fill between a wall
 * and an upright plane outboard of it. Ranges closer than CLEAR are one. */
function filled(
  all: readonly IFace[],
  sign: number,
  from: IWall,
  to: number,
): [number, number][] {
  const ranges = all
    .map(({ corners }) =>
      clipToHalfPlane(
        clipToHalfPlane(
          corners.map((c) => new Vector3(...c)),
          (p) => p.x * sign - from.offset - from.rise * p.z,
        ),
        (p) => to - p.x * sign,
      ).map((p) => p.z),
    )
    .filter((heights) => heights.length)
    .map((h): [number, number] => [Math.min(...h), Math.max(...h)])
    .sort((a, b) => a[0] - b[0]);
  const joined: [number, number][] = [];
  for (const [low, high] of ranges) {
    const last = joined[joined.length - 1];
    if (last && low - last[1] < CLEAR) last[1] = Math.max(last[1], high);
    else joined.push([low, high]);
  }
  return joined;
}

/** Measure the waist plate and the armour fused to it. */
export function findWaistPlate(surfaces: Surfaces): IWaistPlate {
  const waist = groupBounds(surfaces, G.Lower).hi[2];
  const all = faces(surfaces);
  const [under, underArea] = largest(
    all
      .filter(
        (f) =>
          f.normal[2] < -0.99 &&
          f.corners.every(
            (c) => c[2] > waist + SLOT && c[2] < waist + PLATE_RISE,
          ),
      )
      .map((f) => [f.corners[0][2], f.area] as const),
  );
  if (underArea < UNDERSIDE_AREA) refuse('no waist plate underside');

  // What stands on the waist split: the armour of each side, and the centre
  // casting between them.
  const mesh = stripMesh(surfaces, G.Upper);
  const standing = mesh.shells.filter((s) => s.lo[2] === waist);
  const main = [...mesh.shells].sort(
    (a, b) => b.triangles.length - a.triangles.length,
  )[0];
  const feet = [...main.triangles]
    .flatMap((t) => [...mesh.indices.subarray(3 * t, 3 * t + 3)])
    .filter((v) => mesh.positions[3 * v + 2] === waist)
    .map((v) => Math.abs(mesh.positions[3 * v]));
  if (!feet.length) refuse('no armour stands on the waist split');
  const centre = Math.max(
    0,
    ...standing
      .filter((s) => s !== main && !sideOf(s))
      .map((s) => Math.max(-s.lo[0], s.hi[0])),
  );
  const near = Math.min(...feet),
    far = Math.max(...feet);
  if (!(centre < near)) refuse('the armour is not apart from the centre');
  const inner = (centre + near) / 2,
    outer = far + 1;

  // Each wall is the leaning face with the most area between the armour's
  // inner and outer ends, just above the underside.
  const walls = BODY_SIDES.map(({ name, sign }) => {
    const found = all.filter(
      (f) =>
        f.normal[0] * sign > 0.99 &&
        f.corners.every(
          (c) =>
            c[0] * sign > near &&
            c[0] * sign < far - PLATE_RISE &&
            c[2] > waist &&
            c[2] < under + 2 * PLATE_RISE,
        ),
    );
    const rise = (f: IFace) => -f.normal[2] / (f.normal[0] * sign);
    const [lean, area] = largest(found.map((f) => [rise(f), f.area] as const));
    if (area < WALL_AREA) refuse('no waist plate wall on the ' + name);
    const [offset] = largest(
      found
        .filter((f) => Math.abs(rise(f) - lean) < 0.01)
        .map(
          (f) =>
            [f.corners[0][0] * sign - lean * f.corners[0][2], f.area] as const,
        ),
    );
    return { offset, rise: lean };
  }) as [IWall, IWall];
  // A face of the armour can pass for a wall when the real one is gone.
  if (
    Math.abs(walls[0].offset - walls[1].offset) > WALL_OFFSET_MATCH ||
    Math.abs(walls[0].rise - walls[1].rise) > WALL_RISE_MATCH
  )
    refuse('the two walls of the waist plate do not mirror each other');

  // Outboard of the walls the armour ends below a clear gap under the torso.
  const gaps = BODY_SIDES.map(({ name, sign }, i) => {
    const { offset, rise } = walls[i];
    const [armour, torso] = filled(
      all,
      sign,
      { offset: offset + NUDGE, rise },
      outer,
    );
    if (!torso || !(armour[1] > under) || !(armour[1] < under + 2 * PLATE_RISE))
      refuse('no clear gap over the armour on the ' + name);
    return [armour[1], torso[0]];
  });
  const top = Math.max(...gaps.map((g) => g[0])),
    over = Math.min(...gaps.map((g) => g[1]));
  if (over - top < CLEAR) refuse('the two sides share no gap over the armour');
  const above = (top + over) / 2;
  // The planes at either end of the armour must pass through air as well.
  for (const { name, sign } of BODY_SIDES)
    for (const [end, x, height] of [
      ['inner', inner, under - NUDGE],
      ['outer', outer, above],
    ] as const) {
      const at = { offset: x - NUDGE, rise: 0 };
      const [lowest] = filled(all, sign, at, x + NUDGE);
      if (lowest && lowest[0] < height)
        refuse(`the ${end} end of the armour is not clear on the ${name}`);
    }
  return { under, walls, above, inner, outer };
}

/** Take out of the upper group what lies past the plane, within the bounds
 * when they are given. */
function cut(
  surfaces: Surfaces,
  point: Vec,
  normal: Vec,
  bounds?: { lo: Vec; hi: Vec },
): Surfaces {
  const plane: ISectionCut = {
    section: S.LEFT_TORSO,
    group: G.Upper,
    mode: SectionCutMode.CLIP_AND_CAP,
    plane: { point, normal },
    ...(bounds ? { bounds, clipBounds: true } : {}),
  };
  return segmentBodySurfaces(surfaces, [plane.section], [plane]).surfaces;
}

/** The upper group's edges that no neighbour closes, by direction: how often
 * each runs one way more than the other. */
function unmatched(surfaces: Surfaces): Map<string, number> {
  const { positions: p, indices } = stripMesh(surfaces, G.Upper);
  const at = (i: number) => {
    const v = 3 * indices[i];
    return pointKey(p[v], p[v + 1], p[v + 2]);
  };
  const open = new Map<string, number>();
  for (let t = 0; t < indices.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = at(t + e),
        b = at(t + ((e + 1) % 3));
      if (a === b) continue;
      const key = a < b ? a + '|' + b : b + '|' + a;
      const balance = (open.get(key) ?? 0) + (a < b ? 1 : -1);
      if (balance) open.set(key, balance);
      else open.delete(key);
    }
  return open;
}

/** The body with the armour apart from the hull, both still in the upper
 * group. The legs are untouched. */
export function freeHipArmour(
  surfaces: Surfaces,
  plate: IWaistPlate = findWaistPlate(surfaces),
): Surfaces {
  const { under, walls, above, inner, outer } = plate;
  const upper = surfaces.filter((s) => s.group === G.Upper);
  const lower = surfaces.filter((s) => s.group !== G.Upper);
  const below = under - NUDGE;
  let hull: Surfaces = upper;
  const armour: IMiniatureSurface[] = [];
  for (const [i, { sign }] of BODY_SIDES.entries()) {
    const { offset, rise } = walls[i];
    // Just outboard of the wall where it is widest, over the armour's top.
    const wall = offset + rise * above + NUDGE;
    const span = (from: number, to: number, high: number) => {
      const x = [from * sign, to * sign].sort((a, b) => a - b);
      return {
        lo: [x[0], -FAR, -FAR] as Vec,
        hi: [x[1], FAR, high] as Vec,
      };
    };
    // The hull loses what lies beyond the wall, then what lies under the
    // plate.
    hull = cut(hull, [0, 0, above + SLOT], [0, 0, -1], span(wall, outer, FAR));
    hull = cut(hull, [0, 0, below], [0, 0, -1], span(inner, outer, FAR));
    // The armour is the same blocks. It is made by taking away the rest,
    // the height first, so that no upright plane ever splits its waist rim.
    let side = cut(upper, [0, 0, above], [0, 0, 1]);
    side = cut(side, [sign * inner, 0, 0], [-sign, 0, 0]);
    side = cut(
      side,
      [0, 0, below - SLOT],
      [0, 0, 1],
      span(-FAR, wall + SLOT, FAR),
    );
    side = cut(side, [sign * outer, 0, 0], [sign, 0, 0]);
    armour.push(...side);
  }
  const freed = merge([...hull, ...armour, ...lower]);
  const before = unmatched(surfaces);
  const opened = [...unmatched(freed)].filter(([key, balance]) => {
    const prior = before.get(key) ?? 0;
    return balance > 0 ? prior < balance : prior > balance;
  }).length;
  if (opened) refuse(`cutting the armour free left ${opened} edges open`);
  return freed;
}

/** Before the body is assembled. `cuts` is the final section table, which
 * the finished body is held to. Every other body passes through untouched. */
export function dervishHipArmour(
  modelId: string,
  level: MountLevel,
  surfaces: Surfaces,
  cuts: readonly ISectionCut[],
): Surfaces {
  if (modelId !== 'dervish-dv-6m') return surfaces;
  return handOver(
    freeHipArmour(surfaces),
    cuts,
    `${modelId} ${level}`,
    () => cuts,
    MEASURED_LEGS[level],
  ).body;
}
