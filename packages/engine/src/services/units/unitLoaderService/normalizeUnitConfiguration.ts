import { findEra } from '@/services/units/EnumParserRegistry';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import {
  CockpitType,
  getCockpitTypeFromSystems,
} from '@/types/construction/CockpitType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import {
  EngineType,
  resolveXXLEngineSide,
} from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import {
  InternalStructureType,
  mapSerializedStructureType,
} from '@/types/construction/InternalStructureType';
import {
  LAMMode,
  QuadVeeMode,
} from '@/types/construction/MechConfigurationSystem';
import {
  createDefaultComponentTechBases,
  TechBaseComponent,
} from '@/types/construction/TechBaseConfiguration';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import {
  getMechCrewType,
  normalizeMechCrewSeats,
} from '@/types/pilot/MechCrewSeats';
import {
  MechConfiguration,
  type UnitType,
} from '@/types/unit/BattleMechInterfaces';
import {
  type UnitState,
  createEmptySelectionMemory,
} from '@/unit-editor/unitState';
import { deriveEffectiveConfiguration } from '@/utils/construction/validate-bv-calculator-setup';
import { cloneSerializedStructure } from '@/utils/serialization/structureMetadata';
import { composeUnitName } from '@/utils/unit/composeUnitName';

import type { IRawSerializedUnit } from './types';

import { calculateArmorTonnage } from './armorCalculations';
import {
  mapEngineType,
  mapGyroType,
  mapCockpitType,
  mapHeatSinkType,
  mapArmorType,
  mapTechBase,
  mapTechBaseMode,
  mapRulesLevel,
  mapArmorAllocation,
  resolveMechEngineTechBase,
} from './componentMappers';
import { getCriticalSlotsForLocation } from './criticalSlotGrid';
import { isOmniDefinition } from './criticalSlotToken';
import { parseCriticalSlotToken } from './equipmentResolution';
import { mapMovementConfiguration } from './movementConfiguration';

/** Lower-cased lookup tokens of one location's critical slots. */
function systemTokens(
  serialized: IRawSerializedUnit,
  location: MechLocation,
): string[] {
  return (
    getCriticalSlotsForLocation(serialized.criticalSlots, location) ?? []
  ).map((token) =>
    parseCriticalSlotToken(token ?? '').lookupToken.toLowerCase(),
  );
}

function deriveArmActuators(
  serialized: IRawSerializedUnit,
): UnitState['armActuators'] {
  const result: Partial<
    Record<MechLocation, { lowerArm: boolean; hand: boolean }>
  > = {};
  for (const location of [
    MechLocation.LEFT_ARM,
    MechLocation.RIGHT_ARM,
  ] as const) {
    const slots = systemTokens(serialized, location);
    // Equipment-only older saves have no actuator evidence; retain their defaults.
    if (!slots.includes('shoulder')) continue;
    result[location] = {
      lowerArm: slots.some((token) => token.startsWith('lower arm')),
      hand: slots.some((token) => token.startsWith('hand')),
    };
  }
  return result;
}

interface IUnitTechBaseContext {
  readonly techBaseMode: UnitState['techBaseMode'];
  readonly techBase: TechBase;
}

type UnitIdentityState = Pick<
  UnitState,
  | 'name'
  | 'chassis'
  | 'clanName'
  | 'model'
  | 'mulId'
  | 'role'
  | 'fluff'
  | 'year'
  | 'rulesLevel'
  | 'tonnage'
  | 'techBase'
>;

type UnitConfigurationState = Pick<
  UnitState,
  | 'unitType'
  | 'configuration'
  | 'lamMode'
  | 'lamType'
  | 'quadVeeMode'
  | 'isOmni'
  | 'baseChassisHeatSinks'
  | 'techBaseMode'
  | 'componentTechBases'
  | 'selectionMemory'
>;

type EngineState = Pick<UnitState, 'engineType' | 'engineRating'>;
type HeatSinkState = Pick<UnitState, 'heatSinkType' | 'heatSinkCount'>;
type ArmorState = Pick<
  UnitState,
  'armorType' | 'armorTonnage' | 'armorAllocation'
>;

function deriveTechBaseContext(
  serialized: IRawSerializedUnit,
): IUnitTechBaseContext {
  return {
    techBaseMode: mapTechBaseMode(serialized.techBase),
    techBase: mapTechBase(serialized.techBase),
  };
}

