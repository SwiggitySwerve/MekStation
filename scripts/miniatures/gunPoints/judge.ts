/**
 * Try a set of connection points on a prepared print: the gallery's own merge,
 * assembly and clearance check, for the stock variants one location can
 * change. Variants with the same guns are judged once.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */

import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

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
  /** Guns without a point of their own: left off, or second on a seat. */
  readonly open: readonly IGun[];
}

export interface IOutcome extends IArrangement {
  /** What the gallery's check finds wrong with the drawn guns. */
  readonly issues: Readonly<Record<MountLevel, readonly string[]>>;
}

export const isMissing = (issue: string): boolean =>
  issue.startsWith('missing:');

/** Nothing new against a touched or blocked gun, and no gun loses its point. */
export function noWorse(before: IOutcome, after: IOutcome): boolean {
  return (
    after.open.length <= before.open.length &&
    LEVELS.every((level) =>
      after.issues[level].every((i) => before.issues[level].includes(i)),
    )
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
    const { placements } = assembleCustomMount({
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
    const on = new Map(placements.map((p) => [p.instanceId, p.hardpointId]));
    for (const gun of group.guns) {
      const seatId = on.get(gun.mount.instanceId);
      if (seatId === undefined) open.push(gun);
      else {
        if (taken.has(seatId)) open.push(gun);
        taken.add(seatId);
        placed.push({ seatId, gun });
      }
    }
    return { placed, open };
  }

  return {
    arrange,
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
