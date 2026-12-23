/**
 * What the search says about each entry of the list: which seat holds a gun
 * now, or what was looked at and which check failed most. "Not found" is what
 * this search found, never that there is no room.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */

import type { ICustomWeaponPlacement } from '@/components/gameplay/miniatureAssets/assembleCustomMount';

import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { ISeatPoint } from '../mounts/points';
import type { IMech } from './mech';

import { assembleCustomMount } from '../meshMemory';
import { StockGapKind, type IStockGap } from '../weaponSizeCheck';
import { Refusal } from './face';
import { LOOKS_LIMIT } from './rank';
import { noteKey, type ISearchNote, type ISearchResult } from './search';

export interface ISolved {
  readonly variant: string;
  readonly entry: string;
  readonly seatId: string;
}

export interface IUnsolved {
  readonly variant: string;
  readonly entry: string;
  readonly reason: string;
  readonly searched: string;
}

/** The best spot which was refused for its looks, with its worst faults. */
function bestRefused({ poor }: ISearchNote): string | undefined {
  if (!poor) return;
  const faults = [...poor.costs]
    .filter(([, cost]) => cost > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([why, cost]) => `${why} ${cost.toFixed(1)}`)
    .join(', ');
  return (
    `at ${poor.origin.map((v) => v.toFixed(2)).join(', ')} on ${poor.section}, ` +
    `score ${poor.score.toFixed(1)} over ${LOOKS_LIMIT} (${faults})`
  );
}

/** The line of an entry, as the committed list writes it. */
export const entryOf = ({ kind, gun, location }: IStockGap): string =>
  `${kind}: ${gun} (${location})`;

const rowOf = (mech: IMech, variant: string) =>
  mech.rows.find((row) => row.stockId === variant)!;

/** Where the studio build of one variant puts its guns. */
export function placementsOf(
  mech: IMech,
  row: IMech['rows'][number],
): readonly ICustomWeaponPlacement[] {
  return assembleCustomMount({
    assetId: mech.printId,
    level: MountLevel.Studio,
    bodySurfaces: [],
    table: mech.tables.studio,
    loadout: row.loadout,
    tonnage: mech.tonnage,
  }).placements;
}

/** The mounts of a variant which an entry names. */
function mountsOf(mech: IMech, { variant, gun, location }: IStockGap) {
  const names = gun.split(' + '),
    places = location.split(' + ');
  return rowOf(mech, variant).loadout.filter(
    (m) => names.includes(m.name) && places.includes(m.location ?? ''),
  );
}

export function solvedEntries(
  proved: IMech,
  solved: readonly IStockGap[],
  points: readonly ISeatPoint[],
): ISolved[] {
  const changed = new Set(points.map((p) => p.id));
  const used = new Set<string>();
  return solved.map((gap) => {
    const placements = placementsOf(proved, rowOf(proved, gap.variant));
    const mounts = new Set(mountsOf(proved, gap).map((m) => m.instanceId));
    const holding = placements.filter(
      (p) => mounts.has(p.instanceId) && changed.has(p.hardpointId),
    );
    const free = holding.find(
      (p) => !used.has(gap.variant + p.hardpointId),
    )?.hardpointId;
    if (free) used.add(gap.variant + free);
    // Otherwise a neighbor moved over, which the location names.
    const near = points.find((p) => gap.location.includes(p.location));
    return {
      variant: gap.variant,
      entry: entryOf(gap),
      seatId:
        free ?? holding[0]?.hardpointId ?? near?.id ?? points[0]?.id ?? '',
    };
  });
}

const counted = (map: ReadonlyMap<string, number>) =>
  [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

function searched(note: ISearchNote): string {
  const list = (map: ReadonlyMap<string, number>) =>
    counted(map)
      .slice(0, 4)
      .map(([why, n]) => `${why}: ${n}`)
      .join('; ') || 'none';
  const poor = bestRefused(note);
  return (
    `${note.facing} of ${note.location}, ${note.aims} firing directions, straight or as a first gun is turned, ` +
    `${note.looked} spots, ${note.tried} tried with the live check. ` +
    `Refused by the armor: ${list(note.refused)}. ` +
    `Refused by the check: ${list(note.failed)}.` +
    (note.byPerson ? ` Refused by a person: ${note.byPerson}.` : '') +
    (poor ? ` Best spot refused for its looks: ${poor}.` : '')
  );
}

export function unsolvedGap(
  proved: IMech,
  gap: IStockGap,
  search: Pick<ISearchResult, 'notes' | 'stuck'>,
  rejected?: string,
): IUnsolved {
  const entry = { variant: gap.variant, entry: entryOf(gap) };
  const said = (reason: string, what = 'nothing') => ({
    ...entry,
    reason,
    searched: what,
  });
  if (gap.kind === StockGapKind.Withheld)
    return said(
      'the roster cannot draw this weapon, so no connection point can take it',
    );
  if (gap.kind === StockGapKind.Twist)
    return said(
      'not searched: a seat is moved for touching guns or a blocked muzzle only, not for the torso twist',
    );
  if (gap.kind === StockGapKind.Shared)
    return said(
      'not searched: a reviewed pair or paired bay holds these guns, and a gun joins one before it takes an extra point',
    );
  const mounts = mountsOf(proved, gap);
  if (
    gap.kind === StockGapKind.Collision ||
    gap.kind === StockGapKind.Blocked
  ) {
    const ids = new Set(mounts.map((m) => m.instanceId));
    const why = placementsOf(proved, rowOf(proved, gap.variant))
      .filter((p) => ids.has(p.instanceId))
      .map((p) => search.stuck.get(p.hardpointId))
      .find(Boolean);
    return said(
      why ??
        rejected ??
        'not found: no move was tried, the check of the plain build does not name these seats',
      'moves of the seats concerned across and along their bore',
    );
  }
  const facing = mounts.some((m) => m.isRearMounted)
    ? HardpointFacing.REAR
    : HardpointFacing.FRONT;
  const note = search.notes.get(noteKey(gap.location, facing));
  if (!note) return said(rejected ?? 'not searched');
  const check = counted(note.failed)[0];
  // A grid point beside the location says nothing about its armor.
  const armor = counted(note.refused).find(
    ([why]) => why !== Refusal.Elsewhere,
  );
  const looks = bestRefused(note);
  // Where spots were tried and the check refused some, that says more. So do
  // good spots which only a person's refusal left out.
  const poor = (note.tried && check) || note.byPerson ? undefined : looks;
  const reason = note.outOfTime
    ? 'not found: the time limit ended the search'
    : poor
      ? `no good-looking spot: the best was ${poor}`
      : check
        ? `not found: most often ${check[0]} (${check[1]} of ${note.tried} spots tried)`
        : note.byPerson
          ? `not found: a person refused the good spots which were left (${note.byPerson} of them)`
          : armor
            ? `not found: no further spot to try, most often ${armor[0]} (${armor[1]} of ${note.looked} spots)`
            : 'not found: no spot of this location shows in any direction';
  return said(rejected ?? reason, searched(note));
}
