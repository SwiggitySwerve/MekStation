import type { ISourceOnlyCriticalSlot } from '@/services/units/unitLoaderService/criticalSlotRecognitionTypes';
import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import type { EngineType } from '@/types/construction/EngineType';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import type { ISerializedStructure } from '@/types/unit/UnitSerialization';

import { parseCriticalSlotToken } from '@/services/units/unitLoaderService/equipmentResolution';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { TechBase } from '@/types/enums/TechBase';
import { calculateEnhancementWeight } from '@/utils/equipment/enhancementEquipmentUtils';
import { JUMP_JET_EQUIPMENT_IDS } from '@/utils/equipment/equipmentConstants';

import { placedJetWeight } from './frankenMek';
import { jumpCountsWing } from './mechMovement';
import { calculateJumpJetWeight, JumpJetType } from './movementCalculations';
import {
  getRetainedSystemWeightBreakdown,
  type RetainedSystemWeightBreakdown,
} from './retainedSystemWeight';
import { representedCriticalSlots } from './slotOperations/parts';
import { roundSupportComponentWeight } from './vehicle/supportRounding';

export interface RetainedEquipmentWeightInput {
  readonly tonnage: number;
  readonly engineWeight: number;
  readonly engineType: EngineType;
  readonly techBase: TechBase;
  readonly configuration: MechConfiguration;
  readonly sourceOnlySlots: readonly ISourceOnlyCriticalSlot[];
  readonly equipment: readonly IMountedEquipmentInstance[];
  readonly originalEquipment?: readonly IMountedEquipmentInstance[];
  readonly criticalSlots: IRawSerializedUnit['criticalSlots'];
  readonly frankenStructure?: ISerializedStructure;
  readonly sourceMovement?: IRawSerializedUnit['movement'];
}

// Source-only cells exclude every represented slot. Count a distributed
// installation once, even when it spans several locations. Each UMU is a
// separate single-slot installation (MiscType.java:496-503,867-890, 48fcb2f64).
function movementSystems(slots: readonly ISourceOnlyCriticalSlot[]) {
  const names = new Set<string>();
  const umu: MechLocation[] = [];
  let improved = 0,
    prototype = 0,
    standard = 0,
    booster = 0;
  for (const cell of slots) {
    if (cell.kind !== 'mobility' && cell.kind !== 'unclassified') continue;
    const { lookupToken, parameters } = parseCriticalSlotToken(cell.text);
    const name = lookupToken.toLowerCase();
    names.add(name);
    if (name === 'umu') umu.push(cell.location);
    if (name === 'improved jump jet') improved++;
    if (name === 'isprototypeimprovedjumpjet') prototype++;
    if (name === 'jump jet') standard++;
    if (
      name.startsWith('mechanicaljumpbooster:size:') &&
      parameters.size?.value &&
      parameters.size.value > 0
    )
      booster = parameters.size.value;
  }
  return { names, umu, improved, prototype, standard, booster };
}

type MovementSystems = ReturnType<typeof movementSystems>;

// Pinned MegaMek 48fcb2f64 MiscType.java:496-503,528-543,684-701.
// The MASC and wing tokens specify equipment tech even on mixed chassis.
function retainedMovementWeight(
  input: RetainedEquipmentWeightInput,
  systems: MovementSystems,
) {
  const { tonnage, engineWeight, equipment } = input;
  const { names, umu, booster } = systems;
  const placed = new Set(equipment.map((item) => item.equipmentId));
  let weight = placedJetWeight(
    tonnage,
    input.frankenStructure,
    umu,
    JumpJetType.STANDARD,
  );
  if (booster)
    weight += calculateJumpJetWeight(tonnage, booster, JumpJetType.MECHANICAL);
  if (
    !placed.has('masc') &&
    !placed.has('clan-masc') &&
    (names.has('ismasc') || names.has('clmasc'))
  ) {
    weight += calculateEnhancementWeight(
      MovementEnhancementType.MASC,
      tonnage,
      names.has('clmasc') ? TechBase.CLAN : TechBase.INNER_SPHERE,
      engineWeight,
    );
  }
  if (!placed.has('supercharger') && names.has('supercharger')) {
    weight += calculateEnhancementWeight(
      MovementEnhancementType.SUPERCHARGER,
      tonnage,
      input.techBase,
      engineWeight,
    );
  }
  if (
    !placed.has('partial-wing') &&
    !placed.has('clan-partial-wing') &&
    (names.has('ispartialwing') || names.has('clpartialwing'))
  ) {
    weight += calculateEnhancementWeight(
      MovementEnhancementType.PARTIAL_WING,
      tonnage,
      names.has('clpartialwing') ? TechBase.CLAN : TechBase.INNER_SPHERE,
      engineWeight,
    );
  }
  if (!placed.has('tracks') && names.has('tracks'))
    weight += roundSupportComponentWeight(tonnage * 0.1, tonnage, false);
  if (!placed.has('quadvee-wheels') && names.has('quadvee wheels'))
    weight += roundSupportComponentWeight(tonnage * 0.15, tonnage, false);
  return weight;
}

