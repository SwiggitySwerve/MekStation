import type { AerospaceState } from '@/stores/aerospaceState';
import type { UnitState } from '@/stores/unitState';
import type { VehicleState } from '@/stores/vehicleState';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type {
  ISerializedArmor,
  ISerializedEquipment,
  ISerializedUnit,
} from '@/types/unit/UnitSerialization';

import {
  buildEditableMechBVInput,
  buildEditableMechProjectionInput,
  type IMechBVContext,
  keepSourceValue,
  projectEditableMech,
  projectMechArmorIdentity,
} from '@/services/construction/editableMechProjection';
import {
  blkEngineName,
  encodeBlkEngine,
} from '@/services/conversion/blkEngineIdentity';
import { getMTFCriticalSlotSystemToken } from '@/services/conversion/MTFVocabulary';
import { serializeVehicleTurretContext } from '@/services/conversion/vehicleTurretContext';
import { aerospaceContractArc } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { sidedArmorTechBase } from '@/services/units/unitLoaderService/componentMappers';
import { getCriticalSlotsForLocation } from '@/services/units/unitLoaderService/criticalSlotEquipment';
import { getMountedAmmoSourceToken } from '@/services/units/unitLoaderService/equipmentResolution';
import {
  createLinkedAmmoWriter,
  createSourceMountLinkWriter,
} from '@/services/units/unitLoaderService/mountInstanceId';
import { getCockpitSourceTag } from '@/types/construction/CockpitType';
import {
  LOCATION_SLOT_COUNTS,
  MechLocation,
} from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType, NO_GYRO_SOURCE_TAG } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { getLocationsForConfig } from '@/types/construction/MechConfigurationSystem';
import {
  TechBaseComponent,
  TechBaseMode,
  applyUnitTechBaseIdentity,
  serializeComponentTechBases,
  serializeTechBaseMode,
} from '@/types/construction/TechBaseConfiguration';
import {
  VehicleLocation,
  VTOLLocation,
  SuperHeavyVehicleLocation,
} from '@/types/construction/UnitLocation';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { CURRENT_UNIT_SCHEMA_VERSION } from '@/types/contracts/generated/unit.zod';
import { RULES_LEVEL_TAGS as RULES_LEVEL } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { Era } from '@/types/temporal/Era';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { aerospaceEditorSchema } from '@/types/unit/AerospaceSerialization';
import { vehicleEditorSchema } from '@/types/unit/VehicleSerialization';
import { calculateWalkMP } from '@/utils/construction/engineCalculations';
import { isAmmunitionEquipmentId } from '@/utils/construction/equipmentBV/catalogLoader';
import { JumpJetType } from '@/utils/construction/movementCalculations';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';
import { getFixedSlotNames } from '@/utils/construction/slotOperations/topology';
import { getVehicleWeightClass } from '@/utils/construction/vehicle/weightClass';
import { getEraForYear } from '@/utils/temporal/eraUtils';

import { aerospaceSupportSaveFields } from './CustomUnitSerializer.aerospace';
import { crewSeatSaveFields } from './CustomUnitSerializer.crew';
import {
  getFixedSlotIdentity,
  getMountedRearSuffix,
  getMountedSourceSystemSuffix,
  preserveSourceSystemCells,
  preserveSourceOnlyCells,
} from './CustomUnitSerializer.sourceCells';
import { sourceOnlyFacts } from './CustomUnitSerializer.sourceFacts';
import { ARMOR_TYPE, ENGINE_TYPE } from './CustomUnitSerializer.tags';
import { cloneSerializedStructure } from './structureMetadata';

const GYRO_TYPE = {
  [GyroType.STANDARD]: 'STANDARD',
  [GyroType.XL]: 'XL',
  [GyroType.COMPACT]: 'COMPACT',
  [GyroType.HEAVY_DUTY]: 'HEAVY_DUTY',
  [GyroType.SUPERHEAVY]: 'SUPERHEAVY',
  [GyroType.NONE]: NO_GYRO_SOURCE_TAG,
} as const satisfies Readonly<Record<GyroType, string>>;

const STRUCTURE_TYPE = {
  [InternalStructureType.STANDARD]: 'STANDARD',
  [InternalStructureType.ENDO_STEEL_IS]: 'ENDO_STEEL',
  [InternalStructureType.ENDO_STEEL_CLAN]: 'ENDO_STEEL_CLAN',
  [InternalStructureType.ENDO_COMPOSITE]: 'ENDO_COMPOSITE',
  [InternalStructureType.REINFORCED]: 'REINFORCED',
  [InternalStructureType.COMPOSITE]: 'COMPOSITE',
  [InternalStructureType.INDUSTRIAL]: 'INDUSTRIAL',
} as const satisfies Readonly<Record<InternalStructureType, string>>;

