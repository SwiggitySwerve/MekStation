/**
 * Exact canonical stock rows for gallery preparation. Keep internal gear in
 * the snapshot so a rejected visual item can always be attributed.
 */
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { describeMountStyle } from '@/components/gameplay/miniatureWorkshop/loadout/mountStyle';
import { isValidLocationForConfig } from '@/types/construction/mechConfigHelpers';
import { isWeaponCategory } from '@/utils/equipment/ammunitionCompatibility';
import { JUMP_JET_EQUIPMENT_IDS } from '@/utils/equipment/equipmentConstants';
import { isTagDesignatorWeapon } from '@/utils/gameplay/designatorMarkers';

import { stockMounts } from '../mounts/checks';
import { checkedGalleryUnit } from '../mounts/hardpoints';

export interface IGalleryRoster {
  /** The loader's rows except weapons whose placement cannot be established. */
  readonly loadout: readonly IMiniatureMount[];
  readonly warnings: readonly string[];
  /** Instance IDs withheld from assembly. A partial roster cannot be approved. */
  readonly unresolved: readonly string[];
  /** Each claimed artist part belongs to one measured grip or wrist. */
  readonly heldTool?: string;
  readonly secondTool?: string;
}

/** The same count drives the selection, roster and serialized summary. */
export function toolCount(row: {
  readonly heldTool?: unknown;
  readonly secondTool?: unknown;
}): number {
  return Number(!!row.heldTool) + Number(!!row.secondTool);
}

interface IRosterStatus {
  readonly weapons: readonly (Pick<
    IMiniatureMount,
    'instanceId' | 'location' | 'isRearMounted'
  > & { style: ModuleStyle })[];
  readonly requested: number;
  readonly issues: number;
  readonly disagreement: boolean;
  readonly unarmed: boolean;
}

interface IReportedRoster extends Omit<IGalleryRoster, 'loadout'> {
  readonly weapons: IRosterStatus['weapons'];
}

function rosterWeapons(roster: IGalleryRoster): IRosterStatus['weapons'] {
  return roster.loadout.flatMap((m) => {
    const style = weaponModuleStyle(m);
    return style
      ? [
          {
            instanceId: m.instanceId,
            location: m.location,
            isRearMounted: m.isRearMounted,
            style,
          },
        ]
      : [];
  });
}

/** Derive the same status from loaded equipment or its serialized weapon
 * rows. An empty combat roster needs confirmation from the manifest. */
export function rosterStatus(
  roster: IGalleryRoster | IReportedRoster,
  listedEmpty: boolean,
): IRosterStatus {
  const weapons = 'weapons' in roster ? roster.weapons : rosterWeapons(roster);
  const unsupported = roster.warnings.filter((w) =>
    w.startsWith('missing-style:'),
  ).length;
  const estimated = roster.warnings.filter((w) =>
    w.startsWith('category-style:'),
  ).length;
  const missing = roster.unresolved.length + unsupported;
  const physical = weapons.length + toolCount(roster);
  // The manifest lists a version when the game's roster is empty, and the game
  // counts a TAG there although no module is drawn for it.
  const designators = roster.warnings.filter((w) =>
    w.startsWith('designator:'),
  ).length;
  const disagreement =
    missing === 0 && listedEmpty !== (physical + designators === 0);
  const issues = missing + estimated + Number(disagreement);
  return {
    weapons,
    requested: physical + missing,
    issues,
    disagreement,
    unarmed: listedEmpty && !issues,
  };
}

export function placementClear(
  roster: IGalleryRoster | IRosterStatus,
  studio: readonly string[],
  board: readonly string[],
  unarmed = false,
): boolean {
  const status = 'issues' in roster ? roster : rosterStatus(roster, unarmed);
  return !studio.length && !board.length && !status.issues;
}

/** Use the loader's per-instance facing. Combat summaries can conflate two
 * identical weapons on opposite faces of the same location. A missing facing
 * would silently become forward in the assembler, so withhold that row. */
export async function readGalleryRoster(
  stockId: string,
  configuration: MechConfiguration,
): Promise<IGalleryRoster> {
  checkedGalleryUnit(stockId, configuration);
  const mounts = await stockMounts(stockId);
  const ids = new Set<string>();
  const loadout: IMiniatureMount[] = [];
  const warnings: string[] = [];
  const unresolved: string[] = [];
  const jets = new Map<MechLocation, number>();
  for (const mount of mounts) {
    const { instanceId, location } = mount;
    if (!instanceId || ids.has(instanceId))
      throw Error(`${stockId} missing or duplicate mount id ${instanceId}`);
    ids.add(instanceId);
    const { style, basis } = describeMountStyle(mount);
    if (weaponModuleStyle(mount)) {
      if (location && !isValidLocationForConfig(location, configuration))
        throw Error(
          `${stockId} ${instanceId} invalid ${configuration} location ${location}`,
        );
      if (!location || typeof mount.isRearMounted !== 'boolean') {
        unresolved.push(instanceId);
        if (!location) warnings.push('unknown-location:' + instanceId);
        if (typeof mount.isRearMounted !== 'boolean')
          warnings.push('unknown-facing:' + instanceId);
        continue;
      }
      if (basis === 'category') warnings.push('category-style:' + instanceId);
    } else if (location && JUMP_JET_EQUIPMENT_IDS.includes(mount.equipmentId)) {
      // Count installations, not occupied slots. Improved jets have two cells.
      jets.set(location, (jets.get(location) ?? 0) + 1);
    } else if (!style.internal) {
      const weapon =
        style.family === 'melee' ||
        (mount.category && isWeaponCategory(mount.category));
      warnings.push((weapon ? 'missing-style:' : 'fitting:') + instanceId);
      const { equipmentId, name } = mount;
      if (isTagDesignatorWeapon({ id: equipmentId, name }))
        warnings.push('designator:' + instanceId);
    }
    loadout.push(mount);
  }
  for (const [location, count] of jets)
    warnings.push(`jet:${location} x${count}`);
  return { loadout, warnings, unresolved };
}