export function getRetainedEquipmentWeightBreakdown(
  input: RetainedEquipmentWeightInput,
  jumpMP: number,
  jumpJetType: JumpJetType,
): {
  readonly retainedEquipmentWeight: number;
  readonly terms: RetainedSystemWeightBreakdown;
  readonly jets: { readonly count: number; readonly type: JumpJetType };
} {
  const occupied = representedCriticalSlots(input.equipment);
  const retained = {
    ...input,
    sourceOnlySlots: input.sourceOnlySlots.filter(
      (cell) => !occupied.get(cell.location)?.has(cell.slot),
    ),
  };
  const systems = movementSystems(retained.sourceOnlySlots);
  const movementMisc = retainedMovementWeight(retained, systems);
  const systemTerms = getRetainedSystemWeightBreakdown(retained);
  const terms: RetainedSystemWeightBreakdown = {
    miscEquipment: movementMisc + systemTerms.miscEquipment,
    ammo: systemTerms.ammo,
    powerAmplifiers: systemTerms.powerAmplifiers,
    armoredComponents: systemTerms.armoredComponents,
  };
  return {
    retainedEquipmentWeight:
      terms.miscEquipment +
      terms.ammo +
      terms.powerAmplifiers +
      terms.armoredComponents,
    terms,
    jets: installedJumpJets(retained, systems, jumpMP, jumpJetType),
  };
}

/** The jet a source cell holds, if it holds one. */
export function sourceJumpJetType(text: string): JumpJetType | undefined {
  switch (parseCriticalSlotToken(text).lookupToken.toLowerCase()) {
    case 'jump jet':
    case 'isprototypejumpjet':
      return JumpJetType.STANDARD;
    case 'improved jump jet':
      return JumpJetType.IMPROVED;
    case 'isprototypeimprovedjumpjet':
      return JumpJetType.PROTOTYPE_IMPROVED;
    default:
      return undefined;
  }
}

/** The location of each placed jump jet: mounted jets, then source-only cells
 * (an improved jet fills two cells). */
export function installedJumpJetLocations(
  equipment: readonly IMountedEquipmentInstance[],
  sourceOnlySlots: readonly ISourceOnlyCriticalSlot[] = [],
): MechLocation[] {
  const mounted = equipment.flatMap((item) =>
    item.location && JUMP_JET_EQUIPMENT_IDS.includes(item.equipmentId)
      ? [item.location]
      : [],
  );
  const occupied = representedCriticalSlots(equipment);
  const improvedCells = new Map<MechLocation, number>();
  const source = sourceOnlySlots.flatMap((cell) => {
    if (occupied.get(cell.location)?.has(cell.slot)) return [];
    const type = sourceJumpJetType(cell.text);
    if (!type) return [];
    if (type !== JumpJetType.IMPROVED) return [cell.location];
    const cells = (improvedCells.get(cell.location) ?? 0) + 1;
    improvedCells.set(cell.location, cells);
    return cells % 2 === 0 ? [cell.location] : [];
  });
  return [...mounted, ...source];
}

/** Only intact, unchanged source layouts can refine a movement summary.
 * Wing bonuses and underwater MP are not extra mounted jump jets.
 * MiscType.java:867-890,1924-1933 (48fcb2f64). */
function installedJumpJets(
  input: RetainedEquipmentWeightInput,
  systems: MovementSystems,
  jumpMP: number,
  jumpJetType: JumpJetType,
) {
  const selected = { count: jumpMP, type: jumpJetType };
  if (
    !jumpMP ||
    jumpJetType !== JumpJetType.STANDARD ||
    // A changed jump keeps its own count. The jets beside a wing that the
    // file counted in are no change.
    (input.sourceMovement &&
      jumpMP !== input.sourceMovement.jump &&
      !jumpCountsWing(jumpMP, input.sourceMovement.jump ?? 0, input.tonnage)) ||
    input.equipment.some((item) =>
      JUMP_JET_EQUIPMENT_IDS.includes(item.equipmentId),
    )
  )
    return selected;
  const { names, standard, improved, prototype, umu } = systems;
  const kinds = [standard, improved, prototype].filter(Boolean).length;
  if (kinds === 0 && umu.length === jumpMP)
    return { count: 0, type: jumpJetType };
  if (improved % 2 !== 0 || kinds > 1) return selected;
  const count = improved / 2 + prototype + standard;
  const wing = names.has('clpartialwing') || names.has('ispartialwing');
  if (
    count > 0 &&
    (count === jumpMP || (wing && jumpCountsWing(count, jumpMP, input.tonnage)))
  ) {
    return {
      count,
      type: improved
        ? JumpJetType.IMPROVED
        : prototype
          ? JumpJetType.PROTOTYPE_IMPROVED
          : JumpJetType.STANDARD,
    };
  }
  return selected;
}
