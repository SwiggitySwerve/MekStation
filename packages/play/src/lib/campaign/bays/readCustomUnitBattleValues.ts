import type { AssignedDesignUnit } from '@/types/campaign/AssignedDesign';

import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import { readUnitDesign } from '@/lib/campaign/maxState/readUnitDesign';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { parseCustomCombatDefinition } from '@/services/units/customCombatDefinition';
import {
  formatUnitReference,
  parseUnitReference,
} from '@/types/unit/UnitIndex';

async function battleValueOf(
  campaignId: string,
  unit: AssignedDesignUnit,
): Promise<number | undefined> {
  const { unitRef, sourceVersion } = unit;
  if (!unitRef) return undefined;
  try {
    const copy = await fetchAssignedDesign(campaignId, unit);
    if (copy.kind === 'refused') return undefined;
    const design =
      copy.kind === 'bound'
        ? copy.design
        : await readUnitDesign({ unitRef, sourceVersion });
    const { id, family } = parseUnitReference(unitRef);
    const definition = parseCustomCombatDefinition(
      design,
      formatUnitReference(id, family),
    );
    if (!definition) return undefined;
    // Loaded on demand: only a roster with custom units needs it.
    const { resolveQuickGameDefinitionBV } =
      await import('@/lib/battle-session/quickGameBV');
    return resolveQuickGameDefinitionBV(definition);
  } catch {
    return undefined;
  }
}

/**
 * Battle Value of each custom roster unit, by unit id, from the campaign's
 * pinned copy, else the library design at the unit's saved version (the
 * current one when the unit records none). A unit whose design cannot be read
 * or valued is left out.
 */
export async function readCustomUnitBattleValues(
  campaignId: string,
  units: readonly AssignedDesignUnit[],
): Promise<ReadonlyMap<string, number>> {
  const custom = units.filter((unit) => unit.unitSource === 'custom');
  if (custom.length === 0) return new Map();
  // The calculation reads weapon and ammunition values from the registry.
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
  const read = await Promise.all(
    custom.map(
      async (unit) =>
        [unit.unitId, await battleValueOf(campaignId, unit)] as const,
    ),
  );
  return new Map(
    read.flatMap(([unitId, bv]) => (bv ? [[unitId, bv] as const] : [])),
  );
}