const HEAT_SINK_TYPE = {
  [HeatSinkType.SINGLE]: 'SINGLE',
  [HeatSinkType.DOUBLE_IS]: 'DOUBLE',
  [HeatSinkType.DOUBLE_CLAN]: 'DOUBLE_CLAN',
  [HeatSinkType.COMPACT]: 'COMPACT',
  [HeatSinkType.LASER]: 'LASER',
} as const satisfies Readonly<Record<HeatSinkType, string>>;

const JUMP_JET_TYPE = {
  [JumpJetType.STANDARD]: 'STANDARD',
  [JumpJetType.IMPROVED]: 'IMPROVED',
  [JumpJetType.MECHANICAL]: 'MECHANICAL',
} as const satisfies Readonly<Record<JumpJetType, string>>;

export type CustomUnitSaveIdentity = {
  readonly id: string;
  readonly chassis: string;
  readonly variant: string;
  readonly era: Era;
};

/**
 * The era every library save writes: the stored era while the year is the one
 * loaded (GetPut, row 2.2.35), else the era of the year. Editing the year is
 * the only thing that recomputes it.
 */
export function getSaveEra(
  year: number,
  loaded: IMechBVContext['types'] | undefined,
): Era {
  return keepSourceValue(
    year,
    loaded?.year,
    loaded?.era,
    getEraForYear(year) ?? Era.LATE_SUCCESSION_WARS,
  );
}

function serializeArmor(state: UnitState): ISerializedArmor {
  const allocation: ISerializedArmor['allocation'] = {};
  const rearArmor: Readonly<Partial<Record<string, number>>> = {
    [MechLocation.CENTER_TORSO]: state.armorAllocation.centerTorsoRear,
    [MechLocation.LEFT_TORSO]: state.armorAllocation.leftTorsoRear,
    [MechLocation.RIGHT_TORSO]: state.armorAllocation.rightTorsoRear,
  };
  const rearArmorKeys = new Set([
    'centerTorsoRear',
    'leftTorsoRear',
    'rightTorsoRear',
  ]);

  for (const [location, front] of Object.entries(state.armorAllocation)) {
    if (rearArmorKeys.has(location)) {
      continue;
    }
    const rear = rearArmor[location];
    allocation[location] = rear === undefined ? front : { front, rear };
  }

  return {
    ...projectMechArmorIdentity(
      state.armorType,
      state.bvContext,
      ARMOR_TYPE[state.armorType],
    ),
    allocation,
  };
}

function serializeEquipment(
  equipment: readonly IMountedEquipmentInstance[],
  purpose: 'document' | 'fingerprint',
): ISerializedEquipment[] {
  // Fingerprints already carry normalized positional ids, so they keep them;
  // both drop a link the document would drop.
  const idOf = (item: IMountedEquipmentInstance) => item.instanceId;
  const writeLink =
    purpose === 'document'
      ? createSourceMountLinkWriter(equipment, idOf)
      : createLinkedAmmoWriter(equipment, idOf, idOf);
  return equipment.map((item) => {
    const linkedAmmo = writeLink(item.linkedAmmoId);
    const isAmmo = item.category === EquipmentCategory.AMMUNITION;
    return {
      id: item.equipmentId,
      // Use the existing resolution owner's category evidence; unambiguous
      // portable records retain their literal shape without a new marker.
      ...(isAmmo !== isAmmunitionEquipmentId(item.equipmentId)
        ? { isAmmo }
        : {}),
      location: item.location ?? 'Unallocated',
      // Split mounts are reconstructed from the complete critical grid on reopen.
      ...(item.slots && !item.splitSlots ? { slots: [...item.slots] } : {}),
      isRearMounted: item.isRearMounted,
      isRemovable: item.isRemovable,
      isOmniPodMounted: item.isOmniPodMounted,
      ...(linkedAmmo ? { linkedAmmo } : {}),
    };
  });
}

