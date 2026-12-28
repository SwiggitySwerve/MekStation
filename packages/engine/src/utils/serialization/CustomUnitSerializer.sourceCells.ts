import type { ISourceOnlyCriticalSlot } from '@/services/units/unitLoaderService/criticalSlotRecognitionTypes';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { UnitState } from '@/unit-editor/unitState';

import {
  keptSourceCells,
  matchSourceMounts,
  type IMechBVContext,
} from '@/services/construction/editableMechProjection';
import { getMTFCriticalSlotSystemIdentity } from '@/services/conversion/MTFVocabulary';
import { getCriticalSlotsForLocation } from '@/services/units/unitLoaderService/criticalSlotGrid';
import { classifyCriticalSlotNoticeEntry } from '@/services/units/unitLoaderService/criticalSlotNoticeGroups';
import { CriticalSlotEntrySubkind } from '@/services/units/unitLoaderService/criticalSlotNoticeTypes';
import {
  getMountedEquipmentSourceToken,
  parseCriticalSlotToken,
} from '@/services/units/unitLoaderService/equipmentResolution';
import {
  installedMovementEnhancement,
  mapMovementConfiguration,
} from '@/services/units/unitLoaderService/movementConfiguration';
import { deriveHeatSinkState } from '@/services/units/unitLoaderService/normalizeUnitConfiguration';
import {
  LOCATION_SLOT_COUNTS,
  MechLocation,
} from '@/types/construction/CriticalSlotAllocation';
import {
  type GyroType,
  getGyroDefinition,
} from '@/types/construction/GyroType';
import { openedJumpJets } from '@/utils/construction/frankenJump';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';
import { syncFrankenStructureToChassis } from '@/utils/construction/structureCalculations';

/** System identity of a topology fixed-slot name; topology names gyros by definition. */
export function getFixedSlotIdentity(
  name: string,
  gyroType: GyroType,
): string | undefined {
  return name === getGyroDefinition(gyroType)?.name
    ? 'gyro'
    : getMTFCriticalSlotSystemIdentity(name);
}

type FixedTopology = ReadonlyMap<MechLocation, ReadonlyMap<number, string>>;

function matchesFrame(state: UnitState, { source }: IMechBVContext): boolean {
  return (
    source.configuration === state.configuration &&
    source.tonnage === state.tonnage
  );
}

function sourceLayout(state: UnitState, context: IMechBVContext) {
  const { source, types } = context;
  const sameFrame = matchesFrame(state, context);
  const sameLayout =
    sameFrame &&
    types.engineType === state.engineType &&
    source.engine?.rating === state.engineRating &&
    types.gyroType === state.gyroType &&
    types.cockpitType === state.cockpitType;
  return (location: MechLocation, engine = false) => {
    const torsoOrHead =
      location === MechLocation.HEAD ||
      location === MechLocation.CENTER_TORSO ||
      location === MechLocation.LEFT_TORSO ||
      location === MechLocation.RIGHT_TORSO;
    return engine || torsoOrHead ? sameLayout : sameFrame;
  };
}

/** Save source evidence only while the selected systems still name that layout. */
export function preserveSourceSystemCells(
  state: UnitState,
  result: Record<string, (string | null)[]>,
  topology: FixedTopology,
): void {
  const context = state.bvContext;
  if (!context) return;
  const { source } = context;
  const unchanged = sourceLayout(state, context);
  const occupied = new Map<MechLocation, Set<number>>();
  for (const item of state.equipment) {
    for (const part of getSlotParts(item)) {
      const slots = occupied.get(part.location) ?? new Set<number>();
      part.slots.forEach((slot) => slots.add(slot));
      occupied.set(part.location, slots);
    }
  }
  for (const [location, fixed] of topology) {
    const entries = getCriticalSlotsForLocation(source.criticalSlots, location);
    if (!entries) continue;
    entries.forEach((token, index) => {
      if (
        !token ||
        index >= LOCATION_SLOT_COUNTS[location] ||
        occupied.get(location)?.has(index)
      )
        return;
      const parsed = parseCriticalSlotToken(token);
      const identity = getMTFCriticalSlotSystemIdentity(parsed.lookupToken);
      if (!identity) return;
      const engine = identity === 'engine';
      if (!unchanged(location, engine)) return;
      if (!engine) {
        const current = fixed.get(index);
        if (
          current === undefined ||
          identity !== getFixedSlotIdentity(current, state.gyroType)
        )
          return;
      }
      const slots = (result[location] ??= Array.from(
        { length: LOCATION_SLOT_COUNTS[location] },
        () => null,
      ));
      slots[index] = token;
    });
  }
}

export class SourceSlotConflict extends Error {}

function changedSlotSystem(
  cell: ISourceOnlyCriticalSlot,
  state: UnitState,
  context: IMechBVContext,
): string | undefined {
  const { source, equipment, types } = context;
  if (cell.kind === 'heat-sink') {
    if (
      types.heatSinkType !== state.heatSinkType ||
      deriveHeatSinkState(source).heatSinkCount !== state.heatSinkCount
    )
      return 'heat sink';
  }
  // Jump jets and other unresolved tokens can lack an equipment id. The
  // notice classifier understands those source spellings as well.
  if (cell.kind !== 'mobility' && cell.kind !== 'unclassified') return;
  const movement = mapMovementConfiguration(source.movement);
  const jumpChanged =
    openedJumpJets(
      {
        frankenStructure: source.structure,
        equipment,
        bvContext: context,
        tonnage: state.tonnage,
      },
      movement.jumpMP,
    ) !== state.jumpMP || movement.jumpJetType !== state.jumpJetType;
  const enhancementChanged =
    installedMovementEnhancement(
      movement.enhancement,
      equipment,
      state.techBase,
    ) !== state.enhancement;
  if (!jumpChanged && !enhancementChanged) return;
  switch (classifyCriticalSlotNoticeEntry(cell, source).subkind) {
    case CriticalSlotEntrySubkind.IMPROVED_JETS:
    case CriticalSlotEntrySubkind.STANDARD_JETS:
      if (jumpChanged) return 'jump movement';
      break;
    case CriticalSlotEntrySubkind.TSM:
    case CriticalSlotEntrySubkind.MASC:
    case CriticalSlotEntrySubkind.SUPERCHARGER:
    case CriticalSlotEntrySubkind.PARTIAL_WING:
      if (enhancementChanged) return 'movement enhancement';
  }
  return undefined;
}

