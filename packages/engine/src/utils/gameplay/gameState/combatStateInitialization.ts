import type { VehicleLocation } from '@/types/construction/UnitLocation';
import type { IGameUnit, IUnitGameState } from '@/types/gameplay';

import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import {
  INFANTRY_BEAST_SIZE_SPECS,
  parseInfantryMount,
} from '@/utils/construction/infantry/infantryMounts';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import { createBattleArmorCombatState } from '@/utils/gameplay/battlearmor/state';
import {
  PLATOON_LOCATION,
  trooperLocation,
} from '@/utils/gameplay/infantry/smallUnitLocations';
import { createInfantryCombatStateFromUnit } from '@/utils/gameplay/infantry/state';
import { createProtoMechCombatState } from '@/utils/gameplay/protomech/state';
import { hasSPA } from '@/utils/gameplay/spaModifiers/canonicalize';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';
import { entryAt } from '@/utils/indexed';

type CombatStateEnvelope = Exclude<IUnitGameState['combatState'], undefined>;
type CombatStateBuilder = (
  unit: IGameUnit,
  unitType: UnitType,
  condition?: IGameUnit['campaignCondition'],
) => CombatStateEnvelope;
type RequiredField = readonly [name: string, value: unknown];

// Per Council #1 / wire-combat-behavior-dispatch: supported non-mech unit
// families must seed a combatState envelope at session creation and throw
// loudly when required construction input is missing.
const COMBAT_STATE_BUILDERS: Readonly<
  Partial<Record<UnitType, CombatStateBuilder>>
> = {
  [UnitType.AEROSPACE]: buildAerospaceCombatState,
  [UnitType.BATTLE_ARMOR]: buildBattleArmorCombatState,
  [UnitType.CONVENTIONAL_FIGHTER]: buildAerospaceCombatState,
  [UnitType.DROPSHIP]: buildAerospaceCombatState,
  [UnitType.INFANTRY]: buildInfantryCombatState,
  [UnitType.PROTOMECH]: buildProtoMechCombatState,
  [UnitType.SMALL_CRAFT]: buildAerospaceCombatState,
  [UnitType.SUPPORT_VEHICLE]: buildVehicleCombatState,
  [UnitType.VEHICLE]: buildVehicleCombatState,
  [UnitType.VTOL]: buildVehicleCombatState,
};

export function buildCombatStateForUnit(
  unit: IGameUnit,
  condition?: IGameUnit['campaignCondition'],
): IUnitGameState['combatState'] {
  const unitType = unit.unitType;
  // Historical sight-only DropShips have a footprint but no damage model.
  if (
    unitType === undefined ||
    (unitType === UnitType.DROPSHIP && !unit.aerospaceInit)
  ) {
    return undefined;
  }

  return COMBAT_STATE_BUILDERS[unitType]?.(unit, unitType, condition);
}

function buildVehicleCombatState(
  unit: IGameUnit,
  unitType: UnitType,
  condition?: IGameUnit['campaignCondition'],
): CombatStateEnvelope {
  const init = requireInit(unit, unitType, 'vehicleInit');
  assertRequiredFields(unit, unitType, [
    ['vehicleInit.motionType', init.motionType],
    ['vehicleInit.originalCruiseMP', init.originalCruiseMP],
    ['vehicleInit.armor', init.armor],
    ['vehicleInit.structure', init.structure],
  ]);

  const state = createVehicleCombatState({
    unitId: unit.id,
    motionType: init.motionType,
    turretType: init.turretType,
    originalCruiseMP: init.originalCruiseMP,
    armor: condition?.armor ?? init.armor,
    structure: condition?.structure ?? init.structure,
    altitude: init.altitude,
  });
  // Read from the construction, not from the condition the unit deploys in.
  const unarmoredLocations = Object.entries(init.armor)
    .filter(([, points]) => points === 0)
    .map(([location]) => location as VehicleLocation);
  return {
    kind: 'vehicle',
    state:
      unarmoredLocations.length > 0 ? { ...state, unarmoredLocations } : state,
  };
}

