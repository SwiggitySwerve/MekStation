import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

/**
 * Hardpoint table registry factory and canonical procedural hardpoint table
 * builder (derived from BIPED_LOCATIONS, isBipedLocation, and hasRearArmor).
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import {
  BIPED_LOCATIONS,
  hasRearArmor,
} from '@/types/construction/mechConfigHelpers';
import { isBipedLocation } from '@/types/construction/MechConfigTypes';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { isUntwistedLegWeaponLocation } from '@/utils/gameplay/weaponMountFiringArc';
import { logger } from '@/utils/logger';

import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
  type IChassisHardpointTable,
  type IHardpoint,
} from './hardpoints';
import { BIPED_LOCATION_SECTION, SECTION_TREE } from './sectionHierarchy';

export interface IHardpointRegistry {
  readonly chassisIds: readonly string[];
  table(chassisId: string): IChassisHardpointTable | undefined;
  /** Invalid or duplicate tables, each dropped with a logger warning. */
  readonly dropped: readonly {
    readonly chassisId: string;
    readonly reason: string;
  }[];
}

function extractChassisId(value: unknown): string {
  if (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as Record<string, unknown>).chassisId === 'string'
  ) {
    const id = ((value as Record<string, unknown>).chassisId as string).trim();
    if (id.length > 0) return id;
  }
  return '<unknown>';
}

function locationSlug(location: MechLocation): string {
  return location.toLowerCase().replace(/\s+/g, '-');
}

/** Never throws: invalid or duplicate tables are dropped and logged. */
export function createHardpointRegistry(
  tables: readonly unknown[],
): IHardpointRegistry {
  const valid: IChassisHardpointTable[] = [];
  const dropped: { readonly chassisId: string; readonly reason: string }[] = [];
  const counts = new Map<string, number>();

  for (const entry of tables) {
    const errors = hardpointTableErrors(entry);
    // Offline measurements must never shadow a reviewed table, even if
    // someone includes a candidate in the registry input by mistake.
    const table = entry as IChassisHardpointTable;
    if (!errors.length && table.source === ChassisSource.GALLERY_CANDIDATE)
      errors.push('Gallery candidate is for offline review only');
    if (errors.length > 0) {
      const chassisId = extractChassisId(entry);
      const reason = errors.join('; ');
      dropped.push({ chassisId, reason });
      logger.warn(`Hardpoint table skipped: ${chassisId}`, { reason });
      continue;
    }
    valid.push(table);
    counts.set(table.chassisId, (counts.get(table.chassisId) ?? 0) + 1);
  }

  const byChassis = new Map<string, IChassisHardpointTable>();
  for (const table of valid) {
    if ((counts.get(table.chassisId) ?? 0) > 1) {
      const reason = `Duplicate chassisId: ${table.chassisId}`;
      dropped.push({ chassisId: table.chassisId, reason });
      logger.warn(`Hardpoint table skipped: ${table.chassisId}`, { reason });
    } else {
      byChassis.set(table.chassisId, table);
    }
  }

  const chassisIds = [...byChassis.keys()];
  return {
    chassisIds,
    table: (chassisId: string) => byChassis.get(chassisId),
    dropped,
  };
}

/** Generates the canonical 11-hardpoint procedural table (8 FRONT + 3 REAR
 * where `hasRearArmor` holds) for a biped recipe. */
export function proceduralHardpointTable(
  recipeId: string,
): IChassisHardpointTable {
  const hardpoints: IHardpoint[] = [];
  for (const location of BIPED_LOCATIONS) {
    if (!isBipedLocation(location)) continue;
    const section = BIPED_LOCATION_SECTION[location];
    if (!section) continue;
    const slug = locationSlug(location);
    const group = isUntwistedLegWeaponLocation(location)
      ? MechPartGroup.Lower
      : MechPartGroup.Upper;
    hardpoints.push({
      id: `${slug}/${HardpointFacing.FRONT}`,
      section,
      location,
      facing: HardpointFacing.FRONT,
      group,
      anchor: { kind: HardpointAnchorKind.PROCEDURAL },
    });
    if (hasRearArmor(location)) {
      hardpoints.push({
        id: `${slug}/${HardpointFacing.REAR}`,
        section,
        location,
        facing: HardpointFacing.REAR,
        group,
        anchor: { kind: HardpointAnchorKind.PROCEDURAL },
      });
    }
  }

  return {
    version: 1,
    chassisId: recipeId,
    source: ChassisSource.PROCEDURAL_RECIPE,
    configuration: MechConfiguration.BIPED,
    sections: SECTION_TREE.map((node) => node.id),
    joints: [],
    hardpoints,
  };
}
