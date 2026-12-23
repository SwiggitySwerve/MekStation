/**
 * Connection points measured per body, one committed file per mech in
 * `points/<body>.json`: extra seats, corrected positions of ordinary seats,
 * and measured limits and muzzles. A file applies only to the body surfaces it
 * was measured on.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type {
  IChassisHardpointTable,
  ICrowding,
  IHardpoint,
  ISeatAnchor,
  ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  artistReach,
  isShallow,
} from '@/components/gameplay/miniatureAssets/weaponSize';
import { isCabLaserLayout } from '@/components/gameplay/miniatureHierarchy/cabLaserLayout';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { layoutKey } from '@/components/gameplay/miniatureHierarchy/weaponLayouts';

export const POINTS_DIR = join(__dirname, 'points');

/** Seat fields fitted at one place. A points file may state them anew for a
 * moved seat; `fittedAfterMove` says which of the old ones come along. */
const FITTED = [
  'barrelFit',
  'podFace',
  'collarFront',
  'emptyCover',
  'saddle',
  'coverPlate',
  'muzzle',
  'heelDepth',
  'coveredLengths',
  'lensLengths',
  'weaponLayouts',
] as const;
/** What a file may state of a seat which keeps its place: the muzzle of a
 * flush lens and the sizes above which the seat is crowded. */
const STATED = ['muzzle', 'crowded'] as const;
/** What an extra seat is made of; anything else was never measured. */
const EXTRA_KEYS = [
  'id',
  'section',
  'location',
  'facing',
  'group',
  'anchor',
  'extraPoint',
  'existing',
  'origins',
] as const;
const NEAR = 0.02;

type Origins = NonNullable<ISeatAnchor['origins']>;

/** A limit as a points file writes it. The surface hash does not cover where
 * the fitting puts the partner, so a limit of two seats says so itself. */
export interface IPointLimit extends ICrowding {
  /** Where the seat of `with` stood, at studio level. */
  readonly at?: readonly number[];
}

export interface ISeatPoint extends Omit<
  IHardpoint,
  'moved' | 'anchor' | 'crowded'
> {
  readonly crowded?: readonly IPointLimit[];
  readonly anchor: ISeatAnchor;
  /** True on a seat the body already has. */
  readonly existing?: boolean;
  readonly origins?: Origins;
  readonly moved?: { readonly from: readonly number[]; readonly why: string };
}

export interface IPointsFile {
  readonly body: string;
  readonly surfaceHash: Readonly<Partial<Record<MountLevel, string>>>;
  readonly seats: readonly ISeatPoint[];
}

export function readPointsFile(
  body: string,
  directory = POINTS_DIR,
): IPointsFile | undefined {
  const file = join(directory, body + '.json');
  if (!existsSync(file)) return;
  return JSON.parse(readFileSync(file, 'utf8')) as IPointsFile;
}

const near = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= NEAR);

/** Throws when the file was measured on other surfaces than these. */
export function checkPointsSurface(
  file: IPointsFile,
  body: string,
  hashes: Readonly<Partial<Record<MountLevel, string>>>,
): void {
  if (file.body !== body)
    throw Error(`Points file of ${file.body} used on ${body}`);
  for (const [level, hash] of Object.entries(hashes))
    if (file.surfaceHash?.[level as MountLevel] !== hash)
      throw Error(
        `Stale points file for ${body}: the ${level} surface is ${hash}, so measure ${file.seats.map((s) => s.id).join(', ')} again`,
      );
}

/** Whether a seat has a flush lens which stays one with this muzzle. */
export function isLensMuzzle(seat: IHardpoint, muzzle: number): boolean {
  const fit = seat.barrelFit;
  if (!fit || seat.anchor.kind !== 'seat') return false;
  const front = muzzle / seat.anchor.rest.scale;
  return isShallow(fit) && isShallow({ ...fit, front });
}

/** The limits of a point as a table holds them. */
const limitsOf = (point: ISeatPoint): IHardpoint['crowded'] =>
  point.crowded?.map(({ at: _, ...limit }) => limit);

/** Throws when a limit of two seats was measured with its partner elsewhere.
 * Only the studio level is compared, where limits are stated. */