function serializeCriticalSlots(
  state: UnitState,
  walk: number,
  purpose: 'document' | 'fingerprint',
) {
  // Reuse the source-aware projection: editor mounts alone cannot represent
  // original critical-grid details such as the Atlas's rear laser markers.
  const projected = state.bvContext
    ? buildEditableMechBVInput(
        projectEditableMech(buildEditableMechProjectionInput(state), walk),
      ).criticalSlots
    : undefined;
  const result: Record<string, (string | null)[]> = {};
  const locations = getLocationsForConfig(state.configuration);
  // Every document uses the same topology, including a new design's first
  // save. Only the receipt comparison retains the historical arm-only
  // projection of implicit systems on drafts without source context.
  const complete = purpose === 'document' || state.bvContext !== undefined;
  const topology = new Map<MechLocation, ReadonlyMap<number, string>>();
  for (const location of complete
    ? locations
    : [MechLocation.LEFT_ARM, MechLocation.RIGHT_ARM]) {
    if (!locations.includes(location)) continue;
    const fixed = getFixedSlotNames(
      location,
      state.engineType,
      state.gyroType,
      state.armActuators,
      state.cockpitType,
      state.configuration,
    );
    topology.set(location, fixed);
    if (fixed.size === 0) continue;
    const slots: (string | null)[] = Array.from(
      { length: LOCATION_SLOT_COUNTS[location] },
      () => null,
    );
    fixed.forEach((name, index) => {
      if (!complete) {
        slots[index] = name;
        return;
      }
      const identity = getFixedSlotIdentity(name, state.gyroType);
      if (identity === 'engine') return;
      // A topology name without a vocabulary token stays as topology spells it.
      slots[index] = getMTFCriticalSlotSystemToken(identity ?? '') ?? name;
    });
    result[location] = slots;
  }
  preserveSourceSystemCells(state, result, topology);

  for (const item of state.equipment) {
    if (!item.location || !item.slots) continue;
    for (const { location, slots } of getSlotParts(item)) {
      const sourceSlots = getCriticalSlotsForLocation(projected, location);
      const locationSlots =
        result[location] ??
        Array.from({ length: LOCATION_SLOT_COUNTS[location] }, () => null);
      for (const slot of slots) {
        if (slot >= 0 && slot < locationSlots.length) {
          locationSlots[slot] =
            getMountedAmmoSourceToken(
              item,
              sourceSlots?.[slot],
              state.techBase,
              state.techBaseMode,
            ) ??
            item.name +
              getMountedRearSuffix(
                state,
                item,
                location,
                slot,
                sourceSlots?.[slot],
              ) +
              getMountedSourceSystemSuffix(state, item, location, slot);
        }
      }
      result[location] = locationSlots;
    }
  }

  preserveSourceOnlyCells(state, result, purpose, topology);
  return result;
}

export function serializeCustomUnitState(
  state: UnitState,
  identity: CustomUnitSaveIdentity,
  purpose: 'document' | 'fingerprint' = 'document',
): ISerializedUnit & {
  readonly schemaVersion: string;
  readonly lamType?: string;
} {
  // MegaMek writes Mek.calculateWalk() (Mek.java:1720-1734), which applies the primitive-cockpit rule.
  const walk = calculateWalkMP(
    state.engineRating,
    state.tonnage,
    state.cockpitType,
  );
  const numericMulId = Number(state.mulId);
  const mulId =
    Number.isSafeInteger(numericMulId) && String(numericMulId) === state.mulId
      ? numericMulId
      : state.mulId;

  const written = {
    schemaVersion: CURRENT_UNIT_SCHEMA_VERSION,
    id: identity.id,
    chassis: identity.chassis,
    model: identity.variant,
    variant: identity.variant,
    unitType: state.unitType,
    configuration: state.configuration,
    lamType: state.lamType,
    techBase: serializeTechBaseMode(state.techBaseMode),
    rulesLevel: keepSourceValue(
      state.rulesLevel,
      state.bvContext?.types.rulesLevel,
      state.bvContext?.source.rulesLevel,
      RULES_LEVEL[state.rulesLevel],
    ),
    era: identity.era,
    year: state.year,
    tonnage: state.tonnage,
    mulId,
    sourceDefinition: state.sourceDefinition,
    role: state.role || undefined,
    fluff: state.fluff,
    engine: {
      type: ENGINE_TYPE[state.engineType],
      rating: state.engineRating,
    },
    gyro: { type: GYRO_TYPE[state.gyroType] },
    cockpit: getCockpitSourceTag(state.cockpitType),
    structure: cloneSerializedStructure(state.frankenStructure) ?? {
      type: STRUCTURE_TYPE[state.internalStructureType],
    },
    armor: serializeArmor(state),
    heatSinks: {
      type: HEAT_SINK_TYPE[state.heatSinkType],
      count: state.heatSinkCount,
    },
    movement: {
      walk,
      jump: state.jumpMP,
      jumpJetType: JUMP_JET_TYPE[state.jumpJetType],
      enhancements: state.enhancement ? [state.enhancement] : [],
    },
    equipment: serializeEquipment(state.equipment, purpose),
    criticalSlots: serializeCriticalSlots(state, walk, purpose),
    isOmni: state.isOmni,
    baseChassisHeatSinks: state.baseChassisHeatSinks,
    clanName: state.clanName || undefined,
    componentTechBases:
      state.techBaseMode === TechBaseMode.MIXED
        ? serializeComponentTechBases(state.componentTechBases)
        : undefined,
    ...crewSeatSaveFields(state),
  };
  return { ...written, ...sourceOnlyFacts(state) };
}

