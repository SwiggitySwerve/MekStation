/**
 * Read a damaged body the way a player sees it after an arm or a side torso is
 * gone: open edges, loose pieces, hull left standing beyond the side wall, and
 * every piece that had to leave or to stay whole. Each body lists its own
 * pieces and walls. For the Catapult C1, also measure the room its side-torso
 * cuts have beside the hips.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  HardpointAnchorKind,
  type IChassisHardpointTable,
  type ISectionCut,
  SectionCutMode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { BODY_SIDES, sideOf } from '../gallery/bodySides';
import { HIP_LOSSES } from '../gallery/hipTops';
import { clipToHalfPlane } from '../gallery/launcherClearance';
import { newlyLoose } from '../gallery/loosePieces';
import { type ISectionLoss, loseSections } from '../gallery/sectionLoss';
import { type IStripMesh, stripMesh } from '../gallery/stripMesh';
import { span } from '../gallery/stripShellGeometry';
import { printedHipTops, vertices } from './catapult.test-support';
import { newGaps } from './headLoss.test-support';

type Mesh = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];

export const TORSO_LOSSES: readonly (readonly S[])[] = [
  ...HIP_LOSSES,
  ...BODY_SIDES.map((side) => [side.torso, S.HEAD]),
];

/** The side-torso wall that was reviewed. It is written here, not read from the
 * cuts, so a wall that moves out fails. */
const WALL = 4.8;
/** A shell above the waist and wholly beyond this is part of an arm. The arms
 * start at |x| 7.28, and no torso shell lies wholly beyond the wall. */
const ARM_LINE = 6;

type Side = (typeof BODY_SIDES)[number]['name'];
/** |x| of the side-torso wall on each side. */
export type IWalls = Readonly<Record<Side, number>>;

export interface IPiece {
  readonly label: string;
  /** The section whose loss takes this piece away. Without one it stays. */
  readonly section?: S;
  readonly points: ReadonlySet<string>;
  /** A hull or torso shell that reaches past a side wall: a lost side's cut
   * takes what lies beyond its wall, and the head cut its own part. Every
   * other piece leaves whole or stays whole. */
  readonly crosses?: boolean;
}

/** A piece that stands on a leg beside the walls. */
export interface ITop extends IPiece {
  readonly volume: number;
}

/** An intact body, read once, and what its losses may do to it. */
export interface IIntactBody {
  readonly body: Mesh;
  readonly newlyLoose: ReturnType<typeof newlyLoose>;
  readonly walls: IWalls;
  /** Every upper piece. */
  readonly pieces: readonly IPiece[];
  /** The pieces that may stand beyond a lost side's wall, as hips do. */
  readonly tops: readonly ITop[];
  /** The upper points left after the loss of the head alone. */
  readonly headless: ReadonlySet<string>;
}

export interface IIntactC1 extends IIntactBody {
  /** The upper group, read once. */
  readonly mesh: IStripMesh;
  readonly antenna: readonly IPiece[];
  /** The shells of the hip tops out on the thighs. */
  readonly topShells: readonly Shell[];
  /** The centre shells standing on the waist. */
  readonly pelvis: readonly IPiece[];
  readonly arms: readonly IPiece[];
  readonly weapons: readonly IPiece[];
  /** Every upper shell in none of the lists above: the hull, the torso shells
   * and what stands inside the walls. */
  readonly others: readonly IPiece[];
}

const within = (a: Shell, b: Shell, slack: number): boolean =>
  a.lo.every((v, k) => v > b.lo[k] - slack && a.hi[k] < b.hi[k] + slack);

/** Weapon pieces: the small shells at each stock weapon's anchor, and whatever
 * sits within them, such as the tubes a mount adds inside a pod. */
function weaponShells(
  mesh: IStripMesh,
  table: IChassisHardpointTable,
  seats: ReadonlySet<string>,
): readonly { readonly id: string; readonly section: S; shell: Shell }[] {
  const small = (s: Shell) => [0, 1, 2].every((k) => span(s, k) < 14);
  return table.hardpoints.flatMap((h) => {
    if (!seats.has(h.id) || h.anchor.kind !== HardpointAnchorKind.SEAT)
      return [];
    if (!h.anchor.rest) return [];
    const { origin } = h.anchor.rest;
    const away = (s: Shell) =>
      Math.hypot(
        ...origin.map((v, k) => Math.max(s.lo[k] - v, 0, v - s.hi[k])),
      );
    const at = mesh.shells.filter((s) => small(s) && away(s) < 0.8);
    return mesh.shells
      .filter((s) => at.includes(s) || at.some((a) => within(s, a, 0.3)))
      .map((shell) => ({ id: h.id, section: h.section, shell }));
  });
}

