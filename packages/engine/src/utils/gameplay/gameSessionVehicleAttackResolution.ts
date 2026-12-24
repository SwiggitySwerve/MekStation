import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  GamePhase,
  type IGameUnit,
  type IMotiveDamageResult,
  type IMotiveDamageState,
  type IUnitGameState,
  type IVehicleCombatState,
  type IVehicleHitLocationResult,
  type IVehicleLocationDamage,
  type VehicleAttackDirection,
  type VehicleCritKind,
  type VehicleSixSide,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import type { D6Roller, DiceRoller } from './diceTypes';
import type {
  INativeAttackHit,
  INativeHitEventWriter,
} from './nativeAttackHitEvents';

import { humanTroCriticalModifier } from './criticalHitResolution/humanTro';
import { weaponHitKind } from './damage/specialArmor';
import {
  createAttackResolvedEvent,
  createDamageAppliedEvent,
  createLocationDestroyedEvent,
  createMotiveDamagedEvent,
  createMotivePenaltyAppliedEvent,
  createVehicleImmobilizedEvent,
  createVTOLCrashCheckEvent,
} from './gameEvents';
import { resolveVehicleCriticalIfTriggered } from './gameSessionVehicleCriticalResolution';
import { computeEffectiveMP } from './motiveDamage';
import {
  LANCE_PIERCE_CRITICAL_MODIFIER,
  LANCE_PIERCE_DAMAGE,
  rollLancePierce,
} from './physicalAttacks/lancePenetration';
import {
  type IStruckVehicle,
  resolveAirborneConsequences,
  sinkStoppedHovercraft,
} from './vehicleAirborneCrash';
import { isFusionVehicle } from './vehicleCriticalTables';
import {
  vehicleHitLocationToArmorKey,
  vehicleResolveDamage,
} from './vehicleDamage';
import { hasAvailableTurret, hasTwoTurrets } from './vehicleFiringArc';
import {
  determineVehicleHitLocation,
  determineVehicleHitLocationFromRoll,
  hullDownFixesVehicleHit,
  type IVehicleHitLocationOptions,
} from './vehicleHitLocation';
import { vehicleSixSideClass, vehicleSixSideFacing } from './vehicleSixSides';

/** One blow at one location of a vehicle. */
interface IVehicleBlow {
  readonly params: INativeAttackHit;
  readonly definition: IGameUnit | undefined;
  readonly hitLocation: IVehicleHitLocationResult;
  readonly damage: number;
  readonly physical: boolean;
  /** A lance's point, which goes past the armor to the structure. */
  readonly pierce?: boolean;
}

interface IBlowResult extends IStruckVehicle {
  readonly criticals: readonly VehicleCritKind[];
}

export function emitVehicleAttackHit(
  params: INativeAttackHit,
  vehicleState: IVehicleCombatState,
  output: INativeHitEventWriter,
): ReturnType<typeof mapVehicleDestructionCause> | undefined {
  const { attackDirection, targetState } = params;
  const definition = params.roster?.find((unit) => unit.id === params.targetId);
  const physical = params.physical === true;
  const hitOptions: IVehicleHitLocationOptions = {
    ...buildVehicleHitLocationOptions(targetState, vehicleState.motionType),
    sixSides: vehicleSixSideClass(
      vehicleState.armor,
      definition?.unitType ?? targetState.unitType,
    ),
  };
  const struckSide = hitOptions.sixSides
    ? sixSideStruck(params)
    : attackDirection;
  const locationDice = hullDownFixesVehicleHit(struckSide, hitOptions)
    ? ([0, 0] as const)
    : rollLocationDice(params.diceRoller);
  const hitLocation = determineVehicleHitLocationFromRoll(
    struckSide,
    locationDice,
    hitOptions,
    params.d6Roller,
  );

  output.emit(
    createAttackResolvedEvent(
      output.gameId,
      output.nextSequence,
      output.turn,
      params.attackerId,
      params.targetId,
      params.weaponId,
      params.attackRollTotal,
      params.toHitNumber,
      true,
      vehicleHitLocationToArmorKey(hitLocation.location),
      params.weaponData.damage,
      params.weaponData.heat,
      attackDirection,
      params.ammoBinId,
    ),
  );

  const blow: IVehicleBlow = {
    params,
    definition,
    hitLocation,
    damage: params.weaponData.damage,
    physical,
  };
  const first = strikeVehicle(
    blow,
    { vehicle: vehicleState, unit: targetState },
    output,
  );
  const struck = params.lance ? pierceWithLance(blow, first, output) : first;
  const engineType =
    vehicleState.engineType ?? definition?.vehicleInit?.engineType;
  const landed = resolveAirborneConsequences({
    before: vehicleState,
    after: struck,
    criticals: struck.criticals,
    grid: params.grid,
    tonnage: vehicleTonnage(targetState, definition),
    fusionEngine: engineType === undefined || isFusionVehicle(engineType),
    d6: params.d6Roller,
    report: (payload) =>
      output.emit(
        createVTOLCrashCheckEvent(
          {
            gameId: output.gameId,
            sequence: output.nextSequence,
            turn: output.turn,
            phase: GamePhase.WeaponAttack,
          },
          payload,
        ),
      ),
    strike: (fallen, side, damage, rerollRotor) =>
      strikeVehicle(
        {
          params,
          definition,
          hitLocation: rollFallLocation(
            side,
            hitOptions,
            params.d6Roller,
            rerollRotor,
          ),
          damage,
          physical: true,
        },
        fallen,
        output,
      ),
  });
  const { vehicle } = sinkStoppedHovercraft(landed, params.grid);
  return vehicle.destroyed
    ? mapVehicleDestructionCause(vehicle.destructionCause)
    : undefined;
}

