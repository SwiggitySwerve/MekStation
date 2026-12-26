/**
 * A record read exactly as the editor reads it on Open and written as the
 * editor's library save would write it, through the loader and save
 * serializer owners. Stock records and saved designs list mounts, ammunition,
 * heat sinks, rear mounting and Clan identities differently; this projection
 * gives both sides of a comparison the save's spelling.
 *
 * Needs the equipment catalog ready (`EquipmentRegistry`); the comparison
 * loader readies it first. Browser-safe.
 */
import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';

import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  isDefinitionForFamily,
  UNIT_DEFINITION_FAMILIES,
} from '@/services/units/unitLoaderService/definitionTypes';
import {
  mapFamilyState,
  UnitLoaderService,
} from '@/services/units/unitLoaderService/unitLoader';
import { UnitContract } from '@/types/contracts';
import { logger } from '@/utils/logger';
import {
  getEditorSaveEra,
  serializeCustomAerospaceState,
  serializeCustomSmallUnitState,
  serializeCustomUnitState,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';

import type { Dict } from './compareRecord';

import { recordFamily } from './recordFamily';

/**
 * The library save of `record` opened in its family's editor. Undefined when
 * the catalog is not ready or the editor cannot read the record, so the
 * caller compares it as recorded. A stock record (`isCanonical`) takes its
 * ammunition and heat sinks from its slots.
 */
export function projectEditorSave(
  record: Dict,
  isCanonical = false,
): Dict | undefined {
  // Mount ids, rear flags and ammunition come from the catalog.
  if (!getEquipmentRegistry().isReady()) return undefined;
  const family = recordFamily(record);
  if (family === undefined) return undefined;
  const store = UNIT_DEFINITION_FAMILIES[family].store;
  if (store === 'capital' || store === null) return undefined;
  const parsed = UnitContract.safeParse(record);
  if (!parsed.success || !isDefinitionForFamily(family, parsed.data))
    return undefined;
  const definition = parsed.data;
  // Names are not compared; the serializers only need them present.
  const identity = {
    id: definition.id,
    chassis: definition.chassis ?? '',
    variant: definition.model ?? '',
  };
  try {
    if (store === 'battlemech') {
      const state = new UnitLoaderService().mapToUnitState(
        definition as IRawSerializedUnit,
        isCanonical,
      );
      return serializeCustomUnitState(state, {
        ...identity,
        era: getEditorSaveEra(state),
      }) as unknown as Dict;
    }
    const editor = mapFamilyState(store, definition, {
      source: 'custom',
      id: definition.id,
      family,
    });
    if (editor.store === 'capital') return undefined;
    const saveIdentity = { ...identity, era: getEditorSaveEra(editor.state) };
    switch (editor.store) {
      case 'vehicle':
        return serializeCustomVehicleState(editor.state, saveIdentity) as Dict;
      case 'aerospace':
        return serializeCustomAerospaceState(
          editor.state,
          saveIdentity,
        ) as Dict;
      case 'battlearmor':
      case 'infantry':
      case 'protomech':
        return serializeCustomSmallUnitState(
          editor.state,
          saveIdentity,
        ) as Dict;
    }
  } catch (error) {
    logger.warn('Design comparison read a record as recorded:', error);
    return undefined;
  }
}
