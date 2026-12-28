import {
  GamePhase,
  type IGameUnit,
  type IMotiveDamageResult,
  type IMotiveDamageState,
  type IUnitGameState,
  type IVehicleCombatState,
  type IVehicleHitLocationResult,
  type IVehicleLocationDamage,
  type VehicleCritKind,
  type VehicleSixSide,
} from '@/types/gameplay';
import { isMekAimedLocation } from '@/types/gameplay/CombatLocationTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { DiceRoller } from './diceTypes';
import type {
  INativeAttackHit,
  INativeHitEventWriter,
} from './nativeAttackHitEvents';

import {
  isPopUpMineLauncher,
  POP_UP_MINE_VEHICLE_HIT,
} from './battlearmor/popUpMines';
import { humanTroCriticalModifier } from './criticalHitResolution/humanTro';
import {
  popUpMineCriticalModifier,
  specialArmorFor,
  weaponHitKind,
} from './damage/specialArmor';
import { isInfernoShot } from './damage/targetHeat';
import {
  createAttackResolvedEvent,
  createDamageAppliedEvent,
  createLocationDestroyedEvent,
  createMotiveDamagedEvent,
  createMotivePenaltyAppliedEvent,
  createVehicleImmobilizedEvent,
} from './gameEvents';
import {
  destroyStruckRotor,
  explodeDumpingVehicleAmmo,
  resolveVehicleCriticalIfTriggered,
  resolveVehicleCriticalRoll,
  NO_HIT_LOCATION,
} from './gameSessionVehicleCriticalResolution';
import { computeEffectiveMP } from './motiveDamage';
import {
  LANCE_PIERCE_CRITICAL_MODIFIER,
  LANCE_PIERCE_DAMAGE,
  rollLancePierce,
} from './physicalAttacks/lancePenetration';
import {
  type IStruckVehicle,
  forceLanding,
  resolveAirborneConsequences,
  sinkStoppedHovercraft,
} from './vehicleAirborneCrash';
import {
  vehicleHitLocationToArmorKey,
  vehicleResolveDamage,
} from './vehicleDamage';
import { hasAvailableTurret, hasTwoTurrets } from './vehicleFiringArc';
import { vehicleFlight } from './vehicleFlight';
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
  /** Damage that starts at the structure, with no lance's critical bonus. */
  readonly structureOnly?: boolean;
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
  const { aimedLocation, weaponName } = params.weaponData;
  const rollLocation = () =>
    determineVehicleHitLocationFromRoll(
      struckSide,
      hullDownFixesVehicleHit(struckSide, hitOptions)
        ? ([0, 0] as const)
        : rollLocationDice(params.diceRoller),
      {
        ...hitOptions,
        ...params.swarm,
        // Only this shot is aimed; what a fall does afterwards is not.
        ...(aimedLocation &&
          !isMekAimedLocation(aimedLocation) && {
            aimed: {
              location: aimedLocation,
              roll: () => rollLocationDice(params.diceRoller),
            },
          }),
      },
      params.d6Roller,
    );
  const rolledLocation = isPopUpMineLauncher(params.weaponId, weaponName)
    ? POP_UP_MINE_VEHICLE_HIT
    : rollLocation();

  const hitLocation = params.sparesMotive
    ? { ...rolledLocation, motiveModifier: undefined }
    : rolledLocation;

  const inferno = isInfernoShot(params.weaponData);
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
      inferno ? 0 : params.weaponData.damage,
      params.weaponData.heat,
      attackDirection,
      params.ammoBinId,
    ),
  );
  const settle = (struck: IBlowResult) =>
    settleStruckVehicle(
      { params, definition, hitOptions, vehicleState, output },
      struck,
    );
  // A hit group of an inferno rack is one missile, which burns and does no
  // damage (TWGameManager.java:7638-7657).
  if (inferno)
    return settle(
      burnVehicleLocation(
        params,
        hitLocation,
        { vehicle: vehicleState, unit: targetState },
        output,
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
  const pierced = params.lance ? pierceWithLance(blow, first, output) : first;
  const struck =
    params.destroysRotor && vehicleState.motionType === GroundMotionType.VTOL
      ? withRotorDestroyed(pierced, params.targetId, output)
      : pierced;
  return settle(struck);
}

/** What a flying or hovering vehicle suffers from what has just struck it. */
function settleStruckVehicle(
  {
    params,
    definition,
    hitOptions,
    vehicleState,
    output,
  }: {
    readonly params: INativeAttackHit;
    readonly definition: IGameUnit | undefined;
    readonly hitOptions: IVehicleHitLocationOptions;
    readonly vehicleState: IVehicleCombatState;
    readonly output: INativeHitEventWriter;
  },
  struck: IBlowResult,
): ReturnType<typeof mapVehicleDestructionCause> | undefined {
  const landed = resolveAirborneConsequences({
    before: vehicleState,
    after: struck,
    criticals: struck.criticals,
    ...vehicleFlight(
      { params, definition, hitOptions, vehicleState, output },
      (hitLocation, damage, fallen) =>
        strikeVehicle(
          { params, definition, hitLocation, damage, physical: true },
          fallen,
          output,
        ),
    ),
  });
  const { vehicle } = sinkStoppedHovercraft(landed, params.grid);
  return vehicle.destroyed
    ? mapVehicleDestructionCause(vehicle.destructionCause)
    : undefined;
}

/** The blow's own criticals, then the rotor it takes off. */
function withRotorDestroyed(
  struck: IBlowResult,
  targetId: string,
  output: INativeHitEventWriter,
): IBlowResult {
  const rotor = destroyStruckRotor(output, targetId, struck);
  return { ...rotor, criticals: [...struck.criticals, ...rotor.criticals] };
}

/**
 * A flying vehicle that shuts down is forced to set down (MegaMek 48fcb2f64
 * TWGameManager.java:19255-19266).
 */
export function emitVehicleForcedLanding(
  params: INativeAttackHit,
  vehicle: IVehicleCombatState,
  output: INativeHitEventWriter,
  bringDown = forceLanding,
): ReturnType<typeof mapVehicleDestructionCause> | undefined {
  const definition = params.roster?.find((unit) => unit.id === params.targetId);
  const struck = { vehicle, unit: params.targetState };
  const hitOptions = buildVehicleHitLocationOptions(
    params.targetState,
    vehicle.motionType,
  );
  const landed = bringDown(
    {
      before: vehicle,
      after: struck,
      criticals: [],
      ...vehicleFlight(
        { params, definition, hitOptions, vehicleState: vehicle, output },
        (hitLocation, damage, fallen) =>
          strikeVehicle(
            { params, definition, hitLocation, damage, physical: true },
            fallen,
            output,
          ),
      ),
    },
    struck,
  );
  return landed.vehicle.destroyed
    ? mapVehicleDestructionCause(landed.vehicle.destructionCause)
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

/** Damage, motive damage and criticals of one blow, with their events. */
function strikeVehicle(
  blow: IVehicleBlow,
  before: IStruckVehicle,
  output: INativeHitEventWriter,
): IBlowResult {
  const { params, definition, hitLocation, damage, physical, pierce } = blow;
  const emitDamage = (damaged: IVehicleLocationDamage) =>
    emitLocationDamage(params, [damaged], output);
  // Damage that starts at the structure sets nothing off
  // (TWDamageManager.java:1725).
  const { vehicle, unit } =
    pierce || blow.structureOnly || damage <= 0
      ? before
      : explodeDumpingVehicleAmmo(
          {
            output,
            targetDefinition: definition,
            targetId: params.targetId,
            location: vehicleHitLocationToArmorKey(hitLocation.location),
            emitDamage,
          },
          before,
        );
  // A blow struck by hand or a lance fires no round.
  const roundBin =
    physical || pierce
      ? undefined
      : params.attackerState?.ammoState?.[params.ammoBinId ?? ''];
  const hitKind =
    params.hitKind !== undefined
      ? (params.hitKind ?? undefined)
      : physical
        ? undefined
        : weaponHitKind(
            params.weaponId,
            params.weaponData.weaponName,
            roundBin,
            params.attackerState?.smallUnitWeaponsById?.[params.weaponId],
          );
  const damageResult = vehicleResolveDamage(vehicle, hitLocation, damage, {
    diceRoller: params.d6Roller,
    armorTypeByLocation: unit.armorTypeByLocation,
    armoredMotiveSystem: definition?.vehicleInit?.armoredMotiveSystem,
    // A blow that names its kind, or names none, is no impact: a rotor takes a
    // tenth of it.
    physical: physical && !params.areaEffect && params.hitKind === undefined,
    areaEffect: params.areaEffect !== undefined,
    hitKind,
    internal: pierce || blow.structureOnly,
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
    emitDamage,
    roundBin,
    glancingModifier: params.glancingModifier,
    mineModifier: physical
      ? undefined
      : popUpMineCriticalModifier(
          params.weaponId,
          params.weaponData.weaponName,
          vehicleHitLocationToArmorKey(hitLocation.location),
          unit.armorTypeByLocation,
        ),
    rollBonus: pierce
      ? LANCE_PIERCE_CRITICAL_MODIFIER
      : physical
        ? 0
        : humanTroCriticalModifier(params.attackerState, unit) +
          (params.glancingModifier ?? 0),
  });
}

/**
 * Damage straight to a vehicle's front structure, then a motive roll: what a
 * failed extreme gravity check does (MegaMek 48fcb2f64
 * TWGameManager.java:29975-29978).
 */
export function emitVehicleStructureDamage(
  params: INativeAttackHit,
  vehicle: IVehicleCombatState,
  output: INativeHitEventWriter,
): ReturnType<typeof mapVehicleDestructionCause> | undefined {
  const struck = strikeVehicle(
    {
      params,
      definition: params.roster?.find((unit) => unit.id === params.targetId),
      hitLocation: NO_HIT_LOCATION,
      damage: params.weaponData.damage,
      physical: true,
      structureOnly: true,
    },
    { vehicle, unit: params.targetState },
    output,
  );
  return struck.vehicle.destroyed
    ? mapVehicleDestructionCause(struck.vehicle.destructionCause)
    : undefined;
}

/**
 * What one inferno missile does where it struck: a critical roll there at -2,
 * a further -2 while hardened armor is on it, and no damage or motive roll
 * (TWGameManager.java:7641-7657). A support vehicle gets no -2: its armored
 * chassis and armor rating, which would give one, are not held here.
 */
function burnVehicleLocation(
  params: Pick<
    INativeAttackHit,
    'attackerId' | 'targetId' | 'roster' | 'd6Roller'
  >,
  hitLocation: IVehicleHitLocationResult,
  { vehicle, unit }: IStruckVehicle,
  output: INativeHitEventWriter,
): IBlowResult {
  const { targetId, d6Roller } = params;
  const definition = params.roster?.find((entry) => entry.id === targetId);
  const location = vehicleHitLocationToArmorKey(hitLocation.location);
  const armor: Partial<Record<string, number>> = vehicle.armor;
  const hardened =
    (armor[location] ?? 0) > 0 &&
    specialArmorFor(unit.armorTypeByLocation?.[location]) === 'hardened';
  const support =
    (definition?.unitType ?? unit.unitType) === UnitType.SUPPORT_VEHICLE;
  return resolveVehicleCriticalRoll(
    {
      output,
      targetDefinition: definition,
      targetId,
      location,
      targetState: unit,
      d6Roller,
      emitDamage: (damaged) => emitLocationDamage(params, [damaged], output),
    },
    vehicle,
    (support ? 0 : -2) + (hardened ? -2 : 0),
  );
}

/**
 * One inferno missile of a mine on a ground vehicle: the mine is in the
 * vehicle's own hex, so it strikes the front (Entity.java:13427-13430).
 */
export function emitVehicleInfernoHit(
  params: Pick<
    INativeAttackHit,
    'attackerId' | 'targetId' | 'targetState' | 'roster' | 'd6Roller'
  >,
  vehicle: IVehicleCombatState,
  output: INativeHitEventWriter,
): ReturnType<typeof mapVehicleDestructionCause> | undefined {
  const { targetId, targetState, d6Roller } = params;
  const definition = params.roster?.find((unit) => unit.id === targetId);
  const hitLocation = determineVehicleHitLocation('front', d6Roller, {
    ...buildVehicleHitLocationOptions(targetState, vehicle.motionType),
    sixSides: vehicleSixSideClass(
      vehicle.armor,
      definition?.unitType ?? targetState.unitType,
    ),
  });
  const struck = burnVehicleLocation(
    params,
    hitLocation,
    { vehicle, unit: targetState },
    output,
  );
  return struck.vehicle.destroyed
    ? mapVehicleDestructionCause(struck.vehicle.destructionCause)
    : undefined;
}

export function emitLocationDamage(
  { attackerId, targetId }: Pick<INativeAttackHit, 'attackerId' | 'targetId'>,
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
        createLocationDestroyedEvent({
          gameId: output.gameId,
          sequence: output.nextSequence,
          turn: output.turn,
          unitId: targetId,
          location: locationDamage.location,
        }),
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

export function mapVehicleDestructionCause(
  cause: string | undefined,
): 'damage' | 'ammo_explosion' | 'engine_destroyed' {
  if (cause === 'ammo_explosion' || cause === 'engine_destroyed') {
    return cause;
  }
  return 'damage';
}