function buildAerospaceCombatState(
  unit: IGameUnit,
  unitType: UnitType,
  condition?: IGameUnit['campaignCondition'],
): CombatStateEnvelope {
  const init = requireInit(unit, unitType, 'aerospaceInit');
  assertRequiredFields(unit, unitType, [
    ['aerospaceInit.maxSI', init.maxSI],
    ['aerospaceInit.armorByArc', init.armorByArc],
    ['aerospaceInit.heatSinks', init.heatSinks],
    ['aerospaceInit.fuelPoints', init.fuelPoints],
    ['aerospaceInit.safeThrust', init.safeThrust],
    ['aerospaceInit.maxThrust', init.maxThrust],
  ]);

  const state = createAerospaceCombatState({
    maxSI: init.maxSI,
    armorByArc: init.armorByArc,
    heatSinks: init.heatSinks,
    fuelPoints: init.fuelPoints,
    safeThrust: init.safeThrust,
    maxThrust: init.maxThrust,
    altitude: init.altitude ?? 1,
    currentVelocity: init.currentVelocity,
    nextVelocity: init.nextVelocity,
    airborneState: init.airborneState,
    dogfightWith: init.dogfightWith,
    spheroid: init.spheroid,
    // A campaign's bombs come out of its stores; its opponents bring none.
    bombCapacity: condition && !condition.bombs ? undefined : init.bombCapacity,
    bombStock: condition?.bombs,
  });
  // The factory also records the repair ceilings. Keep them independent
  // of the current damage carried by the campaign.
  if (condition) {
    state.armorByArc = { ...state.armorByArc, ...condition.armor };
    // The opening schema requires `si` for an aircraft with a condition.
    state.currentSI = entryAt(condition.structure, 'si');
    state.heat = condition.heat;
  }
  return { kind: 'aero', state };
}

/** A unit that may land starts at the altitude its opening records. */
function atOpeningAltitude<T extends { readonly altitude?: number }>(
  state: T,
  { infantryAltitude }: IGameUnit,
): T {
  return infantryAltitude === undefined
    ? state
    : { ...state, altitude: infantryAltitude };
}

/**
 * A platoon that carries losses starts with the troopers it has left. Its
 * `startingTroopers` stays the design's, which is what MegaMek measures losses
 * against (Entity.java `getInternalRemainingPercent`).
 */
function buildInfantryCombatState(
  unit: IGameUnit,
  unitType: UnitType,
  condition?: IGameUnit['campaignCondition'],
): CombatStateEnvelope {
  const init = requireInit(unit, unitType, 'infantryInit');
  const whole = createInfantryCombatStateFromUnit(init);
  const left = condition?.structure[PLATOON_LOCATION];
  const state =
    left === undefined
      ? whole
      : {
          ...whole,
          survivingTroopers: left,
          fieldGunCrew: Math.min(whole.fieldGunCrew, left),
        };
  // ComputeTargetToHitMods.java:337 asks for leg infantry, on foot or on a
  // beast that walks. Added only with the ability, so other battles' states
  // are as before.
  // Powered flight takes it off its legs (ConvInfantry.java:1117-1119).
  const legMasc =
    hasSPA(unit.abilities ?? [], 'pl_masc') &&
    !hasSPA(unit.abilities ?? [], 'pl_flight') &&
    (init.motionType === SquadMotionType.FOOT ||
      (init.motionType === SquadMotionType.BEAST &&
        unit.movementMode === 'walk'));
  const mount = init.beastMount
    ? parseInfantryMount(init.beastMount)
    : undefined;
  const mountSizeToHit = mount
    ? INFANTRY_BEAST_SIZE_SPECS[mount.size].toHit
    : 0;
  return {
    kind: 'platoon',
    state: atOpeningAltitude(
      {
        ...state,
        ...(legMasc && { legMasc }),
        // Added only when it counts, so other battles' states are as before.
        ...(mountSizeToHit !== 0 && { mountSizeToHit }),
      },
      unit,
    ),
  };
}

