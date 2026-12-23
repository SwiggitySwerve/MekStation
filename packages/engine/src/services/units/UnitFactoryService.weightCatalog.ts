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
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { TechBase } from '@/types/enums/TechBase';
import vocabulary from '@/types/formats/mtf-component-vocabulary.json';
import { isVariableCatalogWeight } from '@/utils/construction/catalogWeight';
import { isAmmunitionEquipmentId } from '@/utils/construction/equipmentBV/catalogLoader';
import {
  getAmmunitionWeightEntry,
  getEquipmentEntry,
} from '@/utils/construction/equipmentBVResolver';
import { RetainedMountCounts } from '@/utils/construction/retainedMountCounts';
import { isComponentWeightManagedEquipment } from '@/utils/equipment/equipmentWeightAccounting';
import { parsePipeSeparatedCritEntry } from '@/utils/physical/criticalSlotUtils';
import { isValidWeight } from '@/utils/physical/weightUtils';

import type { ISourceOnlyCriticalSlot } from './unitLoaderService/criticalSlotRecognitionTypes';

import { parseCriticalSlotToken } from './unitLoaderService/equipmentResolution';

const CRITICAL_SLOT_VOCABULARY_BY_SPELLING: ReadonlyMap<
  string,
  { readonly id: string; readonly mountAs?: string }
> = new Map(
  vocabulary.criticalSlotEquipment.flatMap((row) =>
    row.spellings.map(
      (spelling) =>
        [
          spelling,
          { id: row.id, ...(row.mountAs ? { mountAs: row.mountAs } : {}) },
        ] as const,
    ),
  ),
);

function isRetainedOwnerAmmoToken(token: string): boolean {
  return (
    parsePipeSeparatedCritEntry(token).length === 2 ||
    /^Clan Ammo SC Mortar-(1|2|4|8)$/i.test(token) ||
    /^CLArrowIVClusterAmmo$/i.test(token) ||
    /^IS Ammo MML-\d+ [LS]RM Artemis-capable$/i.test(token) ||
    /^(?:is|cl)fluidgun ammo$/i.test(token) ||
    /^(?:is|cl) ammo nail\/rivet - full$/i.test(token)
  );
}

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

/**
 * When `EquipmentLookupService` has not been async-initialized, its fallback
 * arrays for ammunition, electronics, and misc equipment are empty, so
 * critical-slot-only bins and CASE/electronics remain in `sourceOnlySlots`.
 * Weigh those exact cells from the synchronous bundled official catalog using
 * `RetainedMountCounts`, failing closed (`Number.NaN`) on any unweighable entry.
 */
export function computeUninitializedCriticalSlotWeight(
  sourceOnlySlots: readonly ISourceOnlyCriticalSlot[],
  tonnage: number,
): number {
  if (
    getEquipmentLookupService().isInitialized() ||
    sourceOnlySlots.length === 0
  ) {
    return 0;
  }

  const counts = new RetainedMountCounts(tonnage);
  let total = 0;

  for (const cell of sourceOnlySlots) {
    const { lookupToken } = parseCriticalSlotToken(cell.text);
    if (!lookupToken || isRetainedOwnerAmmoToken(lookupToken)) continue;

    if (isAmmunitionEquipmentId(lookupToken)) {
      const ammo = getAmmunitionWeightEntry(lookupToken);
      if (!ammo || ammo.weight === undefined || !isValidWeight(ammo.weight)) {
        return Number.NaN;
      }
      if (counts.complete(cell.location, ammo.id, ammo.criticalSlots ?? 1)) {
        total += ammo.weight;
      }
      continue;
    }

    const vocabRow = CRITICAL_SLOT_VOCABULARY_BY_SPELLING.get(lookupToken);
    if (vocabRow) {
      const entry = getEquipmentEntry(vocabRow.mountAs ?? vocabRow.id);
      if (
        !entry ||
        isVariableCatalogWeight(entry) ||
        entry.weight === undefined ||
        !isValidWeight(entry.weight) ||
        !entry.criticalSlots ||
        entry.criticalSlots <= 0
      ) {
        return Number.NaN;
      }
      if (counts.complete(cell.location, entry.id, entry.criticalSlots)) {
        total += entry.weight;
      }
    }
  }

  return total;
}
