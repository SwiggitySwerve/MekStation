/**
 * Unit Factory Service - Synchronous Bundled Catalog Weight Helpers
 *
 * Hydrates unresolved equipment mounts and uninitialized critical-slot entries
 * from the synchronous bundled official catalog when `EquipmentLookupService`
 * has not been async-initialized, failing closed on missing or unsized variable
 * weights so unknown equipment never collapses to 0 t.
 *
 * @module services/units/UnitFactoryService.weightCatalog
 */

import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { ISerializedUnit } from '@/types/unit/UnitSerialization';

import { getEquipmentCalculatorService } from '@/services/equipment/EquipmentCalculatorService';
import { TechBase } from '@/types/enums/TechBase';
import { isVariableCatalogWeight } from '@/utils/construction/catalogWeight';
import {
  getAmmunitionWeightEntry,
  getEquipmentEntry,
} from '@/utils/construction/equipmentBVResolver';
import { isComponentWeightManagedEquipment } from '@/utils/equipment/equipmentWeightAccounting';
import { isValidWeight } from '@/utils/physical/weightUtils';

function resolveBundledCatalogWeight(
  equipmentId: string,
  techBase: TechBase,
  tonnage: number,
  isAmmo?: boolean,
): number | undefined {
  const spaced = equipmentId.replaceAll('-', ' ');
  const candidates =
    techBase === TechBase.CLAN && !equipmentId.startsWith('clan-')
      ? [`clan-${equipmentId}`, equipmentId, spaced]
      : [equipmentId, spaced];

  const calculator = getEquipmentCalculatorService();
  for (const candidate of candidates) {
    const entry =
      isAmmo === true
        ? getAmmunitionWeightEntry(candidate)
        : (getEquipmentEntry(candidate) ?? getAmmunitionWeightEntry(candidate));
    if (!entry) continue;
    if (isVariableCatalogWeight(entry)) {
      const formulaId = entry.variableEquipmentId ?? entry.id;
      if (!calculator.isVariable(formulaId)) return undefined;
      try {
        const calculated = calculator.calculateProperties(formulaId, {
          tonnage,
          techBase,
        });
        return isValidWeight(calculated.weight) ? calculated.weight : undefined;
      } catch {
        return undefined;
      }
    }
    if (entry.weight !== undefined && isValidWeight(entry.weight)) {
      return entry.weight;
    }
  }
  return undefined;
}

/**
 * Hydrate placeholder mounts from `mapEquipmentWithDiagnostics` that exist in
 * the synchronous bundled official catalog; return `undefined` if any mount
 * remains unresolved or has an invalid weight.
 */
export function resolveEquipmentWeightsOrFail(
  mappedEquipment: readonly IMountedEquipmentInstance[],
  unresolvedIds: readonly string[] | undefined,
  serializedEquipment: ISerializedUnit['equipment'],
  techBase: TechBase,
  tonnage: number,
): readonly IMountedEquipmentInstance[] | undefined {
  const unresolvedSet = new Set(unresolvedIds ?? []);
  const ammoFlagById = new Map<string, boolean | undefined>();
  for (const item of serializedEquipment) {
    if (item.isAmmo !== undefined) {
      ammoFlagById.set(item.id, item.isAmmo);
    }
  }

  const resolved: IMountedEquipmentInstance[] = [];
  for (const item of mappedEquipment) {
    if (unresolvedSet.has(item.equipmentId)) {
      const catalogWeight = resolveBundledCatalogWeight(
        item.equipmentId,
        techBase,
        tonnage,
        ammoFlagById.get(item.equipmentId),
      );
      if (catalogWeight === undefined) {
        return undefined;
      }
      resolved.push({ ...item, weight: catalogWeight });
      continue;
    }
    if (
      !isComponentWeightManagedEquipment(item) &&
      !isValidWeight(item.weight)
    ) {
      return undefined;
    }
    resolved.push(item);
  }
  return resolved;
}