/** Vehicle store -> catalog contract; editor-only facts use a validated extension. */
export function serializeCustomVehicleState(
  state: VehicleState,
  identity: CustomUnitSaveIdentity,
): IUnitContract & {
  family: 'vehicles';
  vehicleEditor: ReturnType<typeof vehicleEditorSchema.parse>;
} {
  const locations = {
    ...VehicleLocation,
    ...VTOLLocation,
    ...SuperHeavyVehicleLocation,
  };
  const locationTag = (location: string) => {
    const key = Object.entries(locations).find(
      ([, value]) => value === location,
    )?.[0];
    if (!key) throw new TypeError(`Unknown vehicle location: ${location}`);
    return key;
  };
  const { crewSize, ...editorState } = state;
  const vehicleEditor = vehicleEditorSchema.parse({
    ...editorState,
    // Unknown crew (null) is omitted, never saved as a count.
    ...(crewSize === null ? {} : { crewSize }),
    // Derived from the owner for older builds that require it (3.2.7); never read back.
    weightClass: getVehicleWeightClass(
      state.tonnage,
      state.unitType,
      state.motionType,
    ),
    name: [identity.chassis, identity.variant].filter(Boolean).join(' '),
    mounts: state.equipment,
  });
  const armorSide =
    state.techBaseMode === TechBaseMode.MIXED && !state.usesBarArmor
      ? sidedArmorTechBase(state.armorType)
      : undefined;
  // A sourced design writes the locations its source states (explicit zeros
  // included), its installed turrets and any armored location; the editor's
  // zero-filled remainder stays absent. A design without a source writes all.
  const stated = state.sourceArmorLocations && [
    ...state.sourceArmorLocations,
    ...(state.turret ? [VehicleLocation.TURRET] : []),
    ...(state.secondaryTurret ? [VehicleLocation.TURRET_2] : []),
  ];
  const definition = UnitContract.parse({
    schemaVersion: CURRENT_UNIT_SCHEMA_VERSION,
    id: identity.id,
    family: 'vehicles',
    chassis: identity.chassis,
    model: identity.variant,
    variant: identity.variant,
    era: identity.era,
    unitType: state.unitType,
    year: state.year,
    tonnage: state.tonnage,
    mulId: state.mulId,
    techBase: state.techBase === TechBase.CLAN ? 'CLAN' : 'INNER_SPHERE',
    rulesLevel: RULES_LEVEL[state.rulesLevel],
    motionType: state.motionType,
    engine: {
      type: blkEngineName(Number(encodeBlkEngine(state.engineType))),
      rating: state.engineRating,
    },
    clanEngine: state.engineType === EngineType.XL_CLAN,
    engineTechRating: state.engineTechRating,
    structuralTechRating: state.structuralTechRating,
    ...(state.armorTechRating === undefined
      ? {}
      : { armorTechRating: state.armorTechRating }),
    movement: {
      cruiseMP: state.cruiseMP,
      flankMP: state.flankMP,
      // The stated value, never derived; absent when the source states none.
      ...(state.jumpMP === undefined ? {} : { jumpMP: state.jumpMP }),
    },
    armor: {
      type: state.usesBarArmor ? 'BAR' : ARMOR_TYPE[state.armorType],
      ...(state.usesBarArmor ? { barRating: state.barRating } : {}),
      byLocation: Object.fromEntries(
        Object.entries(state.armorAllocation)
          .filter(
            ([location, points]) =>
              !stated || points !== 0 || stated.includes(location),
          )
          .map(([location, points]) => [locationTag(location), points]),
      ),
    },
    ...serializeVehicleTurretContext(state),
    isTrailer: state.isTrailer,
    transporters: state.transporters,
    equipment: state.equipment.map((item) => ({
      id: item.equipmentId,
      name: item.name,
      location: locationTag(item.location),
      isRearMounted: item.isRearMounted,
      isOmniPodMounted: item.isOmniPodMounted,
      linkedAmmo: state.equipment.some(
        (mount) => mount.id === item.linkedAmmoId,
      )
        ? `mount-${state.equipment.findIndex((mount) => mount.id === item.linkedAmmoId)}`
        : item.linkedAmmoId,
    })),
    // A Mixed save states the armor side it was weighed on (row 2.1.5), so a
    // reopen never has to infer it; side-neutral armor states none.
    ...(armorSide === undefined
      ? {}
      : {
          componentTechBases: serializeComponentTechBases({
            [TechBaseComponent.ARMOR]: armorSide,
          }),
        }),
    vehicleEditor,
  });
  return {
    ...applyUnitTechBaseIdentity(definition, state, 'vehicles'),
    family: 'vehicles' as const,
    vehicleEditor,
  };
}

