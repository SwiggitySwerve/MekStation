import { EngineType } from '@/types/construction/EngineType';
import {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import {
  GamePhase,
  type IAmmoSlotState,
  type ICriticalHitResolvedPayload,
  type IGameUnit,
  type IUnitGameState,
  type IVehicleCombatState,
  type IVehicleCritRollResult,
  type IVehicleHitLocationResult,
  type IVehicleLocationDamage,
  type IVehicleResolveDamageResult,
  type VehicleArmorLocation,
  type VehicleCritKind,
} from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import type { D6Roller } from './diceTypes';
import type { INativeHitEventWriter } from './nativeAttackHitEvents';
import type { IStruckVehicle } from './vehicleAirborneCrash';

import { armorPiercingCriticalModifier } from './armorPiercing';
import { autocannonHolds, GUN_DAMAGED } from './autocannonHolds';
import { criticalRollModifier } from './criticalHitResolution/criticalRollModifier';
import { selectSlotFromLocation } from './criticalHitResolution/selection';
import {
  armorNegatedHit,
  hardenedCriticalModifier,
} from './damage/specialArmor';
import {
  createAmmoConsumedEvent,
  createAmmoExplosionEvent,
  createComponentDestroyedEvent,
  createCriticalHitResolvedEvent,
  createTurretLockedEvent,
  createVehicleCrewStunnedEvent,
  createVehicleImmobilizedEvent,
} from './gameEvents';
import { dumpingBinsHit } from './gameState/ammoDump';
import { applyCriticalHitToUnit } from './gameState/damageResolution';
import { holdsCharge } from './gameState/switchedEquipmentState';
import { hasQuirk, UNIT_QUIRK_IDS } from './quirkModifiers/catalog';
import { vehicleCriticalAvailabilityContext } from './vehicleCriticalAvailability';
import {
  applyVehicleCritEffect,
  rollVehicleCrit,
} from './vehicleCriticalHitResolution';
import { engineHasFuelTank, hasEngine } from './vehicleCriticalTables';
import { applyVehicleDamageToLocation } from './vehicleDamage';
import {
  isPrimaryTurretLocked,
  isSecondaryTurretLocked,
} from './vehicleFiringArc';
import { jammableVehicleGuns } from './vehicleWeaponJam';
import { explosionDamageNow } from './weaponExplosion';

interface IVehicleCriticalDispatchInput {
  readonly output: INativeHitEventWriter;
  readonly targetDefinition?: IGameUnit;
  readonly targetId: string;
  readonly location: VehicleArmorLocation;
  readonly hitLocation: IVehicleHitLocationResult;
  readonly damageResult: IVehicleResolveDamageResult;
  readonly targetState: IUnitGameState;
  readonly d6Roller: D6Roller;
  /** Records damage an exploding weapon does to its own location. */
  readonly emitDamage: (damage: IVehicleLocationDamage) => void;
  /** The shooter's bonus to the critical roll (Human TRO). */
  readonly rollBonus?: number;
  /** The bin the hit's round came from. */
  readonly roundBin?: IAmmoSlotState;
  /** What a glancing blow adds; `rollBonus` already counts it once. */
  readonly glancingModifier?: number;
  /** Of the roll a pop-up mine adds; undefined for other weapons. */
  readonly mineModifier?: number;
}

/** For criticals that no location roll of a blow led to. */
export const NO_HIT_LOCATION: IVehicleHitLocationResult = {
  dice: [0, 0],
  roll: 0,
  direction: 'front',
  location: 'front',
  isTAC: false,
  motiveModifier: 0,
};

interface IVehicleCriticalDispatchResult {
  readonly vehicle: IVehicleCombatState;
  readonly unit: IUnitGameState;
  /** What the rolls hit, in order. */
  readonly criticals: readonly VehicleCritKind[];
}

/**
 * The modifier of each critical roll of one hit: one for a through-armor result
 * of the location table, one for reaching the structure and one for an
 * armor-piercing round that did not or for a pop-up mine, so a hit can roll
 * twice (MegaMek 48fcb2f64 TWDamageManager.java:273-283, :1763, :1777,
 * :3153-3186).
 */
function criticalRolls(input: IVehicleCriticalDispatchInput): number[] {
  const [hit] = input.damageResult.locationDamages;
  if (!hit) return [];
  const throughArmor =
    input.hitLocation.isTAC &&
    !armorNegatedHit({ ...hit, transferredDamage: 0 });
  const rolls = [
    ...(throughArmor ? [0] : []),
    ...(hit.structureExposed ? [0] : []),
  ];
  // Every roll of a hit already counts the hardened armor that stopped it.
  if (input.mineModifier !== undefined)
    return [
      ...rolls,
      input.mineModifier -
        hardenedCriticalModifier(hit, input.targetState.armorTypeByLocation),
    ];
  const armorPiercing = armorPiercingCriticalModifier(
    input.roundBin,
    {
      location: input.location,
      armorDamage: hit.armorDamage,
      structureDamage: hit.structureExposed ? 1 : 0,
    },
    input.targetState.armorTypeByLocation,
    input.glancingModifier,
  );
  return armorPiercing === undefined ? rolls : [...rolls, armorPiercing];
}

/** Roll the hit's criticals in turn, each on the vehicle the last one left. */
export function resolveVehicleCriticalIfTriggered(
  input: IVehicleCriticalDispatchInput,
): IVehicleCriticalDispatchResult {
  return resolveRolls(input, criticalRolls(input));
}

/** One critical roll with no damage behind it, as an inferno missile makes. */
export function resolveVehicleCriticalRoll(
  input: Omit<IVehicleCriticalDispatchInput, 'hitLocation' | 'damageResult'>,
  state: IVehicleCombatState,
  modifier: number,
): IVehicleCriticalDispatchResult {
  const noDamage: IVehicleLocationDamage = {
    location: input.location,
    damage: 0,
    armorDamage: 0,
    structureDamage: 0,
    armorRemaining: 0,
    structureRemaining: 0,
    destroyed: false,
    structureExposed: false,
  };
  return resolveRolls(
    {
      ...input,
      hitLocation: NO_HIT_LOCATION,
      damageResult: {
        state,
        locationDamages: [noDamage],
        unitDestroyed: false,
      },
    },
    [modifier],
  );
}

function resolveRolls(
  input: IVehicleCriticalDispatchInput,
  rolls: number[],
): IVehicleCriticalDispatchResult {
  let vehicle = input.damageResult.state;
  let unit = input.targetState;
  const criticals: VehicleCritKind[] = [];
  // The loop also takes the rolls pushed onto the list while it runs.
  for (const roll of rolls) {
    if (vehicle.destroyed) break;
    const applied = resolveOneVehicleCritical(input, vehicle, unit, roll);
    vehicle = applied.vehicle;
    unit = applied.unit;
    criticals.push(...applied.kinds);
    // Structure lost to an explosion is one more critical.
    for (let more = 0; more < applied.moreRolls; more += 1) rolls.push(0);
  }
  return { vehicle, unit, criticals };
}

function resolveOneVehicleCritical(
  input: IVehicleCriticalDispatchInput,
  state: IVehicleCombatState,
  unit: IUnitGameState,
  roundModifier: number,
): {
  readonly vehicle: IVehicleCombatState;
  readonly unit: IUnitGameState;
  readonly kinds: readonly VehicleCritKind[];
  readonly moreRolls: number;
} {
  // There are critical rolls only when there is a hit to roll them for.
  const hit = itemAt(input.damageResult.locationDamages, 0);
  const engineType =
    state.engineType ??
    input.targetDefinition?.vehicleInit?.engineType ??
    EngineType.STANDARD;
  const hasAmmo = hasExplosiveAmmoForVehicle(unit.ammoState);
  const jammable = jammableVehicleGuns(
    input.targetDefinition,
    input.location,
    unit,
  );
  const rolledCrit = rollVehicleCrit(input.d6Roller, {
    rollModifier:
      roundModifier +
      hardenedCriticalModifier(hit, unit.armorTypeByLocation) +
      criticalRollModifier({ ...unit, armor: state.armor }, input.location) +
      (input.rollBonus ?? 0),
    location: input.location,
    motionType: state.motionType,
    engineType,
    hasEngine: hasEngine(engineType),
    hasAvailableAmmo: hasAmmo,
    engineAlreadyHit: state.motive.engineHits > 0,
    driverAlreadyHit: state.motive.driverHits > 0,
    commanderAlreadyHit: state.motive.commanderHits > 0,
    sensorHits: unit.componentDamage?.sensorHits,
    turretAlreadyLocked: turretIsLocked(state, input.location),
    vehicleImmobile: state.motive.immobilized,
    ...vehicleCriticalAvailabilityContext(
      input.targetDefinition,
      input.location,
      unit,
    ),
    ...(jammable ? { hasJammableWeaponAtLocation: jammable.length > 0 } : {}),
  });
  const critResult = applyVehicleCritEffect(state, rolledCrit, {
    engineType,
    hasAmmoInSlot: hasAmmo,
    secondaryTurret: input.location === VehicleLocation.TURRET_2,
  });

  const gun =
    critResult.applied.kind === 'weapon_destroyed'
      ? destroyedGun(input, unit)
      : critResult.applied.kind === 'weapon_jammed'
        ? jammedGun(input.d6Roller, jammable)
        : undefined;
  // A weapon that explodes does so before it is marked hit, so also a gun that
  // holds (TWGameManager.java:22632-22650), a charged PPC for 15
  // (TWRulesExplosions.java:163-173).
  const holds =
    critResult.applied.kind === 'weapon_destroyed' &&
    gun !== undefined &&
    autocannonHolds(unit, gun);
  const explosion =
    critResult.applied.kind === 'weapon_destroyed' && gun
      ? holdsCharge(unit.ppcCapacitors?.[gun.id])
        ? 15
        : explosionDamageNow(gun.id, gun.name, unit)
      : 0;
  // Ammunition wrecks nothing by itself: its blast, in the events that follow,
  // decides whether the vehicle stands.
  const cooksOff = critResult.ammoExplosion;
  const critical = emitVehicleCriticalEvents(
    input.output,
    input.targetId,
    input.location,
    critResult.applied,
    critResult.state.destroyed,
    gun,
    explosion,
    holds,
    unit.passengersAboard ? hit?.damage : undefined,
  );

  const after = {
    vehicle: cooksOff ? state : critResult.state,
    unit: critical ? applyCriticalHitToUnit(unit, critical) : unit,
    kinds: [critResult.applied.kind],
    moreRolls: 0,
  };
  return withFragileFuel(
    input,
    cooksOff
      ? explodeVehicleAmmo(input, after)
      : explosion > 0
        ? explodeWeapon(input, after, explosion)
        : after,
    engineType,
  );
}

/**
 * An ammunition critical empties every bin, and the explosive ones go off
 * together at the location of the critical (TWGameManager.java:22343-22372).
 * The blast is any explosion inside the vehicle: see `explodeWeapon`.
 */
function explodeVehicleAmmo(
  input: IVehicleBlastInput,
  after: ReturnType<typeof resolveOneVehicleCritical>,
): ReturnType<typeof resolveOneVehicleCritical> {
  let { unit } = after;
  let damage = 0;
  for (const bin of Object.values(unit.ammoState ?? {})) {
    if (bin.remainingRounds <= 0) continue;
    if (bin.isExplosive) damage += computeAmmoExplosionDamage(bin);
    unit = emptyBin(input, unit, bin, input.location, 'CritInduced');
  }
  const blast = explodeWeapon(input, { ...after, unit }, damage);
  return blast.vehicle.destroyed
    ? {
        ...blast,
        vehicle: { ...blast.vehicle, destructionCause: 'ammo_explosion' },
      }
    : blast;
}

/** Record that a bin has gone up, or been lost, and leave it empty. */
function emptyBin(
  { output, targetId }: IVehicleBlastInput,
  unit: IUnitGameState,
  bin: IAmmoSlotState,
  location: VehicleArmorLocation,
  source: 'CritInduced' | 'DumpingHit',
): IUnitGameState {
  if (bin.isExplosive || source === 'DumpingHit')
    emitAmmoExplosionEvent(output, targetId, location, bin, source);
  output.emit(
    createAmmoConsumedEvent(
      output.gameId,
      output.nextSequence,
      output.turn,
      GamePhase.WeaponAttack,
      targetId,
      bin.binId,
      bin.weaponType,
      bin.remainingRounds,
      0,
    ),
  );
  return {
    ...unit,
    ammoState: {
      ...unit.ammoState,
      [bin.binId]: { ...bin, remainingRounds: 0 },
    },
  };
}

/** What a blast inside a vehicle needs of the hit that set it off. */
type IVehicleBlastInput = Pick<
  IVehicleCriticalDispatchInput,
  'output' | 'targetDefinition' | 'targetId' | 'location' | 'emitDamage'
>;

/**
 * A hit on a vehicle's rear (`location`) sets off each explosive bin it is
 * dumping, before the hit's own damage (TWDamageManager.java:1725-1740).
 * Vehicle ammunition rides in the body, which has no structure
 * (Tank.java:1610-1611) and nowhere to pass damage on to (:1479-1481), so the
 * blast wrecks the vehicle unless CASE sends it to the rear armor
 * (TWDamageManager.java:3087-3120).
 */
export function explodeDumpingVehicleAmmo(
  input: IVehicleBlastInput,
  struck: IStruckVehicle,
): IStruckVehicle {
  let { vehicle, unit } = struck;
  for (const bin of dumpingBinsHit(unit, [input.location])) {
    if (vehicle.destroyed) break;
    unit = emptyBin(input, unit, bin, VehicleLocation.BODY, 'DumpingHit');
    if (!input.targetDefinition?.vehicleInit?.hasCase) {
      vehicle = {
        ...vehicle,
        destroyed: true,
        destructionCause: 'ammo_explosion',
      };
      continue;
    }
    ({ vehicle, unit } = explodeWeapon(
      input,
      { vehicle, unit, kinds: [], moreRolls: 0 },
      computeAmmoExplosionDamage(bin),
    ));
  }
  return { vehicle, unit };
}

/**
 * A gun that blows up as it fires: it is destroyed, and its blast does what a
 * critical's does, with one more critical for the structure it takes.
 */
export function explodeVehicleGun(
  input: Omit<IVehicleCriticalDispatchInput, 'hitLocation' | 'damageResult'>,
  state: IVehicleCombatState,
  gun: { readonly id: string; readonly name: string },
  damage: number,
): IVehicleCombatState {
  const critical = emitVehicleCriticalEvents(
    input.output,
    input.targetId,
    input.location,
    { dice: [0, 0], roll: 0, kind: 'weapon_destroyed' },
    false,
    gun,
    damage,
  );
  const unit = critical
    ? applyCriticalHitToUnit(input.targetState, critical)
    : input.targetState;
  if (damage <= 0) return state;
  const struck: IVehicleLocationDamage[] = [];
  const blast = explodeWeapon(
    {
      ...input,
      emitDamage: (damaged) => {
        struck.push(damaged);
        input.emitDamage(damaged);
      },
    },
    { vehicle: state, unit, kinds: ['weapon_destroyed'], moreRolls: 0 },
    damage,
  );
  const [structure] = struck;
  if (!blast.moreRolls || !structure) return blast.vehicle;
  return resolveVehicleCriticalIfTriggered({
    ...input,
    targetState: blast.unit,
    hitLocation: NO_HIT_LOCATION,
    damageResult: {
      state: blast.vehicle,
      locationDamages: [{ ...structure, structureExposed: true }],
      unitDestroyed: false,
    },
  }).vehicle;
}

/**
 * Fragile Fuel Tank: after a critical that takes something, a vehicle with a
 * fuel engine blows its tank on 10 or more (TWGameManager.java:22933-22939).
 * Only such a vehicle rolls.
 */
function withFragileFuel(
  input: IVehicleCriticalDispatchInput,
  after: ReturnType<typeof resolveOneVehicleCritical>,
  engineType: IVehicleCombatState['engineType'] & {},
): ReturnType<typeof resolveOneVehicleCritical> {
  if (
    after.vehicle.destroyed ||
    after.kinds.every((kind) => kind === 'none') ||
    !engineHasFuelTank(engineType) ||
    !hasQuirk(after.unit.unitQuirks ?? [], UNIT_QUIRK_IDS.FRAGILE_FUEL) ||
    input.d6Roller() + input.d6Roller() < 10
  )
    return after;
  const blast = applyVehicleCritEffect(
    after.vehicle,
    { dice: [0, 0], roll: 0, kind: 'fuel_tank' },
    { engineType, hasAmmoInSlot: false },
  );
  const critical = emitVehicleCriticalEvents(
    input.output,
    input.targetId,
    input.location,
    blast.applied,
    blast.state.destroyed,
  );
  return {
    ...after,
    vehicle: blast.state,
    unit: critical ? applyCriticalHitToUnit(after.unit, critical) : after.unit,
    kinds: [...after.kinds, 'fuel_tank'],
  };
}

/**
 * An exploding weapon damages the internal structure of its location, which
 * destroys the vehicle when none is left. CASE sends the damage to the rear
 * armor instead, the excess lost, and stuns the crew (MegaMek 48fcb2f64a1b
 * TWDamageManager.java:1754-1780,3087-3120).
 */
function explodeWeapon(
  input: IVehicleBlastInput,
  after: ReturnType<typeof resolveOneVehicleCritical>,
  damage: number,
): ReturnType<typeof resolveOneVehicleCritical> {
  const state = after.vehicle;
  if (input.targetDefinition?.vehicleInit?.hasCase) {
    const rear = VehicleLocation.REAR;
    const armor: Partial<Record<string, number>> = state.armor;
    const struck = applyVehicleDamageToLocation(
      state,
      rear,
      Math.min(damage, armor[rear] ?? 0),
    );
    input.emitDamage(struck.result);
    return stunCrewByCase(input, { ...after, vehicle: struck.state });
  }

  const struck = applyVehicleDamageToLocation(
    { ...state, armor: { ...state.armor, [input.location]: 0 } },
    input.location,
    damage,
  );
  input.emitDamage({
    ...struck.result,
    armorRemaining:
      (state.armor as Partial<Record<string, number>>)[input.location] ?? 0,
  });
  const destroyed = struck.result.destroyed;
  return {
    ...after,
    vehicle: {
      ...struck.state,
      armor: state.armor,
      ...(destroyed ? { destroyed, destructionCause: 'damage' as const } : {}),
    },
    moreRolls: destroyed ? 0 : 1,
  };
}

/**
 * The rotor a melee blow takes off a VTOL whatever its armor did. A vehicle
 * already brought to a stop, or wrecked, is left as it is.
 */
export function destroyStruckRotor(
  output: INativeHitEventWriter,
  targetId: string,
  { vehicle, unit }: IStruckVehicle,
): IStruckVehicle & { readonly criticals: readonly VehicleCritKind[] } {
  if (vehicle.destroyed || vehicle.motive.immobilized) {
    return { vehicle, unit, criticals: [] };
  }
  const struck = applyVehicleCritEffect(
    vehicle,
    { dice: [0, 0], roll: 0, kind: 'rotor_destroyed' },
    { engineType: EngineType.STANDARD, hasAmmoInSlot: false },
  );
  const critical = emitVehicleCriticalEvents(
    output,
    targetId,
    VTOLLocation.ROTOR,
    struck.applied,
    struck.state.destroyed,
  );
  return {
    vehicle: struck.state,
    unit: critical ? applyCriticalHitToUnit(unit, critical) : unit,
    criticals: ['rotor_destroyed'],
  };
}

function stunCrewByCase(
  input: IVehicleBlastInput,
  after: ReturnType<typeof resolveOneVehicleCritical>,
): ReturnType<typeof resolveOneVehicleCritical> {
  const { motive } = after.vehicle;
  const kind =
    motive.commanderHits > 0 && motive.driverHits > 0
      ? 'crew_killed'
      : 'crew_stunned';
  const stunned = applyVehicleCritEffect(
    after.vehicle,
    { dice: [0, 0], roll: 0, kind },
    { engineType: EngineType.STANDARD, hasAmmoInSlot: false },
  );
  const critical = emitVehicleCriticalEvents(
    input.output,
    input.targetId,
    input.location,
    stunned.applied,
    stunned.state.destroyed,
  );
  return {
    ...after,
    vehicle: stunned.state,
    unit: critical ? applyCriticalHitToUnit(after.unit, critical) : after.unit,
    kinds: [...after.kinds, kind],
  };
}

/**
 * The gun a "weapon destroyed" takes: on 1-3 the one the defender would give
 * up, the lowest Battle Value, on 4-6 the highest (MegaMek 48fcb2f64a1b
 * TWGameManager.java:22608-22632). A battle recorded without its vehicles'
 * guns names none and rolls nothing.
 */
function destroyedGun(
  { d6Roller, location, targetDefinition }: IVehicleCriticalDispatchInput,
  unit: IUnitGameState,
): { readonly id: string; readonly name: string } | undefined {
  const guns =
    targetDefinition?.vehicleInit?.criticalAvailability?.weaponsByLocation?.[
      location
    ]?.filter(
      ({ id }) => !unit.componentDamage?.weaponsDestroyed.includes(id),
    ) ?? [];
  if (guns.length === 0) return undefined;
  return d6Roller() < 4 ? guns[guns.length - 1] : guns[0];
}

/** A jam takes a gun at random (TWGameManager.java:22673-22675). */
function jammedGun(
  d6Roller: D6Roller,
  guns: ReturnType<typeof jammableVehicleGuns> = [],
): { readonly id: string; readonly name: string } | undefined {
  return selectSlotFromLocation(guns, d6Roller, () => true) ?? undefined;
}

function turretIsLocked(
  state: IVehicleCombatState,
  location: VehicleArmorLocation,
): boolean {
  if (location === VehicleLocation.TURRET) return isPrimaryTurretLocked(state);
  return (
    location === VehicleLocation.TURRET_2 && isSecondaryTurretLocked(state)
  );
}

export function emitVehicleCriticalEvents(
  output: INativeHitEventWriter,
  targetId: string,
  location: VehicleArmorLocation,
  crit: IVehicleCritRollResult,
  destroyed: boolean,
  gun?: { readonly id: string; readonly name: string },
  explosion?: number,
  /** The gun takes the hit and still works. */
  holds = false,
  /** What a passenger takes if this is a cargo hit. */
  cargoDamage?: number,
): ICriticalHitResolvedPayload | undefined {
  if (crit.kind === 'none') {
    return undefined;
  }

  const critical = createCriticalHitResolvedEvent(
    output.gameId,
    output.nextSequence,
    output.turn,
    GamePhase.WeaponAttack,
    targetId,
    location,
    0,
    vehicleCritComponentTypes[crit.kind],
    gun?.name ?? vehicleCritComponentNames[crit.kind],
    holds ? GUN_DAMAGED : crit.kind,
    !holds &&
      (destroyed || (crit.kind === 'weapon_destroyed' && gun !== undefined)),
    undefined,
    undefined,
    gun?.id,
  );
  output.emit({
    ...critical,
    payload: {
      ...critical.payload,
      ...(crit.kind === 'turret_jammed' ? { clearableTurretJam: true } : {}),
      ...(explosion ? { explosionDamage: explosion } : {}),
      ...(crit.kind === 'ammo_explosion' ? { blastFollows: true } : {}),
      ...(crit.kind === 'cargo_hit' && cargoDamage ? { cargoDamage } : {}),
    },
  });

  if (
    crit.kind === 'crew_stunned' ||
    crit.kind === 'commander_hit' ||
    crit.kind === 'copilot_hit'
  ) {
    output.emit(
      createVehicleCrewStunnedEvent(
        output.gameId,
        output.nextSequence,
        output.turn,
        GamePhase.WeaponAttack,
        targetId,
        2,
      ),
    );
  }

  if (crit.kind === 'turret_locked') {
    output.emit(
      createTurretLockedEvent(
        output.gameId,
        output.nextSequence,
        output.turn,
        GamePhase.WeaponAttack,
        targetId,
        location === VehicleLocation.TURRET_2,
      ),
    );
  }

  if (crit.kind === 'weapon_destroyed' && !holds) {
    output.emit(
      createComponentDestroyedEvent(
        output.gameId,
        output.nextSequence,
        output.turn,
        targetId,
        location,
        'weapon',
        0,
        gun?.name ?? 'Vehicle weapon',
      ),
    );
  }

  if (crit.kind === 'rotor_destroyed') {
    output.emit(
      createVehicleImmobilizedEvent(
        output.gameId,
        output.nextSequence,
        output.turn,
        GamePhase.WeaponAttack,
        targetId,
        'rotor_destroyed',
      ),
    );
  }
  return critical.payload as ICriticalHitResolvedPayload;
}

function emitAmmoExplosionEvent(
  output: INativeHitEventWriter,
  targetId: string,
  location: VehicleArmorLocation | VehicleLocation,
  explodedAmmo: IAmmoSlotState,
  source: 'CritInduced' | 'DumpingHit',
): void {
  output.emit(
    createAmmoExplosionEvent(
      output.gameId,
      output.nextSequence,
      output.turn,
      GamePhase.WeaponAttack,
      targetId,
      location,
      computeAmmoExplosionDamage(explodedAmmo),
      source,
      {
        binId: explodedAmmo.binId,
        weaponType: explodedAmmo.weaponType,
        roundsDestroyed: explodedAmmo.remainingRounds,
      },
    ),
  );
}

const vehicleCritComponentTypes: Record<VehicleCritKind, string> = {
  ammo_explosion: 'ammo',
  cargo_hit: 'cargo',
  commander_hit: 'commander',
  copilot_hit: 'copilot',
  crew_killed: 'crew',
  crew_stunned: 'crew',
  driver_hit: 'driver',
  engine_hit: 'engine',
  flight_stabilizer: 'stabilizer',
  fuel_tank: 'engine',
  none: 'none',
  pilot_hit: 'driver',
  rotor_damage: 'rotor',
  rotor_destroyed: 'rotor',
  sensor_hit: 'sensor',
  stabilizer_hit: 'stabilizer',
  turret_destroyed: 'turret',
  turret_jammed: 'turret',
  turret_locked: 'turret',
  weapon_destroyed: 'weapon',
  weapon_jammed: 'weapon',
};

const vehicleCritComponentNames: Record<VehicleCritKind, string> = {
  ammo_explosion: 'Ammo',
  cargo_hit: 'Cargo',
  commander_hit: 'Commander',
  copilot_hit: 'Copilot',
  crew_killed: 'Crew killed',
  crew_stunned: 'Crew',
  driver_hit: 'Driver',
  engine_hit: 'Engine',
  flight_stabilizer: 'Flight stabilizer',
  fuel_tank: 'Fuel Tank',
  none: 'None',
  pilot_hit: 'Pilot',
  rotor_damage: 'Rotor damage',
  rotor_destroyed: 'Rotor destroyed',
  sensor_hit: 'Sensor',
  stabilizer_hit: 'Stabilizer',
  turret_destroyed: 'Turret destroyed',
  turret_jammed: 'Turret jammed',
  turret_locked: 'Turret locked',
  weapon_destroyed: 'Vehicle weapon',
  weapon_jammed: 'Vehicle weapon jammed',
};

function hasExplosiveAmmoForVehicle(
  ammoState: Record<string, IAmmoSlotState> | undefined,
): boolean {
  return Object.values(ammoState ?? {}).some(
    (bin) => bin.isExplosive && bin.remainingRounds > 0,
  );
}

function computeAmmoExplosionDamage(ammo: IAmmoSlotState): number {
  return ammo.remainingRounds * (ammo.damagePerRound ?? 1);
}