/**
 * The side of a six-sided target that faces the attacker. The record of the
 * attack keeps the four-way arc; the location it struck shows the side.
 */
function sixSideStruck({
  attackerPosition,
  targetState,
  fromFront,
}: INativeAttackHit): VehicleSixSide {
  if (fromFront) return 'front';
  if (!attackerPosition)
    throw new TypeError(
      'A hit on a vehicle with six sides requires an attacker position',
    );
  return vehicleSixSideFacing(
    targetState.position,
    targetState.facing,
    attackerPosition,
  );
}

/**
 * A lance that leaves armor may send one more point to the structure, on the
 * same hit: its through-armor and motive results roll again
 * (TWGameManager.java:14606-14625).
 */
function pierceWithLance(
  blow: IVehicleBlow,
  struck: IBlowResult,
  output: INativeHitEventWriter,
): IBlowResult {
  const { vehicle, unit } = struck;
  const pierces = rollLancePierce(
    'lance',
    {
      destroyed: vehicle.destroyed,
      armor: vehicle.armor,
      armorTypeByLocation: unit.armorTypeByLocation,
    },
    vehicleHitLocationToArmorKey(blow.hitLocation.location),
    blow.params.d6Roller,
  );
  if (!pierces) return struck;
  const pierced = strikeVehicle(
    { ...blow, damage: LANCE_PIERCE_DAMAGE, pierce: true },
    struck,
    output,
  );
  return {
    ...pierced,
    criticals: [...struck.criticals, ...pierced.criticals],
  };
}

/** Where falling damage lands; a rotor that is gone already is rolled again. */
function rollFallLocation(
  side: VehicleAttackDirection,
  options: IVehicleHitLocationOptions,
  d6: D6Roller,
  rerollRotor: boolean,
): IVehicleHitLocationResult {
  const roll = () =>
    determineVehicleHitLocation(side, d6, { ...options, hullDown: undefined });
  let hit = roll();
  while (rerollRotor && hit.location === 'rotor') hit = roll();
  return hit;
}

/** The vehicle's mass; its structure is a tenth of it where none is recorded. */
function vehicleTonnage(
  target: IUnitGameState,
  definition: IGameUnit | undefined,
): number {
  const structure: Partial<Record<string, number>> | undefined =
    definition?.vehicleInit?.structure;
  return (
    target.tonnage ??
    definition?.tonnage ??
    (structure?.[VehicleLocation.FRONT] ?? 0) * 10
  );
}

