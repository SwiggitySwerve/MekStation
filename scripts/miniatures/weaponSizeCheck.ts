/**
 * The named weapon size check. Every stock variant must show each of its
 * exterior guns, one per connection point, at its table size. It reads the
 * committed prepared tables and, with `--candidates`, the records of a
 * gallery run; it needs no model files.
 *
 *   node --import tsx scripts/miniatures/weaponSizeCheck.ts
 *     [--candidates <dir>] [--list <file>] [--hanging <file>]
 *     [--write-missing]
 *
 * The guns which have no point yet, and the points which hold a reviewed
 * pair, are named one by one in `mounts/missingStockGuns.json`. The check
 * fails on a gap which is not in that list and on a listed one which is gone.
 * A gun of a gallery run whose back stands in the air is held to its own list
 * (see hangingGuns). `--write-missing` writes both lists anew for the bodies
 * of the run, and stops where a gallery run left out some of their variants.
 * A wrong size can never be listed.
 *
 * A launcher in a printed bay keeps the bay, so only its tubes are measured.
 * Hand fits and the artist's cut-out guns are not replayed here.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type {
  IChassisHardpointTable,
  ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import {
  crowdingLimits,
  isCrowded,
} from '@/components/gameplay/miniatureAssets/crowdedSeats';
import {
  lengthGiver,
  placedSizing,
} from '@/components/gameplay/miniatureAssets/loadoutSizing';
import {
  customMountSeats,
  seatHardware,
  takesOnlyPose,
} from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { CELL_END_RADIUS } from '@/components/gameplay/miniatureAssets/weapons/rackCells';
import {
  artistReach,
  gunExtents,
  gunFactors,
  SIZE_TOLERANCE as TOLERANCE,
  type IGunSizing,
} from '@/components/gameplay/miniatureAssets/weaponSize';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { weaponLayout } from '@/components/gameplay/miniatureHierarchy/weaponLayouts';
import {
  MechPartMaterial as M,
  type MechPartGroup,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IGalleryRoster } from './gallery/rosters';

import { CONTACT_KINDS, StockGapKind } from './gallery/fittingIssues';
import { stripMesh } from './gallery/stripMesh';
import {
  formatHangingList,
  HANGING_LIST,
  hangingReport,
  readHangingList,
  type HangingLevels,
} from './hangingGuns';
import { movedSeats } from './mounts/points';

export { StockGapKind };

export const MISSING_LIST = join(__dirname, 'mounts/missingStockGuns.json');

/** One entry of the list of stock guns without a point of their own. */
export interface IStockGap {
  readonly body: string;
  readonly variant: string;
  readonly gun: string;
  readonly location: string;
  readonly kind: StockGapKind;
}

export interface ISizedVariant {
  readonly variant: string;
  readonly table: IChassisHardpointTable;
  /** Where the board level has its own table, as a gallery record does. */
  readonly boardTable?: IChassisHardpointTable;
  readonly loadout: readonly IMiniatureMount[];
  readonly tonnage: number;
  /** Stock weapons the roster cannot put into the loadout or draw. */
  readonly withheld?: readonly IMiniatureMount[];
  /** What the gallery's own check of the drawn variant found at each level.
   * It alone sees guns that run into something. */
  readonly issues?: Readonly<Partial<Record<MountLevel, readonly string[]>>>;
  /** The guns a hand fit holds, by instance. This check cannot replay the
   * fit, so only the gallery knows whether one of them lacks a place. */
  readonly handFitted?: readonly string[];
}

export interface IStockRow extends ISizedVariant {
  readonly stockId: string;
  /** The guns whose back stands in the air, as the gallery measured them. */
  readonly hanging?: HangingLevels;
}

interface IFault {
  readonly gap: Pick<IStockGap, 'gun' | 'location' | 'kind'>;
  readonly text: string;
}

export function withheldMounts(
  { unresolved, warnings }: Pick<IGalleryRoster, 'unresolved' | 'warnings'>,
  mounts: readonly IMiniatureMount[],
): IMiniatureMount[] {
  const ids = new Set(unresolved);
  for (const warning of warnings)
    if (warning.startsWith('missing-style:'))
      ids.add(warning.slice(warning.indexOf(':') + 1));
  return mounts.filter((m) => ids.has(m.instanceId));
}