/** The volume inside some closed shells of a mesh. */
export function volumeOf(
  { positions, indices }: IStripMesh,
  triangles: readonly number[],
): number {
  const corner = (i: number) =>
    new Vector3().fromArray(positions, 3 * indices[i]);
  return triangles.reduce(
    (sum, t) =>
      sum + corner(3 * t).dot(corner(3 * t + 1).cross(corner(3 * t + 2))) / 6,
    0,
  );
}

type State = 'whole' | 'sliced' | 'gone';

const stateIn = (
  left: ReadonlySet<string>,
  points: readonly string[],
): State => {
  const kept = points.filter((p) => left.has(p)).length;
  return kept === points.length ? 'whole' : kept ? 'sliced' : 'gone';
};

const xOf = (point: string): number => Number(point.split(',')[0]);
export const crossesWall = (
  points: ReadonlySet<string>,
  walls: IWalls,
): boolean =>
  [...points].some((p) =>
    BODY_SIDES.some(({ name, sign }) => sign * xOf(p) > walls[name]),
  );

export function readIntactC1(
  body: Mesh,
  table: IChassisHardpointTable,
  seats: ReadonlySet<string>,
): IIntactC1 {
  const mesh = stripMesh(body, G.Upper);
  const piece = (label: string, shell: Shell, section?: S): IPiece => ({
    label,
    section,
    points: vertices(mesh, shell.triangles),
  });
  const x = (s: Shell) => `x ${s.lo[0].toFixed(2)}..${s.hi[0].toFixed(2)}`;
  const waist = groupBounds(body, G.Lower).hi[2];
  const topIds = new Set(printedHipTops(body).map((t) => t.id));
  const topShells = mesh.shells.filter((s) => topIds.has(s.id));
  const antenna = mesh.shells.filter(
    (s) => s.hi[2] > 45 && s.hi[0] < -1 && s.lo[0] > -7,
  );
  const pelvis = mesh.shells.filter((s) => s.lo[2] === waist && !sideOf(s));
  const arms = BODY_SIDES.flatMap(({ name, sign, arm }) =>
    mesh.shells
      .filter(
        (s) => s.lo[2] > waist && (sign < 0 ? -s.hi[0] : s.lo[0]) > ARM_LINE,
      )
      .map((shell) => ({ name, arm, shell })),
  );
  const weapons = weaponShells(mesh, table, seats);
  const named = new Set(
    [
      ...antenna,
      ...topShells,
      ...pelvis,
      ...arms.map((a) => a.shell),
      ...weapons.map((w) => w.shell),
    ].map((s) => s.id),
  );
  const headless = loseSections(
    body,
    [S.HEAD],
    table.sectionCuts!,
    table.configuration,
  ).after;
  const walls: IWalls = { left: WALL, right: WALL };
  const lists = {
    antenna: antenna.map((s) => piece('antenna', s, S.LEFT_TORSO)),
    tops: topShells.map((s) => ({
      ...piece(
        `hip top ${x(s)}`,
        s,
        BODY_SIDES.find((side) => side.sign === sideOf(s))?.thigh,
      ),
      volume: volumeOf(mesh, s.triangles),
    })),
    pelvis: pelvis.map((s) => piece(`pelvis ${x(s)}`, s)),
    arms: arms.map(({ name, arm, shell }) =>
      piece(`${name} arm shell ${x(shell)}`, shell, arm),
    ),
    weapons: weapons.map(({ id, section, shell }) => piece(id, shell, section)),
    others: mesh.shells
      .filter((s) => !named.has(s.id))
      .map((s) => {
        const other = piece(`shell ${x(s)}`, s);
        return { ...other, crosses: crossesWall(other.points, walls) };
      }),
  };
  return {
    ...lists,
    body,
    mesh,
    newlyLoose: newlyLoose(body),
    walls,
    topShells,
    pieces: Object.values(lists).flat(),
    headless: vertices(stripMesh(headless, G.Upper)),
  };
}

/** How many of each piece a mesh holds: arm shells left then right, and weapon
 * shells by seat. */