function deriveEngineState(
  serialized: IRawSerializedUnit,
  techBase: TechBase,
  engineTechBase: TechBase,
): EngineState {
  const engineType = serialized.engine?.type
    ? resolveXXLEngineSide(
        mapEngineType(serialized.engine.type, techBase),
        engineTechBase,
      )
    : EngineType.STANDARD;
  const engineRating =
    serialized.engine?.rating ??
    (serialized.movement?.walk ?? 4) * serialized.tonnage;

  return { engineType, engineRating };
}

function deriveGyroType(serialized: IRawSerializedUnit): GyroType {
  return serialized.gyro?.type
    ? mapGyroType(serialized.gyro.type)
    : GyroType.STANDARD;
}

function deriveStructureType(
  serialized: IRawSerializedUnit,
  techBase: TechBase,
): InternalStructureType {
  return serialized.structure?.type
    ? mapSerializedStructureType(serialized.structure.type, techBase)
    : InternalStructureType.STANDARD;
}

function deriveCockpitType(serialized: IRawSerializedUnit): CockpitType {
  const declared = serialized.cockpit
    ? mapCockpitType(serialized.cockpit)
    : CockpitType.STANDARD;
  if (declared !== CockpitType.STANDARD) return declared;
  return (
    getCockpitTypeFromSystems(
      systemTokens(serialized, MechLocation.HEAD),
      systemTokens(serialized, MechLocation.CENTER_TORSO),
      systemTokens(serialized, MechLocation.LEFT_TORSO),
      systemTokens(serialized, MechLocation.RIGHT_TORSO),
    ) ?? declared
  );
}

export function deriveHeatSinkState(
  serialized: IRawSerializedUnit,
): HeatSinkState {
  return {
    heatSinkType: serialized.heatSinks?.type
      ? mapHeatSinkType(serialized.heatSinks.type)
      : HeatSinkType.SINGLE,
    heatSinkCount: serialized.heatSinks?.count ?? 10,
  };
}

/**
 * Derive editor armor state. `calculateArmorTonnage` restores explicit uniform
 * `armor.paidTonnage` (including `0`) while deriving patchwork or omitted
 * tonnage from active allocated points (`TestEntity.java:584-586,1017-1021`).
 */
function deriveArmorState(
  serialized: IRawSerializedUnit,
  techBase: TechBase,
  configuration: MechConfiguration,
): ArmorState {
  const armorType = serialized.armor?.type
    ? mapArmorType(serialized.armor.type, techBase)
    : ArmorTypeEnum.STANDARD;
  const armorAllocation = mapArmorAllocation(serialized.armor?.allocation);

  return {
    armorType,
    armorAllocation,
    armorTonnage: calculateArmorTonnage(
      armorAllocation,
      armorType,
      configuration,
      serialized.armor,
      serialized.criticalSlots,
    ),
  };
}

function deriveRulesLevel(serialized: IRawSerializedUnit): RulesLevel {
  return serialized.rulesLevel
    ? mapRulesLevel(serialized.rulesLevel)
    : RulesLevel.STANDARD;
}

function deriveModel(serialized: IRawSerializedUnit): string {
  return serialized.model ?? serialized.variant ?? '';
}

function deriveIdentityState(
  serialized: IRawSerializedUnit,
  model: string,
  rulesLevel: RulesLevel,
  techBase: TechBase,
): UnitIdentityState {
  return {
    name: composeUnitName(serialized.chassis, model),
    chassis: serialized.chassis,
    clanName: serialized.clanName ?? '',
    model,
    mulId: String(serialized.mulId ?? -1),
    role: serialized.role ?? '',
    fluff: serialized.fluff ?? {},
    year: serialized.year ?? 3025,
    rulesLevel,
    tonnage: serialized.tonnage,
    techBase,
  };
}

/**
 * Saved Mixed Tech selections over the unit-wide default; absent keys keep the
 * default. The engine side follows the one engine resolver; an unknown Mixed
 * engine side keeps the binary editor default until a consumer reads unknown.
 */
