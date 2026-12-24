/**
 * The weapon bays, features and ammunition of a capital record sheet, projected
 * as MegaMekLab 62bf19360382 InventoryWriter.parseBays does: which mounts make
 * a bay, and which bay each bin feeds. capitalSheetBayRows writes the rows.
 */
import type { CapitalShipBVType } from '@/utils/construction/aerospace/aerospaceBVTypes';

import { parseLargeAerospaceMount } from '@/utils/construction/aerospace/aerospaceMountFlags';
import {
  groupLargeAerospaceMounts,
  type IDropShipMountBV,
} from '@/utils/construction/aerospace/dropShipMountBV';
import { getLargeAerospaceAmmoBVGroup } from '@/utils/construction/battleValueAmmo';
import { getCapitalEquipmentBVFacts } from '@/utils/construction/equipmentBV/catalogLoader';
import {
  getEquipmentEntry,
  getLargeAerospaceAmmoEntry,
} from '@/utils/construction/equipmentBVResolver';
import { itemAt } from '@/utils/indexed';

import {
  bayRows,
  MARKS,
  type IAmmo,
  type IBay,
  type ICapitalSheetBay,
  type ICapitalSheetItem,
} from './capitalSheetBayRows';

export type { ICapitalSheetBay, ICapitalSheetItem };

export interface ICapitalSheetWeapons {
  readonly capitalBays: readonly ICapitalSheetBay[];
  readonly standardBays: readonly ICapitalSheetBay[];
  readonly footnotes: readonly string[];
  readonly ar10: boolean;
  readonly features: readonly ICapitalSheetItem[];
}

const WEAPON_CATEGORIES = new Set([
  'Energy',
  'Ballistic',
  'Missile',
  'Artillery',
]);
/** Bins the BV grouping leaves out (they cap no offensive value), by the one
 * weapon the catalog's compatibleWeaponIds names for them. */
const FEEDS: Readonly<Record<string, string>> = {
  'ams-ammo': 'ams',
  'clan-ams-ammo': 'clan-ams',
  'ammo-screen-registry': 'screen-launcher-registry',
};
/** What joins a bin to the weapons firing it: its BV pool, else that weapon. */
const feedGroup = (id: string): string | undefined =>
  getLargeAerospaceAmmoBVGroup(id) ??
  FEEDS[id] ??
  (Object.values(FEEDS).includes(id) ? id : undefined);
/** Variable-size suffix of a feature (MiscType.java:425-452). */
function sized(id: string, name: string, size: number): string {
  const unit = /mash/.test(id)
    ? 'theater'
    : /tacticalanalys|dronecarrier/.test(id)
      ? 'drone'
      : undefined;
  return unit
    ? `${name} (${size} ${unit}${size > 1 ? 's' : ''})`
    : `${name}: ${size}t`;
}

/** Every source mount lands on exactly one row: a weapon, its ammunition, a
 * link mark or a feature. Source names stay where the catalog has none. */
export function capitalSheetWeapons(
  shipType: string,
  motionType: string | undefined,
  mounts: readonly {
    equipmentId: string;
    location?: string;
    name: string;
  }[],
  resolution: IDropShipMountBV,
  capitalType?: CapitalShipBVType,
): ICapitalSheetWeapons {
  const bays: IBay[] = [];
  const ammo: { bin: IAmmo; arc: string; group: number }[] = [];
  const features = new Map<string, number[]>();
  const loose: { arc: string; index: number }[] = [];
  const groups = groupLargeAerospaceMounts([...mounts], capitalType);
  groups.forEach((group, groupIndex) => {
    for (const capital of [true, false]) {
      const bay: IBay = {
        arc: group.arc,
        weapons: [],
        ammo: [],
        extra: [],
        capital,
      };
      for (const index of group.indices) {
        const mount = itemAt(mounts, index);
        const parsed = parseLargeAerospaceMount(mount.equipmentId);
        const id = parsed?.id ?? mount.equipmentId;
        const plain = mount.name.replace(/^(\(R\) )?(\(B\) )?/i, '');
        if (parsed?.quantity !== undefined) {
          if (!capital) continue;
          const entry = getLargeAerospaceAmmoEntry(id);
          const shots = Number(parsed.quantity);
          ammo.push({
            arc: group.arc,
            group: groupIndex,
            bin: {
              index,
              shots,
              name: (entry?.name ?? plain).replace(/ Ammo\b/, ''),
              group: entry && feedGroup(entry.id),
            },
          });
          continue;
        }
        const entry = getEquipmentEntry(id);
        const known = resolution.weapons.get(index);
        const weapon = entry
          ? WEAPON_CATEGORIES.has(entry.category)
          : parsed?.size === undefined;
        if (!weapon) {
          if (!capital) continue;
          if (/artemis|apollo|capacitor/.test(entry?.id ?? '')) {
            loose.push({ arc: group.arc, index });
            continue;
          }
          const name =
            parsed?.size !== undefined && entry
              ? sized(id, entry.name, parsed.size)
              : (entry?.name ?? plain);
          features.set(name, [...(features.get(name) ?? []), index]);
          continue;
        }
        const facts = entry && getCapitalEquipmentBVFacts(entry.id);
        if (Boolean(facts?.isCapital) !== capital) continue;
        bay.weapons.push({
          index,
          id: entry?.id ?? id,
          name: entry?.name ?? plain,
          group: entry && feedGroup(entry.id),
          heat: known?.heat,
          link:
            known?.link === 'iv' ||
            known?.link === 'v' ||
            known?.link === 'apollo'
              ? known.link
              : undefined,
          capacitor: known?.capacitor ?? false,
        });
      }
      if (bay.weapons.length) bays.push(bay);
    }
  });
  // A bin feeds the bay of its arc that fires its type: its own source bay, else
  // the last one before it, else the first. With none it is listed on its own.
  const groupOf = (bay: IBay): number =>
    groups.findIndex((g) => g.indices.includes(itemAt(bay.weapons, 0).index));
  for (const { bin, arc, group } of ammo) {
    const fed = bays.filter(
      (bay) =>
        bay.arc === arc &&
        bay.weapons.some((w) => w.group !== undefined && w.group === bin.group),
    );
    const target =
      [...fed].reverse().find((bay) => groupOf(bay) <= group) ?? fed[0];
    if (target) target.ammo.push(bin);
    else {
      const name = `${bin.shots} rounds ${bin.name}`;
      features.set(name, [...(features.get(name) ?? []), bin.index]);
    }
  }
  for (const { arc, index } of loose) {
    const target = bays.find((bay) => bay.arc === arc);
    if (target) target.extra.push(index);
  }
  const marks = new Set(bays.flatMap((b) => b.weapons.map((w) => w.link)));
  return {
    capitalBays: bayRows(
      bays.filter((bay) => bay.capital),
      shipType,
      motionType,
    ),
    standardBays: bayRows(
      bays.filter((bay) => !bay.capital),
      shipType,
      motionType,
    ),
    footnotes: (['iv', 'v', 'apollo'] as const)
      .filter((link) => marks.has(link))
      .map((link) => MARKS[link][1]),
    ar10: bays.some((bay) =>
      bay.weapons.some(
        (w) => getCapitalEquipmentBVFacts(w.id)?.ammoType === 'AR10',
      ),
    ),
    features: [...features].map(([name, sources]) => ({
      text: sources.length > 1 ? `${sources.length}x${name}` : name,
      sources,
    })),
  };
}