export function pieceCounts(intact: IIntactC1): {
  antenna: number;
  tops: number;
  pelvis: number;
  others: number;
  crossing: number;
  arms: number[];
  weapons: Record<string, number>;
} {
  const weapons: Record<string, number> = {};
  for (const { label } of intact.weapons)
    weapons[label] = (weapons[label] ?? 0) + 1;
  return {
    antenna: intact.antenna.length,
    tops: intact.tops.length,
    pelvis: intact.pelvis.length,
    others: intact.others.length,
    crossing: intact.others.filter((p) => p.crosses).length,
    arms: BODY_SIDES.map(
      ({ name }) => intact.arms.filter((p) => p.label.startsWith(name)).length,
    ),
    weapons,
  };
}

/** The most a hip top's volume may change when it stays. A cut may split its
 * faces where they cross the wall, which only rounds the new corners. */
const VOLUME_SLACK = 1e-6;

/** Everything wrong with the intact body after this loss. */
export function torsoLossFaults(
  intact: IIntactBody,
  { after, omitted }: Pick<ISectionLoss, 'after' | 'omitted'>,
): string[] {
  const faults: string[] = [];
  const lower = (mesh: Mesh) => mesh.filter((s) => s.group === G.Lower);
  const was = lower(intact.body);
  const now = lower(after);
  // A cut hands an untouched surface on as it was, and then no gap is new.
  const untouched =
    now.length === was.length && now.every((s, i) => s === was[i]);
  for (const group of untouched ? [G.Upper] : [G.Upper, G.Lower]) {
    const open = newGaps(intact.body, after, group).length;
    if (open) faults.push(`${group}: ${open} open edges`);
  }
  const loose = intact.newlyLoose(after).length;
  if (loose) faults.push(`${loose} loose pieces`);

  const damaged = stripMesh(after, G.Upper);
  const left = vertices(damaged);
  const lost = (piece: IPiece) =>
    piece.section !== undefined && omitted.includes(piece.section);
  const headGone = omitted.includes(S.HEAD);
  const gone = BODY_SIDES.filter(({ torso }) => omitted.includes(torso));
  // The corners a shell across the walls still owes after this loss.
  const owed = (point: string) =>
    (!headGone || intact.headless.has(point)) &&
    gone.every(({ name, sign }) => sign * xOf(point) < intact.walls[name]);
  const bad = new Set<string>();
  for (const piece of intact.pieces) {
    const points = [...piece.points];
    const found = stateIn(left, piece.crosses ? points.filter(owed) : points);
    // A lost piece leaves whole: no stub stays behind.
    if (found !== (lost(piece) ? 'gone' : 'whole'))
      bad.add(`${piece.label}: ${found}`);
  }

  // The hip tops that stay may stand beyond a wall, and nothing else may. A
  // notch in the middle of a face leaves every corner, and the walls it adds can
  // make up for the surface it takes, so compare the volumes.
  const rest = new Set(damaged.shells);
  for (const top of intact.tops.filter((t) => !lost(t))) {
    const shells = [...rest].filter((s) =>
      [...vertices(damaged, s.triangles)].some((v) => top.points.has(v)),
    );
    shells.forEach((s) => rest.delete(s));
    const change =
      volumeOf(
        damaged,
        shells.flatMap((s) => s.triangles),
      ) - top.volume;
    if (Math.abs(change) > VOLUME_SLACK)
      faults.push(`${top.label}: volume changed by ${change.toPrecision(3)}`);
  }
  const { positions: p, indices } = damaged;
  const others = [...rest].flatMap((s) => s.triangles);
  for (const { name, sign } of gone) {
    const limit = intact.walls[name] + 1e-3;
    const past = others.filter((t) =>
      [0, 1, 2].some((j) => sign * p[3 * indices[3 * t + j]] > limit),
    ).length;
    if (past) faults.push(`${name}: ${past} triangles beyond the wall`);
  }
  return [...faults, ...bad];
}

/** The same cuts with the side-torso walls moved out to |x| = `wall`. The
 * sloped cuts keep their planes and only start at the new wall. */