function deriveComponentTechBases(
  serialized: IRawSerializedUnit,
  techBase: TechBase,
): UnitState['componentTechBases'] {
  const components = createDefaultComponentTechBases(techBase);
  for (const component of Object.keys(components) as TechBaseComponent[]) {
    const saved = serialized.componentTechBases?.[component];
    if (saved)
      components[component] =
        saved === 'CLAN' ? TechBase.CLAN : TechBase.INNER_SPHERE;
  }
  components[TechBaseComponent.ENGINE] =
    resolveMechEngineTechBase(serialized) ??
    components[TechBaseComponent.ENGINE];
  return components;
}

function deriveConfigurationState(
  serialized: IRawSerializedUnit,
  techBase: TechBase,
  techBaseMode: UnitState['techBaseMode'],
): UnitConfigurationState {
  return {
    unitType: (serialized.unitType as UnitType) || 'BattleMech',
    configuration:
      Object.values(MechConfiguration).find(
        (config) =>
          config ===
          deriveEffectiveConfiguration(
            serialized.configuration,
            (serialized.cockpit ?? '').toUpperCase(),
            [],
          ),
      ) ?? MechConfiguration.BIPED,
    lamMode: LAMMode.MECH,
    lamType:
      typeof serialized.lamType === 'string' ? serialized.lamType : undefined,
    quadVeeMode: QuadVeeMode.MECH,
    isOmni: isOmniDefinition(serialized),
    baseChassisHeatSinks: serialized.baseChassisHeatSinks ?? -1,
    techBaseMode,
    componentTechBases: deriveComponentTechBases(serialized, techBase),
    selectionMemory: createEmptySelectionMemory(),
  };
}

export type NormalizedUnitConfiguration = Omit<
  UnitState,
  'id' | 'isModified' | 'createdAt' | 'lastModifiedAt' | 'sourceDefinition'
>;

/** Saved crew seats; a 'Mech without native seats reopens blank. */
function deriveCrewSeats(
  serialized: IRawSerializedUnit,
  configuration: MechConfiguration,
  tonnage: number,
  cockpitType: string,
): UnitState['crewSeats'] {
  return getMechCrewType(configuration, tonnage, cockpitType)
    ? normalizeMechCrewSeats(serialized.crewSeats)
    : undefined;
}

export function normalizeUnitConfiguration(
  serialized: IRawSerializedUnit,
  equipment: UnitState['equipment'],
): NormalizedUnitConfiguration & Required<Pick<UnitState, 'bvContext'>> {
  const { techBaseMode, techBase } = deriveTechBaseContext(serialized);
  const model = deriveModel(serialized);
  const rulesLevel = deriveRulesLevel(serialized);
  const configuration = deriveConfigurationState(
    serialized,
    techBase,
    techBaseMode,
  );
  const normalized = {
    ...deriveIdentityState(serialized, model, rulesLevel, techBase),
    ...configuration,
    ...deriveEngineState(
      serialized,
      techBase,
      configuration.componentTechBases.engine,
    ),
    gyroType: deriveGyroType(serialized),
    internalStructureType: deriveStructureType(serialized, techBase),
    ...(serialized.structure?.typeByLocation !== undefined ||
    serialized.structure?.locationTonnage !== undefined
      ? { frankenStructure: cloneSerializedStructure(serialized.structure) }
      : {}),
    cockpitType: deriveCockpitType(serialized),
    ...deriveHeatSinkState(serialized),
    ...deriveArmorState(serialized, techBase, configuration.configuration),
    ...mapMovementConfiguration(serialized.movement),
    equipment,
    armActuators: deriveArmActuators(serialized),
  };
  const crewSeats = deriveCrewSeats(
    serialized,
    normalized.configuration,
    normalized.tonnage,
    normalized.cockpitType,
  );
  return {
    ...normalized,
    ...(crewSeats ? { crewSeats } : {}),
    bvContext: {
      source: serialized,
      equipment,
      types: {
        engineType: normalized.engineType,
        gyroType: normalized.gyroType,
        internalStructureType: normalized.internalStructureType,
        cockpitType: normalized.cockpitType,
        armorType: normalized.armorType,
        heatSinkType: normalized.heatSinkType,
        year: normalized.year,
        rulesLevel: normalized.rulesLevel,
        // The one read of the stored era: a library save keeps it while the
        // year is unedited (getSaveEra, row 2.2.35).
        ...(serialized.era === undefined
          ? {}
          : { era: findEra(serialized.era, normalized.year) }),
      },
    },
  };
}
