/**
 * The work of a refit, from the two designs this server keeps: the unit's own
 * copy and the library version the order names. The page maps both with the
 * same loader (`campaignRefitAssignedDesign.ts`) and compares them with the
 * same function.
 */
import type { StoredRefitWork } from '@/lib/campaign/refit/savedRefitCheck';
import type { IUnitDefinitionReference } from '@/types/unit/UnitDefinition';
import type { UnitState } from '@/unit-editor/unitState';

import { refitWork } from '@/lib/campaign/refit/refitWork';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import {
  unitLoaderService,
  type IRawSerializedUnit,
} from '@/services/units/unitLoaderService';
import { loadUnitDefinition } from '@/services/units/unitLoaderService/loadUnitDefinition';
import { parseUnitReference } from '@/types/unit/UnitIndex';
import { logger } from '@/utils/logger';

import { readAssignedDesign } from './readAssignedDesign';
import { resolveAssignedConstruction } from './resolveAssignedConstruction';

async function editorState(
  design: unknown,
  unitRef: string,
  source: IUnitDefinitionReference['source'],
): Promise<UnitState | undefined> {
  const { id, family = 'battlemechs' } = parseUnitReference(unitRef);
  if (family !== 'battlemechs') return undefined;
  const loaded = await loadUnitDefinition(
    { read: async () => design },
    { source, id },
  );
  return loaded.success
    ? unitLoaderService.mapToUnitState(
        loaded.definition as IRawSerializedUnit,
        source === 'canonical',
        loaded.reference,
      )
    : undefined;
}

/**
 * Undefined when a design cannot be read, and when the new one stands on other
 * legs: a three-legged cockpit turns a 'Mech into a Tripod only once saved, so
 * the page compared something else.
 */
export const storedRefitWork: StoredRefitWork = async (
  campaignId,
  unit,
  target,
) => {
  const assigned = readAssignedDesign(campaignId, unit);
  if (assigned.kind !== 'bound' || !unit.unitRef) return undefined;
  try {
    const saved = resolveAssignedConstruction(
      getSQLiteService().getDatabase(),
      {
        unitRef: target.unitRef,
        unitSource: 'custom',
        sourceVersion: target.sourceVersion,
      },
    );
    if (saved === null) return undefined;
    if ((await getEquipmentRegistry().initialize()) !== 'ready')
      return undefined;
    await getEquipmentLookupService().initialize();
    const before = await editorState(
      assigned.design,
      unit.unitRef,
      assigned.unitSource,
    );
    const after = await editorState(
      JSON.parse(saved),
      target.unitRef,
      'custom',
    );
    return before && after && before.configuration === after.configuration
      ? refitWork(before, after)
      : undefined;
  } catch (error) {
    logger.warn('A saved refit could not be worked out again', error);
    return undefined;
  }
};