export function withWalls(
  cuts: readonly ISectionCut[],
  wall: number,
): ISectionCut[] {
  return cuts.map((cut) => {
    const sign = BODY_SIDES.find((side) => side.torso === cut.section)?.sign;
    if (!sign || cut.mode !== SectionCutMode.CLIP_AND_CAP || !cut.bounds)
      return cut;
    const move = sign * (wall - WALL);
    const { point, normal } = cut.plane;
    const { lo, hi } = cut.bounds;
    return {
      ...cut,
      plane: {
        normal,
        point: normal[2] === 0 ? [point[0] + move, point[1], point[2]] : point,
      },
      bounds:
        sign < 0
          ? { lo, hi: [hi[0] + move, hi[1], hi[2]] }
          : { lo: [lo[0] + move, lo[1], lo[2]], hi },
    };
  });
}

/** How far a side's sloped cut is from the hip top it must keep and from the
 * hull under the wall floor that it must take. Negative is the wrong side. */
export interface ISlopeRoom {
  readonly side: string;
  readonly hip: number;
  readonly hull: number;
  /** How far the hip top stays inside the ends of the cut's box, in y. */
  readonly ends: number;
}

export function slopedCutRoom(
  { mesh, topShells }: Pick<IIntactC1, 'mesh' | 'topShells'>,
  cuts: readonly ISectionCut[],
): (ISlopeRoom | { readonly side: string })[] {
  const corner = (i: number) =>
    new Vector3().fromArray(mesh.positions, 3 * mesh.indices[i]);
  return BODY_SIDES.map(({ name, sign, torso }) => {
    const cut = cuts.find(
      (c) =>
        c.section === torso &&
        c.plane.normal[0] !== 0 &&
        c.plane.normal[2] !== 0,
    );
    if (!cut?.bounds) return { side: name };
    const { lo, hi } = cut.bounds;
    const wall = sign < 0 ? hi[0] : lo[0];
    const point = new Vector3(...cut.plane.point);
    const normal = new Vector3(...cut.plane.normal).normalize();
    const above = (p: Vector3) => normal.dot(p.clone().sub(point));
    // Outside the wall, between the box ends and under the wall floor.
    const region = [
      (p: Vector3) => sign * p.x - sign * wall,
      (p: Vector3) => p.y - lo[1],
      (p: Vector3) => hi[1] - p.y,
      (p: Vector3) => hi[2] - 1e-3 - p.z,
    ];
    const hips = topShells.filter((s) => sideOf(s) === sign);
    const hipTriangles = new Set(hips.flatMap((s) => s.triangles));
    let hip = Infinity;
    let hull = Infinity;
    for (let t = 0; t < mesh.indices.length / 3; t += 1) {
      const clipped = region.reduce(
        (polygon, side) => clipToHalfPlane(polygon, side),
        [0, 1, 2].map((i) => corner(3 * t + i)),
      );
      for (const p of clipped)
        if (hipTriangles.has(t)) hip = Math.min(hip, -above(p));
        else hull = Math.min(hull, above(p));
    }
    const ends = Math.min(
      ...hips.flatMap((s) => [s.lo[1] - lo[1], hi[1] - s.hi[1]]),
    );
    return { side: name, hip, hull, ends };
  });
}

/** The reviewed right line has about 0.015 of room, the left about 0.06. */
const SLOPE_ROOM = 0.01;
const WHY_SO_SMALL =
  "one table serves both levels, and the studio print's hull comes within " +
  "0.056 of the board print's right hip, so no cut without a shelf has more " +
  'than 0.028 of room on each';

export function slopedCutFaults(
  intact: Pick<IIntactC1, 'mesh' | 'topShells'>,
  cuts: readonly ISectionCut[],
  side: string,
): string[] {
  const rooms = slopedCutRoom(intact, cuts).filter((r) => r.side === side);
  if (!rooms.length) return [`${side}: no such side`];
  return rooms.flatMap((room) => {
    if (!('hip' in room)) return [`${room.side}: no sloped cut beside the hip`];
    if (!Number.isFinite(room.hip))
      return [`${room.side}: no hip top under the sloped cut`];
    if (!Number.isFinite(room.hull))
      return [`${room.side}: no hull under the sloped cut`];
    return (
      [
        ['from the hip top it must keep', room.hip],
        ['from the hull it must take', room.hull],
        ['inside the end of the box that holds the hip top', room.ends],
      ] as const
    )
      .filter(([, value]) => value < SLOPE_ROOM)
      .map(
        ([what, value]) =>
          `${room.side}: the sloped cut is ${value.toFixed(3)} ${what}, ` +
          `under ${SLOPE_ROOM}. The room is small because ${WHY_SO_SMALL}.`,
      );
  });
}
