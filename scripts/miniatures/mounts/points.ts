/**
 * Connection points measured per body, one committed file per mech in
 * `points/<body>.json`: extra seats, and corrected positions of ordinary
 * seats. A file applies only to the body surfaces it was measured on.
 * @spec docs/miniature-weapon-mounts.md
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type {
  IChassisHardpointTable,
  IHardpoint,
  ISeatAnchor,
  ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  artistReach,
  isShallow,
} from '@/components/gameplay/miniatureAssets/weaponSize';
import { isCabLaserLayout } from '@/components/gameplay/miniatureHierarchy/cabLaserLayout';
import {
  IDENTITY_FRAME,
  type FrameVec3,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { isFiniteVec3 } from '@/components/gameplay/miniatureHierarchy/hardpointGeometry';
import {
  ChassisSource,
  HEEL_INSET,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  effectiveSection,
  type SectionId,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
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
  'splitWith',
  'supportMaterial',
] as const;
/** What an extra seat is made of; anything else was never measured. */
const EXTRA_KEYS = [
  'id',
  'section',
  'location',
  'facing',
  'group',
  'anchor',
  'extraPoint',
  'saddle',
  'supportMaterial',
  'existing',
  'origins',
] as const;
/** Stated for a seat of the body without moving it. */
const ADDED = 'launcherFace';
const NEAR = 0.02;

type Origins = NonNullable<ISeatAnchor['origins']>;

export interface ISeatPoint extends Omit<
  IHardpoint,
  'moved' | 'anchor' | 'section'
> {
  readonly anchor: ISeatAnchor;
  /** Only a moved seat may name another section than the body gives it. */
  readonly section?: SectionId;
  /** True on a seat the body already has. */
  readonly existing?: boolean;
  readonly origins?: Origins;
  readonly moved?: { readonly from: readonly number[]; readonly why: string };
}

export interface IPointsFile {
  readonly body: string;
  readonly surfaceHash: Readonly<Partial<Record<MountLevel, string>>>;
  readonly seats: readonly ISeatPoint[];
  /** Replace the twin brackets of a prepared seat with a single gun at this
   * seat-local offset. Its partner uses an extra point of the same facing. */
  readonly splitPairs?: Readonly<Record<string, FrameVec3>>;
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
    supportMaterial: point.supportMaterial,
    splitWith: point.splitWith,
    weaponLayouts,
  };
}

/** Throws unless the body has this section at this location. */
function checkSection(
  { sections }: IChassisHardpointTable,
  { location }: IHardpoint | ISeatPoint,
  section: SectionId | undefined,
  where: string,
): void {
  if (
    !section ||
    !sections.includes(section) ||
    effectiveSection(section, location) !== section
  )
    throw Error(`${where}section ${section} is not one of ${location}`);
}

function moveSeat(
  table: IChassisHardpointTable,
  body: IHardpoint,
  point: ISeatPoint,
  level: MountLevel | undefined,
  where: string,
): IHardpoint {
  const { launcherFace } = point;
  const seat = launcherFace ? { ...body, launcherFace } : body;
  if (seat.anchor.kind !== 'seat') throw Error(where + 'has no seat anchor');
  if (point.anchor.seatId !== point.id)
    throw Error(where + 'its anchor names another seat');
  if (
    point.moved &&
    (typeof point.moved.why !== 'string' || !point.moved.why.trim())
  )
    throw Error(where + 'is moved without a "why"');
  const { section = seat.section } = point;
  if (point.moved && section !== seat.section)
    checkSection(table, seat, section, where);
  for (const [key, value] of Object.entries({ ...point, section })) {
    if (['anchor', 'existing', 'origins', 'moved', ADDED].includes(key))
      continue;
    if (point.moved && key === 'section') continue;
    if (point.moved && (FITTED as readonly string[]).includes(key)) continue;
    if (!isDeepStrictEqual(value, seat[key as keyof IHardpoint]))
      throw Error(where + key + ' differs from the seat of the body');
  }
  const { rest } = seat.anchor;
  const next = point.anchor.rest;
  const origin = (level && point.origins?.[level]) || next.origin;
  const turned = !near(next.forward, rest.forward) || !near(next.up, rest.up);
  if (!point.moved) {
    // The file's frame is the studio seat's and a board seat lies a little
    // elsewhere: compare only with a board origin the file gives.
    if (level === 'board' && !point.origins?.board) return seat;
    if (turned || !near(origin, rest.origin))
      throw Error(where + 'is in another place without "moved"');
    return seat;
  }
  // `from` names the studio seat; the board seat lies a little elsewhere.
  if (level !== 'board' && !near(point.moved.from, rest.origin))
    throw Error(
      `${where}moved from ${point.moved.from.join(', ')}, but the seat is at ${rest.origin.join(', ')}`,
    );
  const merged: IHardpoint = {
    ...seat,
    section,
    ...fittedAfterMove({ ...seat, anchor: seat.anchor }, point),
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
      seats.set(point.id, moveSeat(table, seat, point, level, where));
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
    checkSection(table, point, point.section, where);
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
  // A reviewed pair normally wins over every extra point. Only retire a
  // bracket where both identical guns now have measured places of their own.
  for (const [id, origin] of Object.entries(file.splitPairs ?? {})) {
    const seat = seats.get(id);
    const where = `${file.body} seat ${id}: `;
    if (!isFiniteVec3(origin)) throw Error(where + 'invalid split origin');
    if (
      table.source !== ChassisSource.PREPARED_BODY ||
      seat?.podFace ||
      !seat?.weaponLayouts?.some((l) => l.slots.length > 1)
    )
      throw Error(where + 'expected a prepared pair');
    if (
      !file.seats.some(
        (p) =>
          p.extraPoint &&
          p.location === seat.location &&
          p.facing === seat.facing,
      )
    )
      throw Error(where + 'missing extra point for the second gun');
    const weaponLayouts = seat.weaponLayouts.map((layout) => {
      const { slots } = layout;
      if (slots.length === 1) return layout;
      if (
        slots.length !== 2 ||
        slots[0].style !== slots[1].style ||
        slots.some((s) => s.plate)
      )
        throw Error(where + 'expected a pair of identical guns');
      return {
        slots: [
          { style: slots[0].style, frame: { ...IDENTITY_FRAME, origin } },
        ],
      };
    });
    seats.set(id, { ...seat, weaponLayouts });
  }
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

/** The section a move left for another one, if it did. */
function sectionChange(was: IHardpoint, { section }: IHardpoint): string {
  return section === was.section ? '' : `; from ${was.section} to ${section}`;
}

/** Seats a table holds somewhere else than the body was fitted. */
export function movedSeats(table: IChassisHardpointTable): string[] {
  const at = (v: readonly number[]) => v.map((x) => x.toFixed(2)).join(', ');
  return table.hardpoints.flatMap((seat) =>
    seat.moved && seat.anchor.kind === 'seat'
      ? [
          `${table.chassisId} ${seat.id}: moved from ${at(seat.moved.from)} to ${at(seat.anchor.rest.origin)}` +
            sectionChange(seat.moved.was, seat) +
            measurements(seat.moved.was, seat),
        ]
      : [],
  );
}