/** Aerospace store -> catalog contract, sharing the custom-library save owner. */
export function serializeCustomAerospaceState(
  state: AerospaceState,
  identity: CustomUnitSaveIdentity,
): IUnitContract & {
  family: 'aerospace';
  aerospaceEditor: ReturnType<typeof aerospaceEditorSchema.parse>;
} {
  const support = aerospaceSupportSaveFields(
    state,
    ARMOR_TYPE[state.armorType],
  );
  const smallCraft = state.aerospaceSubType === AerospaceSubType.SMALL_CRAFT;
  const arc = (location: Parameters<typeof aerospaceContractArc>[0]) =>
    aerospaceContractArc(location, smallCraft);
  const aerospaceEditor = aerospaceEditorSchema.parse({
    ...state,
    name: [identity.chassis, identity.variant].filter(Boolean).join(' '),
    bays: state.bays?.map((bay) => ({
      ...bay,
      doors: Number.isNaN(bay.doors) ? null : bay.doors,
    })),
    mounts: state.equipment.map((mount) => {
      const target = state.equipment.findIndex(
        (item) => item.id === mount.linkedAmmoId,
      );
      return {
        ...mount,
        linkedAmmoIndex: target >= 0 ? target : undefined,
        linkedAmmoId: target >= 0 ? undefined : mount.linkedAmmoId,
      };
    }),
  });
  const definition = UnitContract.parse({
    schemaVersion: CURRENT_UNIT_SCHEMA_VERSION,
    id: identity.id,
    chassis: identity.chassis,
    model: identity.variant,
    variant: identity.variant,
    era: identity.era,
    family: 'aerospace',
    unitType: state.unitType,
    subType: state.isFixedWingSupport
      ? 'FixedWingSupport'
      : state.aerospaceSubType,
    year: state.year,
    tonnage: state.tonnage,
    mulId: state.mulId,
    techBase: state.techBase === TechBase.CLAN ? 'CLAN' : 'INNER_SPHERE',
    rulesLevel: RULES_LEVEL[state.rulesLevel],
    motionType: state.motionType.toUpperCase(),
    isOmni: state.isOmni,
    // Legacy small-craft ratings exceed the contract's fighter rating range.
    // Keep the exact editor rating in the validated extension, without clamping.
    engine: { type: ENGINE_TYPE[state.engineType] },
    movement: { safeThrust: state.safeThrust, maxThrust: state.maxThrust },
    ...support.metadata,
    fuel: state.fuelPoints,
    structuralIntegrity: state.structuralIntegrity,
    cockpit: state.cockpitType.toUpperCase().replaceAll(' ', '_'),
    heatSinks: {
      type: state.doubleHeatSinks ? 'DOUBLE' : 'SINGLE',
      count: state.heatSinks,
    },
    armor: {
      ...support.armor,
      byArc: Object.fromEntries(
        Object.entries(state.armorAllocation).map(([location, points]) => [
          arc(location as Parameters<typeof arc>[0]),
          points,
        ]),
      ),
    },
    hasBombBay: state.hasBombBay,
    bombCapacity: state.bombCapacity,
    equipment: state.equipment.map((mount) => ({
      id: mount.equipmentId,
      name: mount.name,
      location: arc(mount.location),
      isRearMounted: mount.isRearMounted,
    })),
    aerospaceEditor,
  });
  return {
    ...applyUnitTechBaseIdentity(definition, state, 'aerospace'),
    family: 'aerospace' as const,
    aerospaceEditor,
  };
}

export { serializeCustomSmallUnitState } from './CustomUnitSerializer.smallUnits';
export { SOURCE_ONLY_FACTS } from './CustomUnitSerializer.sourceFacts';