function checkPartners(
  seats: ReadonlyMap<string, IHardpoint>,
  point: ISeatPoint,
  where: string,
): void {
  for (const { with: id, at } of point.crowded ?? []) {
    if (id === undefined) continue;
    const limit = where + `its limit with ${id} `;
    if (!at) throw Error(limit + 'does not say where that seat stood ("at")');
    const anchor = seats.get(id)?.anchor;
    if (anchor?.kind !== 'seat' || !near(anchor.rest.origin, at))
      throw Error(
        `${limit}was measured with that seat at ${at.join(', ')}, which it has left: measure the limit again`,
      );
  }
}

function leavesStub({ muzzle, barrelFit }: ISeatHardpoint): boolean {
  if (muzzle !== undefined || !barrelFit?.estimated) return false;
  return !isShallow(barrelFit);
}

/** The fitted fields of a moved seat. What the file states wins; otherwise
 * only what belongs to the seat wherever it stands comes along. */
function fittedAfterMove(
  seat: ISeatHardpoint,
  point: ISeatPoint,
): Partial<IHardpoint> {
  // A printed bay moves as one piece: face, cover and collar.
  const bay = seat.podFace;
  const podFace = point.podFace ?? bay;
  // Only a bracket for two or more guns is relative to the seat. A pose for
  // one gun would draw it beside or behind the new place.
  const brackets = seat.weaponLayouts?.filter((l) => l.slots.length > 1);
  const weaponLayouts =
    point.weaponLayouts ?? (brackets?.length ? brackets : undefined);
  let collarFront = point.collarFront;
  if (collarFront === undefined) {
    // The lip of a bay follows its face. The quad cab bracket is only
    // valid with its collar.
    if (bay && seat.collarFront === bay.front) collarFront = podFace?.front;
    else if (
      (bay && !point.podFace) ||
      isCabLaserLayout(weaponLayouts, HEEL_INSET)
    )
      collarFront = seat.collarFront;
  }
  // The artist's length follows the gun unless the file measured the new
  // place. Any gun style gives it: only a launcher has none. An estimated
  // stub stays behind with its length; a flush lens keeps its front.
  const muzzle =
    point.muzzle ??
    (point.barrelFit || leavesStub(seat)
      ? undefined
      : artistReach(seat, 'laser.s2'));
  return {
    barrelFit: point.barrelFit,
    podFace,
    collarFront,
    emptyCover: point.emptyCover ?? seat.emptyCover,
    saddle: point.saddle,
    coverPlate: point.coverPlate,
    muzzle,
    heelDepth: point.heelDepth,
    coveredLengths: point.coveredLengths,
    lensLengths: point.lensLengths,
    weaponLayouts,
  };
}

function moveSeat(
  seat: IHardpoint,
  point: ISeatPoint,
  level: MountLevel | undefined,
  where: string,
): IHardpoint {
  if (seat.anchor.kind !== 'seat') throw Error(where + 'has no seat anchor');
  if (point.anchor.seatId !== point.id)
    throw Error(where + 'its anchor names another seat');
  if (
    point.moved &&
    (typeof point.moved.why !== 'string' || !point.moved.why.trim())
  )
    throw Error(where + 'is moved without a "why"');
  for (const [key, value] of Object.entries(point)) {
    if (['anchor', 'existing', 'origins', 'moved'].includes(key)) continue;
    if (point.moved && (FITTED as readonly string[]).includes(key)) continue;
    if ((STATED as readonly string[]).includes(key)) continue;
    if (!isDeepStrictEqual(value, seat[key as keyof IHardpoint]))
      throw Error(where + key + ' differs from the seat of the body');
  }
  const { rest } = seat.anchor;
  const next = point.anchor.rest;
  const origin = (level && point.origins?.[level]) || next.origin;
  const turned = !near(next.forward, rest.forward) || !near(next.up, rest.up);
  if (!point.moved) {
    const { muzzle } = point;
    // Elsewhere the artist's length would be lost, to its twins too.
    if (
      level !== 'board' &&
      muzzle !== undefined &&
      muzzle !== seat.muzzle &&
      !isLensMuzzle(seat, muzzle)
    )
      throw Error(where + 'only a flush lens takes a new muzzle');
    const crowded = limitsOf(point);
    const stated = {
      ...(muzzle === undefined ? {} : { muzzle }),
      ...(crowded === undefined ? {} : { crowded }),
    };
    const kept = Object.keys(stated).length ? { ...seat, ...stated } : seat;
    // The file's frame is the studio seat's and a board seat lies a little
    // elsewhere: compare only with a board origin the file gives.
    if (level === 'board' && !point.origins?.board) return kept;
    if (turned || !near(origin, rest.origin))
      throw Error(where + 'is in another place without "moved"');
    return kept;
  }
  // `from` names the studio seat; the board seat lies a little elsewhere.
  if (level !== 'board' && !near(point.moved.from, rest.origin))
    throw Error(
      `${where}moved from ${point.moved.from.join(', ')}, but the seat is at ${rest.origin.join(', ')}`,
    );
  const merged: IHardpoint = {
    ...seat,
    ...fittedAfterMove({ ...seat, anchor: seat.anchor }, point),
    // A limit belongs to the place it was measured at.
    crowded: limitsOf(point),
    anchor: {
      ...seat.anchor,
      // Guns ignore the seat scale; covers and layouts keep their size.
      rest: {
        origin,
        forward: next.forward,
        up: next.up,
        scale: rest.scale,
      },
      ...(!level && point.origins ? { origins: point.origins } : {}),
    },
    moved: { from: rest.origin, why: point.moved.why, was: seat },
  };
  // A field the move drops is absent, not present and empty.
  return Object.fromEntries(
    Object.entries(merged).filter(([, value]) => value !== undefined),
  ) as unknown as IHardpoint;
}

