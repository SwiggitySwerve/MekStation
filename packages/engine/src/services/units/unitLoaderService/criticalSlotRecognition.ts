import { equipmentNameResolver } from '@/services/conversion/EquipmentNameResolver';
import {
  LOCATION_SLOT_COUNTS,
  type MechLocation,
} from '@/types/construction/CriticalSlotAllocation';
import { isValidLocationForConfig } from '@/types/construction/mechConfigHelpers';
import { type IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import vocabulary from '@/types/formats/mtf-component-vocabulary.json';
import { representedCriticalSlots } from '@/utils/construction/slotOperations/parts';
import { getFixedSlotNames } from '@/utils/construction/slotOperations/topology';

import type {
  ICriticalSlotRecognitionInput,
  ICriticalSlotRecognitionResult,
  IRecognizedCriticalEntry,
  ISourceOnlyCriticalSlot,
} from './criticalSlotRecognitionTypes';

import {
  getCriticalSlotMarker,
  isExactCriticalSlotMarker,
} from './criticalSlotGrid';
import { classifyCriticalSlotRecoveryKind } from './criticalSlotNoticeEffects';
import {
  type IResolvedCriticalSlot,
  resolveCriticalSlots,
} from './criticalSlotResolution';
import { isPreservableMobility } from './distributedEnhancementRecovery';
import { isSourcePhysicalWeapon } from './sourceWeaponMounts';

/**
 * Keep each safe source cell independently. Each cell must lie in
 * range in a location of the unit's configuration, off every fixed system
 * slot, and not be a configuration system; a marker must use its exact
 * spelling. Other tokens, including unknown ones, are opaque.
 */
export function sourceOnlyCriticalSlotsOf(
  missing: readonly IRecognizedCriticalEntry[],
  input: ICriticalSlotRecognitionInput,
): readonly ISourceOnlyCriticalSlot[] {
  const systems = input.systems;
  const configuration = systems?.configuration;
  if (!systems || configuration === undefined || missing.length === 0)
    return [];
  const fixedByLocation = new Map<MechLocation, ReadonlyMap<number, string>>();
  const fixedAt = (location: MechLocation) => {
    let fixed = fixedByLocation.get(location);
    if (!fixed) {
      fixed = getFixedSlotNames(
        location,
        systems.engineType,
        systems.engineRating,
        systems.gyroType,
        systems.armActuators,
        systems.cockpitType,
        configuration,
      );
      fixedByLocation.set(location, fixed);
    }
    return fixed;
  };
  const preservable = (cell: IRecognizedCriticalEntry) =>
    cell.kind !== 'configuration-system' &&
    isValidLocationForConfig(cell.location, configuration) &&
    cell.slot < LOCATION_SLOT_COUNTS[cell.location] &&
    !fixedAt(cell.location).has(cell.slot) &&
    ((cell.kind !== 'armor-marker' && cell.kind !== 'structure-marker') ||
      isExactCriticalSlotMarker(cell.text));
  const mobility = missing.filter((cell) => cell.kind === 'mobility');
  const keepMobility =
    mobility.every(preservable) && isPreservableMobility(mobility, input);
  return missing
    .filter((cell) =>
      cell.kind === 'mobility' ? keepMobility : preservable(cell),
    )
    .map(({ text, location, slot, kind }) => ({
      text,
      location,
      slot,
      kind,
    }));
}

/** PR-D crit-only equipment rows, keyed by the exact resolved equipment id. */
export const criticalSlotEquipmentRows: ReadonlyMap<
  string,
  { readonly spellings: readonly string[]; readonly mountAs?: string }
> = new Map(vocabulary.criticalSlotEquipment.map((row) => [row.id, row]));

/** `mountAs` id -> the registry-stub id its native cells resolve to. */
export const stubIdByMountAs: ReadonlyMap<string, string> = new Map(
  [...criticalSlotEquipmentRows].flatMap(([id, row]) =>
    row.mountAs ? [[row.mountAs, id] as const] : [],
  ),
);

/** Exact resolved id AND exact listed native spelling: a spelling the
 * resolver merely maps onto a row id (CLCASE -> IS case) is not admitted. */
function isVocabularyEquipment(
  equipmentId: string | undefined,
  lookupToken: string,
): boolean {
  return (
    !!equipmentId &&
    !!criticalSlotEquipmentRows
      .get(equipmentId)
      ?.spellings.includes(lookupToken)
  );
}

export function refreshCriticalSlotCoverage(
  cells: readonly IRecognizedCriticalEntry[],
  equipment: readonly IMountedEquipmentInstance[],
): ICriticalSlotRecognitionResult {
  const represented = representedCriticalSlots(equipment);
  const refreshed = cells.map((cell) => ({
    ...cell,
    represented: represented.get(cell.location)?.has(cell.slot) ?? false,
  }));
  return {
    cells: refreshed,
    missing: refreshed.filter((cell) => !cell.represented),
  };
}

export function recognizeResolvedCriticalSlotEntries(
  input: ICriticalSlotRecognitionInput,
  resolvedByLocation: ReadonlyMap<
    MechLocation,
    readonly IResolvedCriticalSlot[]
  >,
): ICriticalSlotRecognitionResult {
  const cells: IRecognizedCriticalEntry[] = [];
  for (const [location, slots] of resolvedByLocation) {
    const systems = input.systems;
    const fixed = systems
      ? getFixedSlotNames(
          location,
          systems.engineType,
          systems.engineRating,
          systems.gyroType,
          systems.armActuators,
          systems.cockpitType,
          systems.configuration,
        )
      : undefined;
    for (const slot of slots) {
      const { text, parsedToken, index } = slot;
      if (
        !text ||
        !parsedToken ||
        equipmentNameResolver.isSystemComponent(parsedToken.lookupToken) ||
        text === fixed?.get(index)
      )
        continue;
      const kind = classifyCriticalSlotRecoveryKind({
        markerKind: getCriticalSlotMarker(parsedToken.lookupToken)?.kind,
        heatSink: !!slot.heatSinkType,
        equipmentCategory: slot.equipmentDef?.category,
        equipmentId: slot.equipmentId,
        physicalWeapon: isSourcePhysicalWeapon(slot.equipmentId ?? ''),
        lookupToken: parsedToken.lookupToken,
        equipmentName: slot.equipmentDef?.name,
        vocabularyEquipment: isVocabularyEquipment(
          slot.equipmentId,
          parsedToken.lookupToken,
        ),
      });
      cells.push({
        text,
        location,
        slot: index,
        parsedToken,
        lookupToken: parsedToken.lookupToken,
        equipmentId: slot.equipmentId,
        definition: slot.equipmentDef,
        pairedDefinition: slot.pairedDef,
        kind,
        effect:
          kind === 'armor-marker' || kind === 'structure-marker'
            ? 'placement-only'
            : kind === 'unclassified'
              ? 'unknown'
              : 'equipment-or-ability',
        isRearMounted: parsedToken.isRearMounted,
        isOmniPodMounted: parsedToken.isOmniPodMounted,
        represented: false,
      });
    }
  }
  return refreshCriticalSlotCoverage(cells, input.equipment);
}

/** The sole source-cell recogniser; kind recognition does not imply recovery. */
export function recognizeCriticalSlotEntries(
  input: ICriticalSlotRecognitionInput,
): ICriticalSlotRecognitionResult {
  return recognizeResolvedCriticalSlotEntries(
    input,
    resolveCriticalSlots(
      input.criticalSlots,
      input.unitTechBase,
      input.unitTechBaseMode,
      input.tonnage,
    ),
  );
}