/** Damage, motive damage and criticals of one blow, with their events. */
function strikeVehicle(
  { params, definition, hitLocation, damage, physical, pierce }: IVehicleBlow,
  { vehicle, unit }: IStruckVehicle,
  output: INativeHitEventWriter,
): IBlowResult {
  const damageResult = vehicleResolveDamage(vehicle, hitLocation, damage, {
    diceRoller: params.d6Roller,
    armorTypeByLocation: unit.armorTypeByLocation,
    armoredMotiveSystem: definition?.vehicleInit?.armoredMotiveSystem,
    physical,
    energy:
      !physical &&
      weaponHitKind(params.weaponId, params.weaponData.weaponName) === 'energy',
    internal: pierce,
  });
  emitLocationDamage(params, damageResult.locationDamages, output);
  if (damageResult.motiveRoll) {
    emitMotiveDamage(
      params.targetId,
      damageResult.motiveRoll,
      vehicle.motive,
      damageResult.state.motive,
      output,
    );
  }
  return resolveVehicleCriticalIfTriggered({
    output,
    targetDefinition: definition,
    targetId: params.targetId,
    location: vehicleHitLocationToArmorKey(hitLocation.location),
    hitLocation,
    damageResult,
    targetState: unit,
    d6Roller: params.d6Roller,
    emitDamage: (damaged) => emitLocationDamage(params, [damaged], output),
    roundBin:
      physical || pierce
        ? undefined
        : params.attackerState?.ammoState?.[params.ammoBinId ?? ''],
    rollBonus: pierce
      ? LANCE_PIERCE_CRITICAL_MODIFIER
      : physical
        ? 0
        : humanTroCriticalModifier(params.attackerState, unit),
  });
}

function emitLocationDamage(
  { attackerId, targetId }: INativeAttackHit,
  damages: readonly IVehicleLocationDamage[],
  output: INativeHitEventWriter,
): void {
  for (const locationDamage of damages) {
    output.emit(
      createDamageAppliedEvent({
        gameId: output.gameId,
        sequence: output.nextSequence,
        turn: output.turn,
        unitId: targetId,
        sourceUnitId: attackerId,
        location: locationDamage.location,
        damage: locationDamage.damage,
        phaseDamage: locationDamage.phaseDamage,
        armorRemaining: locationDamage.armorRemaining,
        structureRemaining: locationDamage.structureRemaining,
        locationDestroyed: locationDamage.destroyed,
      }),
    );

    if (locationDamage.destroyed) {
      output.emit(
        createLocationDestroyedEvent(
          output.gameId,
          output.nextSequence,
          output.turn,
          targetId,
          locationDamage.location,
        ),
      );
    }
  }
}

export function emitMotiveDamage(
  targetId: string,
  { dice, mpPenalty, severity }: IMotiveDamageResult,
  before: IMotiveDamageState,
  after: IMotiveDamageState,
  output: INativeHitEventWriter,
): void {
  const previousMP = computeEffectiveMP(before);
  const nextMP = computeEffectiveMP(after);
  output.emit(
    createMotiveDamagedEvent(
      output.gameId,
      output.nextSequence,
      output.turn,
      GamePhase.WeaponAttack,
      targetId,
      severity,
      mpPenalty,
      dice,
    ),
  );

  if (
    previousMP.cruiseMP !== nextMP.cruiseMP ||
    previousMP.flankMP !== nextMP.flankMP
  ) {
    output.emit(
      createMotivePenaltyAppliedEvent(
        output.gameId,
        output.nextSequence,
        output.turn,
        GamePhase.WeaponAttack,
        targetId,
        previousMP.cruiseMP,
        nextMP.cruiseMP,
        nextMP.flankMP,
      ),
    );
  }
  if (!before.immobilized && after.immobilized) {
    output.emit(
      createVehicleImmobilizedEvent(
        output.gameId,
        output.nextSequence,
        output.turn,
        GamePhase.WeaponAttack,
        targetId,
        dice ? 'motive_roll' : 'rotor_destroyed',
      ),
    );
  }
}

function buildVehicleHitLocationOptions(
  targetState: IUnitGameState,
  motionType: GroundMotionType,
): IVehicleHitLocationOptions {
  return {
    isVTOL: motionType === GroundMotionType.VTOL,
    hasTurret: hasAvailableTurret(targetState),
    hasSecondTurret: hasTwoTurrets(targetState),
    hullDown: {
      active: targetState.hullDown === true,
      backedIntoHullDown: targetState.hullDownEnteredBackwards === true,
    },
  };
}

function rollLocationDice(diceRoller: DiceRoller): readonly [number, number] {
  const { dice } = diceRoller();
  return [dice[0] ?? 0, dice[1] ?? 0];
}

function mapVehicleDestructionCause(
  cause: string | undefined,
): 'damage' | 'ammo_explosion' | 'engine_destroyed' {
  if (cause === 'ammo_explosion' || cause === 'engine_destroyed') {
    return cause;
  }
  return 'damage';
}
