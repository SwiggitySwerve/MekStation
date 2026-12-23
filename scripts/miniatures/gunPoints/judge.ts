/**
 * Try a set of connection points on a prepared print: the gallery's own merge,
 * assembly and clearance check, for the stock variants one location can
 * change. Variants with the same guns are judged once.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */

import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { customMountSeats } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  hardpointTableErrors,
  type IChassisHardpointTable,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { IMech } from './mech';

import { checkRegistration, detailComparison } from '../gallery/registration';
import { createGalleryVerifier } from '../gallery/verify';
import { assembleCustomMount } from '../meshMemory';
import { mergePoints, type ISeatPoint } from '../mounts/points';

export type Tables = Readonly<Record<MountLevel, IChassisHardpointTable>>;

export interface IGun {
  readonly mount: IMiniatureMount;
  readonly style: ModuleStyle;
}

/** One set of stock guns, and the designs which carry it. */
export interface ILoadoutGroup {
  readonly loadout: readonly IMiniatureMount[];
  readonly guns: readonly IGun[];
  readonly variants: readonly string[];
}

export interface IPlacedOn {
  readonly seatId: string;
  readonly gun: IGun;
}

/** Where the guns of a loadout stand in the studio build. */
export interface IArrangement {
  readonly placed: readonly IPlacedOn[];
  /** Guns without a point of their own: left off, second on a seat, or drawn
   * on a crowded seat which they should leave. */
  readonly open: readonly IGun[];
  /** The open guns which are drawn on a crowded seat. */
  readonly leaving: readonly IPlacedOn[];
  /** The open guns which are second on a reviewed pair or paired bay. The app
   * joins a pair before it takes an extra point, so no point frees them. */
  readonly shared: readonly IGun[];
}

export interface IOutcome extends IArrangement {
  /** What the gallery's check finds wrong with the drawn guns. */
  readonly issues: Readonly<Record<MountLevel, readonly string[]>>;
}

export const isMissing = (issue: string): boolean =>
  issue.startsWith('missing:');

/** An issue with the guns drawn on the seats it names. The proof names an
 * entry by its guns, so another gun on the same seat is another entry. */