function buildProtoMechCombatState(
  unit: IGameUnit,
  unitType: UnitType,
): CombatStateEnvelope {
  const init = requireInit(unit, unitType, 'protoMechInit');
  assertRequiredFields(unit, unitType, [
    ['protoMechInit.chassisType', init.chassisType],
    ['protoMechInit.hasMainGun', init.hasMainGun],
    ['protoMechInit.armorByLocation', init.armorByLocation],
    ['protoMechInit.structureByLocation', init.structureByLocation],
  ]);

  return {
    kind: 'proto',
    state: createProtoMechCombatState({
      unitId: unit.id,
      chassisType: init.chassisType,
      hasMainGun: init.hasMainGun,
      armorByLocation: init.armorByLocation,
      structureByLocation: init.structureByLocation,
      altitude:
        init.chassisType === ProtoChassis.GLIDER
          ? (init.altitude ?? 0)
          : init.altitude,
      torsoMounts: init.torsoMounts,
      hasMyomerBooster: init.hasMyomerBooster,
      hasPartialWing: init.hasPartialWing,
      meleeSystem: init.meleeSystem,
    }),
  };
}

/**
 * A squad that carries losses starts with its dead troopers dead and each other
 * one with the armor it has left. The squad keeps its full size.
 */
function buildBattleArmorCombatState(
  unit: IGameUnit,
  unitType: UnitType,
  condition?: IGameUnit['campaignCondition'],
): CombatStateEnvelope {
  const init = requireInit(unit, unitType, 'battleArmorInit');
  assertRequiredFields(unit, unitType, [
    ['battleArmorInit.squadSize', init.squadSize],
    ['battleArmorInit.armorPointsPerTrooper', init.armorPointsPerTrooper],
  ]);

  const whole = createBattleArmorCombatState({
    unitId: unit.id,
    squadSize: init.squadSize,
    armorPointsPerTrooper: init.armorPointsPerTrooper,
    stealthKind: init.stealthKind,
    hasCamoSystem: init.hasCamoSystem,
    hasMagneticClamp: init.hasMagneticClamp,
    hasVibroClaws: init.hasVibroClaws,
    vibroClawCount: init.vibroClawCount,
    hasMyomerBooster: init.hasMyomerBooster,
    hasBodyLauncher: init.hasBodyLauncher,
    cannotClimbLegs: init.cannotClimbLegs,
    hasMagneticClaws: init.hasMagneticClaws,
    swarmDamage: init.swarmDamage,
    jumpsOnBooster: init.jumpsOnBooster,
    fireResistant: init.fireResistant,
    motion: init.motion,
  });
  const opened = atOpeningAltitude(whole, unit);
  if (!condition) return { kind: 'squad', state: opened };
  const troopers = whole.troopers.map((trooper, index) => {
    const location = trooperLocation(index);
    const alive = entryAt(condition.structure, location) > 0;
    return {
      ...trooper,
      alive,
      armorRemaining: alive ? entryAt(condition.armor, location) : 0,
    };
  });
  return { kind: 'squad', state: { ...opened, troopers } };
}

function requireInit<K extends keyof IGameUnit>(
  unit: IGameUnit,
  unitType: UnitType,
  fieldName: K,
): NonNullable<IGameUnit[K]> {
  const init = unit[fieldName];
  if (init === undefined) {
    throwMissingFields(unit, unitType, [String(fieldName)]);
  }
  return init as NonNullable<IGameUnit[K]>;
}

function assertRequiredFields(
  unit: IGameUnit,
  unitType: UnitType,
  fields: readonly RequiredField[],
): void {
  const missing = fields
    .filter(([, value]) => value === undefined)
    .map(([name]) => name);
  if (missing.length > 0) {
    throwMissingFields(unit, unitType, missing);
  }
}

function throwMissingFields(
  unit: IGameUnit,
  unitType: UnitType,
  missingFields: readonly string[],
): never {
  throw new Error(
    `createInitialUnitState: ${unitType} unit '${unit.id}' missing required field(s): ${missingFields.join(', ')}`,
  );
}