/** A donor tonnage edit does not move structure slots. Verify the entire
 * donor layout against the chassis edit owner before keeping those markers. */
function hasSyncedDonors(
  state: UnitState,
  { source, types }: IMechBVContext,
): boolean {
  const donor = source.structure;
  const current = state.frankenStructure;
  if (
    !donor?.locationTonnage ||
    !current?.locationTonnage ||
    source.configuration !== state.configuration ||
    types.internalStructureType !== state.internalStructureType ||
    current.type !== donor.type
  )
    return false;
  const expected = syncFrankenStructureToChassis(
    donor,
    source.tonnage,
    state.tonnage,
    state.configuration,
  );
  const same = (
    a: Readonly<Record<string, number | string>> = {},
    b: Readonly<Record<string, number | string>> = {},
  ) =>
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([key, value]) => b[key] === value);
  return (
    same(expected.locationTonnage, current.locationTonnage) &&
    same(expected.typeByLocation, current.typeByLocation)
  );
}

/** Only unrepresented cells belong here. Removed editor mounts stay removed. */
export function preserveSourceOnlyCells(
  state: UnitState,
  result: Record<string, (string | null)[]>,
  purpose: 'document' | 'fingerprint',
  topology: FixedTopology,
): void {
  const context = state.bvContext;
  if (!context?.sourceOnlySlots?.length) return;
  const sameFrame = matchesFrame(state, context);
  const syncedDonors = !sameFrame && hasSyncedDonors(state, context);
  for (const cell of keptSourceCells(state)) {
    const { location, slot, text } = cell;
    const conflict = changedSlotSystem(cell, state, context);
    if (
      conflict ||
      (!sameFrame && !(syncedDonors && cell.kind === 'structure-marker')) ||
      // The writer deliberately leaves implicit engine cells null.
      // Only a free cell in the current topology can hold a source token.
      topology.get(location)?.has(slot) !== false ||
      !Number.isInteger(slot) ||
      slot < 0 ||
      slot >= LOCATION_SLOT_COUNTS[location] ||
      getCriticalSlotsForLocation(context.source.criticalSlots, location)?.[
        slot
      ] !== text ||
      result[location]?.[slot] != null
    ) {
      // Transient conflicts must not break dirty checks or prevent draft recovery.
      if (purpose === 'fingerprint') continue;
      throw new SourceSlotConflict(
        `The ${conflict ?? 'layout'} edit conflicts with read-only ${text} at ${location}, slot ${slot + 1}. Your draft remains open.`,
      );
    }
    const slots = (result[location] ??= Array.from(
      { length: LOCATION_SLOT_COUNTS[location] },
      () => null,
    ));
    slots[slot] = text;
  }
}

/** Keep source mounting facts only on that surviving mount's original cell. */
function getMountedSourceCellToken(
  state: UnitState,
  mount: IMountedEquipmentInstance,
  location: MechLocation,
  slot: number,
  sourceToken: string | null | undefined,
): string | undefined {
  if (!sourceToken) return undefined;
  const originals = state.bvContext?.equipment ?? [];
  const original =
    originals[
      matchSourceMounts(originals, state.equipment, getSlotParts).indexOf(mount)
    ];
  if (
    !original ||
    !getSlotParts(original).some(
      (part) => part.location === location && part.slots.includes(slot),
    )
  )
    return undefined;
  return getMountedEquipmentSourceToken(
    mount,
    sourceToken,
    state.techBase,
    state.techBaseMode,
  );
}

/** Retain turret and armor markers without replacing the writer's existing equipment spelling. */
export function getMountedSourceSystemSuffix(
  state: UnitState,
  mount: IMountedEquipmentInstance,
  location: MechLocation,
  slot: number,
): string {
  const sourceToken = getCriticalSlotsForLocation(
    state.bvContext?.source.criticalSlots,
    location,
  )?.[slot];
  if (!sourceToken) return '';
  const { isArmored, isTurretMounted } = parseCriticalSlotToken(sourceToken);
  if (
    (!isArmored && !isTurretMounted) ||
    !getMountedSourceCellToken(state, mount, location, slot, sourceToken)
  )
    return '';
  // MtfFile.java:1010-1021 at 48fcb2f64 reads armor before the turret and rear markers.
  return (isTurretMounted ? ' (T)' : '') + (isArmored ? ' (ARMORED)' : '');
}

/** The projection clears source rear markers when a mount's live flag changes. */
export function getMountedRearSuffix(
  state: UnitState,
  mount: IMountedEquipmentInstance,
  location: MechLocation,
  slot: number,
  projectedToken: string | null | undefined,
): string {
  if (mount.isRearMounted) return ' (R)';
  const token = getMountedSourceCellToken(
    state,
    mount,
    location,
    slot,
    projectedToken,
  );
  return token && parseCriticalSlotToken(token).isRearMounted ? ' (R)' : '';
}
