import type { IEditableMech } from '@/services/construction/editableMech.types';
import type { IEditableMechProjectionInput } from '@/services/construction/editableMechProjection';
import type { IUnitConfig } from '@/services/printing/recordsheet/types';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { IMechCrewSeat } from '@/types/pilot/MechCrewSeats';
import type { UnitState } from '@/unit-editor/unitState';

import {
  buildEditableArmorAllocation,
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { LOCATION_SLOT_COUNTS } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { getLocationsForConfig } from '@/types/construction/mechConfigHelpers';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { buildMechCrew } from '@/types/pilot/MechCrewSeats';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { totalJumpMP } from '@/utils/construction/frankenJump';
import {
  getFixedSlotNames,
  type ArmActuatorConfig,
} from '@/utils/construction/slotOperations/topology';
import { joinPairedSlotTexts } from '@/utils/construction/superheavyAmmoPairs';
import { frameSlotSheetName } from '@/utils/equipment/frameSlots';
import { designQuirkFacts } from '@/utils/serialization/designQuirks';

import {
  buildRecordSheetUnitIdentity,
  type RecordSheetUnitIdentityInput,
} from '../preview/recordSheetUnitIdentity';

/**
 * What the record sheet reads from the unit: the BV projection input (every field, as the one owner
 * `buildEditableMechProjectionInput` picks it, so the sheet cannot drop one the status bar passes)
 * plus the fields only the sheet needs. Engine and gyro are narrowed to their enums for the
 * critical-slot table. Build one with `usePreviewUnitState` (or pass any `UnitState`).
 */
export interface PreviewUnitState extends IEditableMechProjectionInput {
  readonly rulesLevel: RecordSheetUnitIdentityInput['rulesLevel'];
  readonly year: RecordSheetUnitIdentityInput['year'];
  readonly role?: string;
  readonly engineType: EngineType;
  readonly gyroType: GyroType;
  readonly enhancement: string | null | undefined;
  readonly armActuators?: ArmActuatorConfig;
  readonly crewSeats?: readonly IMechCrewSeat[];
  readonly quirks?: UnitState['quirks'];
  readonly namedWeaponQuirks?: UnitState['namedWeaponQuirks'];
}

type CriticalSlot = {
  content: string;
  isSystem?: boolean;
  equipmentId?: string;
} | null;

export function buildEditableMech(
  state: PreviewUnitState,
  walkMP: number,
): IEditableMech {
  return projectEditableMech(buildEditableMechProjectionInput(state), walkMP);
}

export function buildCriticalSlotsFromEquipment(
  equipment: readonly IMountedEquipmentInstance[],
  configuration: MechConfiguration,
  engineType: EngineType,
  engineRating: number,
  gyroType: GyroType,
  armActuators?: ArmActuatorConfig,
  cockpitType?: string,
): Record<string, CriticalSlot[]> {
  const result: Record<string, CriticalSlot[]> = {};

  getLocationsForConfig(configuration).forEach((location) => {
    const slots = new Array<CriticalSlot>(LOCATION_SLOT_COUNTS[location]).fill(
      null,
    );
    getFixedSlotNames(
      location,
      engineType,
      engineRating,
      gyroType,
      armActuators,
      cockpitType,
      configuration,
    ).forEach((name, index) => {
      slots[index] = { content: name, isSystem: true };
    });
    result[location] = slots;
  });

  equipment.forEach((eq) => {
    if (!eq.location || !eq.slots?.length || !result[eq.location]) {
      return;
    }

    eq.slots.forEach((slotIndex) => {
      if (slotIndex >= result[eq.location as string].length) {
        return;
      }

      if (!result[eq.location as string][slotIndex]?.isSystem) {
        // A superheavy slot can hold a second ammunition bin.
        const first = result[eq.location as string][slotIndex]?.content;
        result[eq.location as string][slotIndex] = {
          content: first ? joinPairedSlotTexts(first, eq.name) : eq.name,
          isSystem: false,
          equipmentId: eq.instanceId,
        };
      }
    });
  });

  return result;
}

/** The mounts with their armor and structure type slots named as printed. */
function withSheetNames({
  equipment,
  techBase,
  techBaseMode,
}: PreviewUnitState): readonly IMountedEquipmentInstance[] {
  const unit = {
    isClan: techBase === TechBase.CLAN,
    isMixed: techBaseMode === TechBaseMode.MIXED,
  };
  return equipment.map((item) => {
    const name = frameSlotSheetName(item.equipmentId, unit);
    return name ? { ...item, name } : item;
  });
}

export function buildPreviewUnitConfig(
  state: PreviewUnitState,
  walkMP: number,
  runMP: number,
  battleValue: number | undefined,
): IUnitConfig {
  const crew = buildMechCrew(
    state.configuration,
    state.tonnage,
    state.crewSeats,
    state.cockpitType,
  );
  return {
    ...buildRecordSheetUnitIdentity({ ...state, id: 'preview' }),
    ...(crew ? { crew } : {}),
    ...designQuirkFacts(state),
    role: state.role,
    configuration: state.configuration,
    cockpitType: state.cockpitType,
    engine: {
      type: state.engineType,
      rating: state.engineRating,
    },
    gyro: {
      type: state.gyroType,
    },
    structure: {
      type: state.internalStructureType,
      ...(state.frankenStructure?.locationTonnage
        ? { locationTonnage: state.frankenStructure.locationTonnage }
        : {}),
    },
    armor: {
      type: state.armorType,
      allocation: buildEditableArmorAllocation(state.armorAllocation),
    },
    heatSinks: {
      type: state.heatSinkType,
      count: state.heatSinkCount,
    },
    movement: {
      walkMP,
      runMP,
      // As MegaMekLab prints it: the jets' jump and a partial wing's.
      jumpMP: totalJumpMP(state),
      // The quick sheet names the jets beside that total.
      ...(totalJumpMP(state) > (state.jumpMP ?? 0) && {
        jumpJets: state.jumpMP ?? 0,
      }),
    },
    equipment: state.equipment.map((eq) => ({
      id: eq.instanceId,
      equipmentId: eq.equipmentId,
      name: eq.name,
      location: eq.location || 'Unassigned',
      heat: eq.heat || 0,
      damage: '-',
      ranges: undefined,
      isWeapon: eq.category.toLowerCase().includes('weapon'),
      isAmmo: eq.category === EquipmentCategory.AMMUNITION,
      ammoCount: undefined,
      slots: eq.slots ? [...eq.slots] : undefined,
    })),
    criticalSlots: buildCriticalSlotsFromEquipment(
      withSheetNames(state),
      state.configuration,
      state.engineType,
      state.engineRating,
      state.gyroType,
      state.armActuators,
      state.cockpitType,
    ),
    enhancements: state.enhancement ? [state.enhancement] : [],
    battleValue,
  };
}