/** The diameters of a drawn launcher's tubes, from their dark round ends. */
function tubeEnds(
  surfaces: readonly IMiniatureSurface[],
  group: MechPartGroup,
): number[] {
  const mesh = stripMesh(
    surfaces.filter((s) => s.material === M.Frame),
    group,
  );
  return mesh.shells.flatMap(({ triangles, lo, hi }) => {
    const [x, z] = [(lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2];
    const [width, height] = [hi[0] - lo[0], hi[2] - lo[2]];
    const round =
      Math.abs(width / height - 1) <= TOLERANCE &&
      triangles.every((t) =>
        [0, 1, 2].every((corner) => {
          const at = mesh.indices[t * 3 + corner] * 3;
          return (
            Math.hypot(mesh.positions[at] - x, mesh.positions[at + 2] - z) <=
            (height / 2) * (1 + TOLERANCE)
          );
        }),
      );
    return round ? [height / CELL_END_RADIUS] : [];
  });
}

/** The seat without the two fittings which only bend the inside of a tube,
 * so that its end stays a disc to measure. */
function straight(seat: ISeatHardpoint): ISeatHardpoint {
  const { podFace } = seat;
  if (!podFace?.profile) return seat;
  const { boreSlope: _, centerSeam: __, ...profile } = podFace.profile;
  return { ...seat, podFace: { ...podFace, profile } };
}

/** What is wrong with the guns on one seat as drawn, in their own axes. The
 * size to expect comes from the rule and from the seat of the table, never
 * from the caller who drew them. */
function wrongSizes(
  seat: ISeatHardpoint,
  styles: readonly ModuleStyle[],
  level: MountLevel,
  drawnWith: IGunSizing,
  printed: ISeatHardpoint,
  sizing: IGunSizing,
): { style: ModuleStyle; text: string }[] {
  const single = styles.length === 1;
  const bracket = takesOnlyPose(seat, styles)
    ? undefined
    : weaponLayout(seat.weaponLayouts, styles);
  const hardware = seatHardware(straight(seat), styles, level, drawnWith);
  return hardware.weapons.flatMap((weapon, i) => {
    const style = styles[i];
    const frame = hardware.slotFrames?.[i] ?? seat.anchor.rest;
    const local = transformByFrame(weapon, invertFrame({ ...frame, scale: 1 }));
    // A printed bay is body armour; only its tubes are sized.
    const bay =
      isLauncherStyle(style) &&
      (bracket ? !!bracket.slots[i].plate : !!seat.podFace);
    if (bay) {
      const { mouth } = gunFactors(style, sizing);
      if (mouth === undefined) return [];
      const ends = tubeEnds(local, seat.group);
      const right = ends.filter((d) => Math.abs(d / mouth - 1) <= TOLERANCE);
      const openings = launcherOpenings(style);
      if (right.length >= openings) return [];
      const largest = Math.max(0, ...ends).toFixed(2);
      return [
        {
          style,
          text: `tube openings of ${mouth.toFixed(2)}: ${right.length} instead of ${openings}, the largest drawn is ${largest}`,
        },
      ];
    }
    const { lo, hi } = groupBounds(local, seat.group);
    const table = gunExtents(style, level, sizing);
    // A gun as long as its twin has that length where it stands.
    const reach =
      single && sizing.twinReach === undefined
        ? artistReach(printed, style)
        : undefined;
    const sizes: [string, number, number][] = [
      ['width', hi[0] - lo[0], table.width],
      ['height', hi[2] - lo[2], table.height],
      reach === undefined
        ? ['length', hi[1] - lo[1], table.length]
        : // The muzzle, measured from the seat the frame may have left.
          ['muzzle', hi[1] + along(seat, frame.origin), reach],
    ];
    return sizes
      .filter(([, drawn, wanted]) => Math.abs(drawn / wanted - 1) > TOLERANCE)
      .map(([axis, drawn, wanted]) => ({
        style,
        text: `${axis} ${drawn.toFixed(2)} instead of ${wanted.toFixed(2)}`,
      }));
  });
}

/** Distance of a point in front of the seat origin. */
function along(seat: ISeatHardpoint, point: readonly number[]): number {
  const { origin, forward } = seat.anchor.rest;
  return point.reduce((sum, v, i) => sum + (v - origin[i]) * forward[i], 0);
}

/** One stock variant at both detail levels: the guns without a point of
 * their own, each once, and what is wrong beyond that, such as a size. */
function inspect({
  variant,
  table: studio,
  boardTable,
  loadout,
  tonnage,
  withheld = [],
  issues,
  handFitted = [],
}: ISizedVariant): { faults: IFault[]; wrong: string[] } {
  const faults = new Map<string, IFault>();
  const wrong = new Set<string>();
  const named = new Map(loadout.map((m) => [m.instanceId, m]));
  const name = (id: string) => named.get(id)?.name ?? id;
  const place = (mount: IMiniatureMount) => mount.location ?? 'no location';
  const fault = (
    key: string,
    kind: StockGapKind,
    gun: string,
    location: string,
    text: string,
  ) =>
    faults.set(kind + key, {
      gap: { gun, location, kind },
      text: `${variant}: ${text}`,
    });
  for (const mount of withheld)
    fault(
      mount.instanceId,
      StockGapKind.Withheld,
      mount.name,
      place(mount),
      `the roster cannot draw ${mount.name} (${place(mount)})`,
    );
  const guns = loadout.filter((m) => weaponModuleStyle(m));
  /** The seat whose barrel gives a gun its length at the first level. */
  const givers = new Map<string, string>();
  for (const level of LEVELS) {
    const table = (level === MountLevel.Board && boardTable) || studio;
    const found = issues?.[level] ?? [];
    const drawn = new Map<
      string,
      [ISeatHardpoint, ModuleStyle[], IGunSizing]
    >();
    const { placements } = assembleCustomMount(
      {
        assetId: table.chassisId,
        level,
        bodySurfaces: [],
        table,
        loadout,
        tonnage,
      },
      (seat, styles, at, size) => {
        drawn.set(seat.id, [seat, [...styles], size]);
        return seatHardware(seat, styles, at, size);
      },
    );
    // Compare with the loadout itself, not with what the assembler admits.
    const placed = new Set(placements.map((p) => p.instanceId));
    for (const mount of guns)
      if (
        found.includes('missing:' + mount.instanceId) ||
        !(placed.has(mount.instanceId) || handFitted.includes(mount.instanceId))
      )
        fault(
          mount.instanceId,
          StockGapKind.Missing,
          mount.name,
          place(mount),
          `left off ${mount.name} (${place(mount)})`,
        );
    const onSeat = (seatId: string) =>
      placements
        .filter((p) => p.hardpointId === seatId)
        .map((p) => p.instanceId);
    for (const issue of found) {
      const missing = StockGapKind.Missing + ':';
      if (issue.startsWith(missing)) {
        // A gun the unit data no longer has means an old record.
        if (!guns.some((m) => missing + m.instanceId === issue))
          wrong.add(`${variant}: ${issue} at ${level} names no stock gun`);
        continue;
      }
      const kind = CONTACT_KINDS.find((k) => issue.startsWith(k + ':'));
      if (!kind) {
        // A gun that floats, for one, is a fault which no list excuses.
        wrong.add(`${variant}: ${issue} at ${level}`);
        continue;
      }
      // `collision:<seat>[<gun>]/<seat>[plate<n>]`, `twist:<seat>@<steps>`
      const at = issue.slice(kind.length + 1).split('/');
      const parts = at.map((part) => {
        const [, seatId, index] =
          /^(.*?)(?:\[(\d+)\]|\[plate\d+\]|@-?\d+)?$/.exec(part)!;
        const ids = onSeat(seatId);
        const own = index === undefined ? ids : ids.slice(+index, +index + 1);
        return {
          key: own.join() || seatId,
          gun: own.map(name).join(' + ') || seatId,
          // A tool or a printed part has no location of its own.
          location: drawn.get(seatId)?.[0].location,
        };
      });
      const gun = parts.map((p) => p.gun).join(' + ');
      const places = Array.from(
        new Set(parts.flatMap((p) => p.location ?? [])),
      );
      fault(
        // The seats may differ between the levels; the guns are the same.
        parts
          .map((p) => p.key)
          .sort()
          .join('/'),
        kind,
        gun,
        places.join(' + '),
        `${kind} of ${gun} (${at.join(', ')})`,
      );
    }
    const seats = customMountSeats(table);
    const rule = { tonnage, chassisId: table.chassisId };
    for (const { instanceId, hardpointId } of placements) {
      const from =
        lengthGiver(
          seats.find((s) => s.id === hardpointId)!,
          seats,
          placements,
        ) ?? 'the table';
      const first = givers.get(instanceId) ?? from;
      givers.set(instanceId, first);
      if (first !== from)
        wrong.add(
          `${variant}: length of ${name(instanceId)} on ${hardpointId} comes from ${first} at ${LEVELS[0]} and from ${from} at ${level}`,
        );
    }
    const sizingAt = placedSizing(seats, placements, rule);
    for (const [seatId, [seat, styles, size]] of drawn) {
      if (styles.length > 1) {
        const ids = onSeat(seatId);
        const each = ids.map(
          (id) => `${name(id)} (${named.get(id)?.location})`,
        );
        fault(
          ids.join(),
          StockGapKind.Shared,
          ids.map(name).sort().join(' + '),
          seat.location,
          `two guns on one point ${seatId}: ${each.join(', ')}`,
        );
      }
      if (!styles.length) continue;
      const own = seats.find((s) => s.id === seatId)!;
      const off = wrongSizes(seat, styles, level, size, own, sizingAt(own));
      for (const { style, text } of off)
        wrong.add(
          `${variant}: size of ${style} on ${seatId} at ${level}: ${text}`,
        );
    }
  }
  return { faults: Array.from(faults.values()), wrong: Array.from(wrong) };
}

/** Every failure of one stock variant, at both detail levels, with no list. */
export function weaponSizeFailures(row: ISizedVariant): string[] {
  const { faults, wrong } = inspect(row);
  return Array.from(new Set([...faults.map((f) => f.text), ...wrong]));
}

/** What makes two entries of the list the same entry. */
export const gapKey = ({ body, variant, location, gun, kind }: IStockGap) =>
  JSON.stringify([body, variant, location, gun, kind]);

/** The list as it is committed: body, variant, then one line per gun. */
export type MissingList = Readonly<
  Record<string, Readonly<Record<string, readonly string[]>>>
>;

export function readMissingList(list: MissingList): IStockGap[] {
  return Object.entries(list).flatMap(([body, variants]) =>
    Object.entries(variants).flatMap(([variant, lines]) =>
      lines.map((line) => {
        const [, kind, gun, location] = /^([a-z]+): (.+) \((.+?)\)$/.exec(
          line,
        )!;
        return { body, variant, gun, location, kind: kind as StockGapKind };
      }),
    ),
  );
}

/** Why these bodies may not go into a pack the game assembles mechs from: a
 * stock gun would be left off or stand in something. A reviewed pair on one
 * point is drawn whole, so it does not count. */
export function packGapErrors(
  bodies: readonly string[],
  listed: readonly IStockGap[],
): string[] {
  return bodies.flatMap((body) => {
    const gaps = listed.filter(
      (gap) => gap.body === body && gap.kind !== StockGapKind.Shared,
    );
    return gaps.length
      ? [
          `${body} has ${gaps.length} stock guns without a good place: ` +
            gaps
              .map((g) => `${g.variant} ${g.kind} ${g.gun} (${g.location})`)
              .join('; '),
        ]
      : [];
  });
}

/** One order whatever order the gaps were found in, laid out as the
 * formatter leaves it: an array stays on its line while it fits. */
export function formatMissingList(gaps: readonly IStockGap[]): string {
  const list: Record<string, Record<string, string[]>> = {};
  for (const { body, variant, gun, location, kind } of [...gaps].sort((a, b) =>
    gapKey(a) < gapKey(b) ? -1 : 1,
  ))
    ((list[body] ??= {})[variant] ??= []).push(`${kind}: ${gun} (${location})`);
  return (
    JSON.stringify(list, null, 2).replace(
      /^    ("[^"]+": )\[\n([^\]]+)\n    \](,?)$/gm,
      (whole, key: string, lines: string, comma: string) => {
        const flat = lines.split('\n').map((line) => line.trim());
        const row = `    ${key}[${flat.join(' ')}]${comma}`;
        return row.length <= 80 ? row : whole;
      },
    ) + '\n'
  );
}

export interface IWeaponSizeReport {
  readonly failures: string[];
  /** Wrong sizes and other faults which no list excuses. They are among the
   * failures. */
  readonly wrong: string[];
  /** Every gap of the run, once per gun. */
  readonly found: IStockGap[];
}

/** The limits which no stock variant of their body meets when its guns stand
 * on the ordinary seats: they were measured for other guns or seats. */
function unmetLimits(rows: readonly IStockRow[]): string[] {
  const met = new Map<string, boolean>();
  for (const { table, loadout, tonnage } of rows) {
    const limits = crowdingLimits(customMountSeats(table));
    if (!limits.size) continue;
    const { chassisId } = table;
    const { placements } = assembleCustomMount({
      assetId: chassisId,
      level: MountLevel.Studio,
      bodySurfaces: [],
      table: {
        ...table,
        hardpoints: table.hardpoints.filter((seat) => !seat.extraPoint),
      },
      loadout,
      tonnage,
    });
    const gunOn = (seatId: string) => {
      const gun = placements.find((p) => p.hardpointId === seatId);
      return (
        gun && gunExtents(gun.style, MountLevel.Studio, { tonnage, chassisId })
      );
    };
    for (const [seatId, list] of limits)
      for (const limit of list) {
        const line = `${chassisId}: limit of ${seatId} ${limit.with ? 'with ' + limit.with : 'alone'}`;
        const a = gunOn(seatId);
        const b = limit.with ? gunOn(limit.with) : a;
        met.set(
          line,
          !!met.get(line) || (!!a && !!b && isCrowded(limit, a, b)),
        );
      }
  }
  return Array.from(met)
    .filter(([, found]) => !found)
    .map(([line]) => line + ' is met by no stock variant');
}

/** The gaps of a run against the list of the known ones, for its bodies. */
export function weaponSizeReport(
  rows: readonly IStockRow[],
  listed: readonly IStockGap[],
): IWeaponSizeReport {
  const wrong = new Set<string>();
  const found = new Map<
    string,
    { gap: IStockGap; count: number; text: string }
  >();
  for (const row of rows) {
    const result = inspect(row);
    for (const line of result.wrong) wrong.add(line);
    const own = new Map<string, number>();
    for (const fault of result.faults) {
      const gap = {
        body: row.table.chassisId,
        variant: row.stockId,
        ...fault.gap,
      };
      const key = gapKey(gap);
      const count = (own.get(key) ?? 0) + 1;
      own.set(key, count);
      // A variant given twice, released and as a candidate, counts once.
      if (count > (found.get(key)?.count ?? 0))
        found.set(key, { gap, count, text: fault.text });
    }
  }
  for (const line of unmetLimits(rows)) wrong.add(line);
  const bodies = new Set(rows.map((row) => row.table.chassisId));
  const wanted = new Map<string, { gap: IStockGap; count: number }>();
  for (const gap of listed) {
    if (!bodies.has(gap.body)) continue;
    const key = gapKey(gap);
    wanted.set(key, { gap, count: (wanted.get(key)?.count ?? 0) + 1 });
  }
  const unlisted = Array.from(found)
    .filter(([key, { count }]) => count > (wanted.get(key)?.count ?? 0))
    .map(([, { text }]) => text);
  const gone = Array.from(wanted)
    .filter(([key, { count }]) => count > (found.get(key)?.count ?? 0))
    .map(
      ([, { gap }]) =>
        `${gap.body} ${gap.variant}: listed as ${gap.kind} but is not: ${gap.gun} (${gap.location})`,
    );
  return {
    failures: [...wrong, ...unlisted, ...gone],
    wrong: Array.from(wrong),
    found: Array.from(found.values()).flatMap(({ gap, count }) =>
      Array<IStockGap>(count).fill(gap),
    ),
  };
}

/** Each seat which a table of the run holds somewhere else, once. */
export function movedLines(
  rows: readonly Pick<ISizedVariant, 'table' | 'boardTable'>[],
): string[] {
  const tables = rows.flatMap((r) => [r.table, r.boardTable ?? r.table]);
  return Array.from(new Set(tables.flatMap(movedSeats)));
}

/** What this check reads of a gallery record. It is stated here, because a
 * type taken from the gallery's builders would tie every caller to them. */
interface IGalleryRecord {
  readonly modelId: string;
  /** The mech in the manifest. A hand-made or old record may lack it. */
  readonly referenceId?: string;
  readonly tonnage: number;
  readonly levels: Readonly<
    Record<MountLevel, { readonly table: IChassisHardpointTable }>
  >;
  readonly variants: readonly IGalleryVariant[];
}

interface IGalleryVariant
  extends
    Pick<IGalleryRoster, 'unresolved' | 'warnings'>,
    Readonly<Record<MountLevel, readonly string[]>> {
  readonly stockId: string;
  readonly hanging: HangingLevels;
  readonly weapons: readonly Pick<
    IMiniatureMount & { readonly style: ModuleStyle },
    'instanceId' | 'location' | 'style'
  >[];
  readonly armLaunchers?: unknown;
  readonly forearmPods?: {
    readonly studio: { readonly seats: readonly { readonly location: L }[] };
  };
}

/** The arm launchers which a hand fit holds where the table has no seat. */
function handFitted(variant: IGalleryVariant): string[] {
  const arms = [
    ...(variant.armLaunchers ? [L.LEFT_ARM, L.RIGHT_ARM] : []),
    ...(variant.forearmPods?.studio.seats.map((s) => s.location) ?? []),
  ];
  return variant.weapons
    .filter(
      (w) => isLauncherStyle(w.style) && arms.some((l) => l === w.location),
    )
    .map((w) => w.instanceId);
}

/** The variants of one gallery record, without their loadouts. */
export const recordRows = (record: IGalleryRecord): RosterlessRow[] =>
  record.variants.map((variant) => {
    const { stockId, studio, board, hanging, unresolved, warnings } = variant;
    // Taken for a released body, an old record would pass unmeasured.
    if (!hanging)
      throw Error(`${record.modelId} was prepared before backs were measured`);
    return {
      variant: `${record.modelId} ${stockId}`,
      stockId,
      table: record.levels.studio.table,
      boardTable: record.levels.board.table,
      tonnage: record.tonnage,
      issues: { studio, board },
      hanging,
      handFitted: handFitted(variant),
      shown: { unresolved, warnings },
    };
  });

/** Why a gallery record does not stand for every variant of its mech. */
function partialRecord(
  { modelId, referenceId, variants }: IGalleryRecord,
  bodies: readonly {
    readonly referenceId: string;
    readonly variantIds: readonly string[];
  }[],
): string[] {
  if (!referenceId) return [`${modelId} was prepared for no mech`];
  const body = bodies.find((b) => b.referenceId === referenceId);
  if (!body)
    return [
      `${modelId} was prepared for ${referenceId}, which the manifest lacks`,
    ];
  const left = body.variantIds.filter(
    (id) => !variants.some(({ stockId }) => stockId === id),
  );
  return left.length ? [`${modelId} was prepared without ${left.join()}`] : [];
}

type RosterlessRow = Omit<IStockRow, 'loadout' | 'withheld'> & {
  /** What the gallery could not draw, after it fitted tools of the print. */
  readonly shown?: Pick<IGalleryRoster, 'unresolved' | 'warnings'>;
};

/** Adds each variant's guns, as its unit data states them. */
export async function withRosters(
  rows: readonly RosterlessRow[],
): Promise<IStockRow[]> {
  const [{ readGalleryRoster }, { stockMounts }] = await Promise.all([
    import('./gallery/rosters'),
    import('./mounts/checks'),
  ]);
  const stock: IStockRow[] = [];
  for (const { shown, ...row } of rows) {
    const roster = await readGalleryRoster(
      row.stockId,
      row.table.configuration,
    );
    stock.push({
      ...row,
      loadout: roster.loadout,
      withheld: withheldMounts(shown ?? roster, await stockMounts(row.stockId)),
    });
  }
  return stock;
}

export async function main(argv: readonly string[]): Promise<void> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      candidates: { type: 'string' },
      list: { type: 'string', default: MISSING_LIST },
      hanging: { type: 'string', default: HANGING_LIST },
      'write-missing': { type: 'boolean', default: false },
    },
  });
  const [{ PREPARED_HARDPOINTS }, { readBodyRecipes }, { checkedGalleryUnit }] =
    await Promise.all([
      import('@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry'),
      import('./mounts/bodies'),
      import('./mounts/hardpoints'),
    ]);
  const manifest = JSON.parse(
    readFileSync(
      join(__dirname, '../../public/miniatures/manifest.json'),
      'utf8',
    ),
  ) as {
    bodies: {
      referenceId: string;
      variantIds: string[];
      models: { id: string; designId?: string }[];
    }[];
  };
  const rows: RosterlessRow[] = [];
  for (const recipe of readBodyRecipes()) {
    const table = PREPARED_HARDPOINTS.table(recipe.body.id);
    const body = manifest.bodies.find(
      (b) => b.referenceId === recipe.body.referenceId,
    );
    if (!table || !body) continue;
    // A body without approvals has a table in the game too. It stands for
    // its own print and the designs it was drafted for, not for the chassis.
    const own = body.models.find((m) => m.id === recipe.body.id)?.designId;
    const stockIds = recipe.approvals.length
      ? body.variantIds
      : new Set([
          ...(own ? [own] : []),
          ...recipe.assemblies.map((a) => a.stockId),
        ]);
    const { tonnage } = checkedGalleryUnit(recipe.body.referenceId);
    for (const stockId of stockIds)
      rows.push({
        variant: `${recipe.body.id} ${stockId}`,
        stockId,
        table,
        tonnage,
      });
  }
  const partial: string[] = [];
  if (values.candidates) {
    for (const file of readdirSync(values.candidates).sort()) {
      if (!file.endsWith('.json')) continue;
      const record = JSON.parse(
        readFileSync(join(values.candidates, file), 'utf8'),
      );
      rows.push(...recordRows(record));
      partial.push(...partialRecord(record, manifest.bodies));
    }
  }
  const stock = await withRosters(rows);
  const listed: IStockGap[] = existsSync(values.list)
    ? readMissingList(JSON.parse(readFileSync(values.list, 'utf8')))
    : [];
  const report = weaponSizeReport(stock, listed);
  const hangs = existsSync(values.hanging)
    ? readHangingList(JSON.parse(readFileSync(values.hanging, 'utf8')))
    : [];
  const hanging = hangingReport(stock, hangs);
  let failures = [...report.failures, ...hanging.failures];
  let gaps = report.found.length;
  if (values['write-missing']) {
    // A line names the worst of all variants, so some of them cannot tell
    // which lines still hold.
    if (partial.length) throw Error(partial.join('; '));
    // Bodies outside this run keep their entries.
    const bodies = new Set(stock.map((row) => row.table.chassisId));
    const next = [
      ...listed.filter((gap) => !bodies.has(gap.body)),
      ...report.found,
    ];
    writeFileSync(values.list, formatMissingList(next));
    const measured = new Set(
      stock.flatMap((row) => (row.hanging ? row.table.chassisId : [])),
    );
    const nextHangs = [
      ...hangs.filter((hang) => !measured.has(hang.body)),
      ...hanging.found,
    ];
    writeFileSync(values.hanging, formatHangingList(nextHangs));
    failures = [...report.wrong, ...hangingReport(stock, nextHangs).failures];
    gaps = next.length;
    process.stdout.write(
      `wrote ${nextHangs.length} hanging guns to ${values.hanging}\n`,
    );
    process.stdout.write(`wrote ${next.length} gaps to ${values.list}\n`);
  }
  for (const line of [...movedLines(stock), ...failures])
    process.stdout.write(line + '\n');
  const variants = new Set(failures.map((f) => f.split(':')[0]));
  process.stdout.write(
    `weapon size check: ${stock.length} stock variants, ${variants.size} failing, ${failures.length} failures, ${gaps} listed or found gaps, ${hanging.found.length} hanging guns\n`,
  );
  if (failures.length || !stock.length) process.exitCode = 1;
}

if (require.main === module)
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(String(error?.stack ?? error) + '\n');
    process.exitCode = 1;
  });