function withGuns({ placed, leaving }: IOutcome, issue: string): string {
  const seats = issue
    .slice(issue.indexOf(':') + 1)
    .split('/')
    .map((part) => part.replace(/\[.*$/, ''));
  const guns = seats.map((id) =>
    [...placed, ...leaving]
      .filter((on) => on.seatId === id)
      .map((on) => on.gun.mount.name)
      .sort()
      .join(' + '),
  );
  return issue + '|' + guns.join('|');
}

/** The issues of a judged set which another one did not have. */
export function newIssues(before: IOutcome, after: IOutcome): string[] {
  return LEVELS.flatMap((level) => {
    const known = new Set(before.issues[level].map((i) => withGuns(before, i)));
    return after.issues[level].filter((i) => !known.has(withGuns(after, i)));
  });
}

/** Nothing new against a touched or blocked gun, and no gun loses its point. */
export function noWorse(before: IOutcome, after: IOutcome): boolean {
  return (
    after.open.length <= before.open.length && !newIssues(before, after).length
  );
}

export function loadoutGroups(mech: IMech): ILoadoutGroup[] {
  const groups = new Map<string, ILoadoutGroup & { variants: string[] }>();
  for (const { stockId, loadout } of mech.rows) {
    const guns = loadout.flatMap((mount) => {
      const style = weaponModuleStyle(mount);
      return style && mount.location ? [{ mount, style }] : [];
    });
    const key = guns
      .map(({ mount, style }) =>
        [mount.location, !!mount.isRearMounted, style, mount.weight].join(),
      )
      .join(';');
    const group = groups.get(key);
    if (group) group.variants.push(stockId);
    else groups.set(key, { loadout, guns, variants: [stockId] });
  }
  return [...groups.values()];
}

export interface IJudge {
  /** The record's tables with these points, or why they are not valid. */
  tables(points: readonly ISeatPoint[]): Tables | string;
  arrange(tables: Tables, group: ILoadoutGroup): IArrangement;
  judge(tables: Tables, group: ILoadoutGroup): IOutcome;
  /** No artist collar loses its seat and no pair of levels drifts apart,
   * beyond what the committed tables already have. */
  sound(tables: Tables): boolean;
}

export function createJudge(mech: IMech): IJudge {
  const { tonnage, printId } = mech;
  const verifiers = Object.fromEntries(
    LEVELS.map((level) => [
      level,
      createGalleryVerifier(
        mech.surfaces[level],
        mech.tables[level],
        level,
        tonnage,
      ),
    ]),
  ) as Record<MountLevel, ReturnType<typeof createGalleryVerifier>>;

  function arrange(tables: Tables, group: ILoadoutGroup): IArrangement {
    const { placements, crowdedOut = [] } = assembleCustomMount({
      assetId: printId,
      level: MountLevel.Studio,
      bodySurfaces: [],
      table: tables.studio,
      loadout: group.loadout,
      tonnage,
    });
    const taken = new Set<string>();
    const placed: IPlacedOn[] = [];
    const open: IGun[] = [];
    const leaving: IPlacedOn[] = [];
    const shared: IGun[] = [];
    const on = new Map(placements.map((p) => [p.instanceId, p.hardpointId]));
    for (const gun of group.guns) {
      const seatId = on.get(gun.mount.instanceId);
      // A gun which should leave its seat does not stand in a new one's way.
      if (seatId === undefined) open.push(gun);
      else if (crowdedOut.includes(gun.mount.instanceId)) {
        open.push(gun);
        leaving.push({ seatId, gun });
      } else {
        if (taken.has(seatId)) {
          open.push(gun);
          shared.push(gun);
        }
        taken.add(seatId);
        placed.push({ seatId, gun });
      }
    }
    return { placed, open, leaving, shared };
  }

  const stock = mech.rows.find((row) => row.stockId === mech.stockId);
  if (!stock) throw Error('Missing stock variant ' + mech.stockId);
  /** The gallery's own seat checks, which no loadout of a group shows. */
  const seatFaults = (tables: Tables): string[] => [
    ...LEVELS.flatMap((level) =>
      checkRegistration(
        mech.paired[level],
        customMountSeats(tables[level]),
        assembleCustomMount({
          assetId: printId,
          level,
          bodySurfaces: [],
          table: tables[level],
          loadout: stock.loadout,
          tonnage,
        }).placements,
      ).map((issue) => level + ':' + issue),
    ),
    ...detailComparison(
      customMountSeats(tables.studio),
      customMountSeats(tables.board),
    ).flatMap((detail) => detail.issue ?? []),
  ];
  const committed = new Set(seatFaults(mech.tables));

  return {
    arrange,
    sound: (tables) => seatFaults(tables).every((f) => committed.has(f)),
    tables(points) {
      if (!points.length) return mech.tables;
      const file = {
        body: printId,
        surfaceHash: mech.surfaceHash,
        seats: points,
      };
      const merged = Object.fromEntries(
        LEVELS.map((level) => [
          level,
          mergePoints(mech.tables[level], file, level),
        ]),
      ) as Record<MountLevel, IChassisHardpointTable>;
      const errors = LEVELS.flatMap((l) => hardpointTableErrors(merged[l]));
      return errors.length ? errors.join('; ') : merged;
    },
    judge(tables, group) {
      return {
        ...arrange(tables, group),
        issues: Object.fromEntries(
          LEVELS.map((level) => [
            level,
            verifiers[level]
              .checkLoadout(group.loadout, tables[level])
              // Guns without a point are counted by `open`.
              .filter((issue) => !isMissing(issue)),
          ]),
        ) as Record<MountLevel, string[]>,
      };
    },
  };
}