/** The table with the file's extra seats and corrected positions. `level` is
 * set where each detail level has its own table. */
export function mergePoints<T extends IChassisHardpointTable>(
  table: T,
  file: IPointsFile,
  level?: MountLevel,
): T {
  const seats = new Map(table.hardpoints.map((seat) => [seat.id, seat]));
  const seen = new Set<string>();
  for (const point of file.seats) {
    const where = `${file.body} seat ${point.id}: `;
    if (seen.has(point.id)) throw Error(where + 'named twice');
    seen.add(point.id);
    const seat = seats.get(point.id);
    if (!point.extraPoint) {
      if (!seat) throw Error(where + 'the body has no such seat');
      seats.set(point.id, moveSeat(seat, point, level, where));
      continue;
    }
    if (seat) throw Error(where + 'an extra point needs a new id');
    const unknown = Object.keys(point).filter(
      (key) => !(EXTRA_KEYS as readonly string[]).includes(key),
    );
    if (unknown.length)
      throw Error(where + 'an extra point must not carry ' + unknown.join());
    if (point.anchor.rest.scale !== 1)
      throw Error(where + 'an extra point has scale 1');
    const origin = level && point.origins?.[level];
    const { existing: _, origins, ...extra } = point;
    seats.set(point.id, {
      ...(extra as IHardpoint),
      anchor: {
        ...point.anchor,
        rest: { ...point.anchor.rest, ...(origin ? { origin } : {}) },
        ...(!level && origins ? { origins } : {}),
      },
    });
  }
  // Once every seat stands where the file puts it.
  if (level !== 'board')
    for (const point of file.seats)
      checkPartners(seats, point, `${file.body} seat ${point.id}: `);
  return { ...table, hardpoints: [...seats.values()] };
}

/** The fitted fields of a seat by name, each layout by its guns. */
function fittings(seat: IHardpoint): Map<string, unknown> {
  return new Map<string, unknown>([
    ...FITTED.filter(
      (key) => key !== 'weaponLayouts' && seat[key] !== undefined,
    ).map((key) => [key, seat[key]] as const),
    ...(seat.weaponLayouts ?? []).map(
      (l) => ['layout ' + layoutKey(l.slots.map((s) => s.style)), l] as const,
    ),
  ]);
}

/** What a move did with each measurement of the old place. */
function measurements(was: IHardpoint, now: IHardpoint): string {
  const [old, next] = [fittings(was), fittings(now)];
  const names = Array.from(next.keys());
  const same = (name: string) =>
    isDeepStrictEqual(old.get(name), next.get(name));
  return Object.entries({
    dropped: Array.from(old.keys()).filter((name) => !next.has(name)),
    kept: names.filter(same),
    new: names.filter((name) => !same(name)),
  })
    .map(([word, list]) => (list.length ? `; ${word} ${list.join(', ')}` : ''))
    .join('');
}

/** Seats a table holds somewhere else than the body was fitted. */
export function movedSeats(table: IChassisHardpointTable): string[] {
  const at = (v: readonly number[]) => v.map((x) => x.toFixed(2)).join(', ');
  return table.hardpoints.flatMap((seat) =>
    seat.moved && seat.anchor.kind === 'seat'
      ? [
          `${table.chassisId} ${seat.id}: moved from ${at(seat.moved.from)} to ${at(seat.anchor.rest.origin)}` +
            measurements(seat.moved.was, seat),
        ]
      : [],
  );
}
