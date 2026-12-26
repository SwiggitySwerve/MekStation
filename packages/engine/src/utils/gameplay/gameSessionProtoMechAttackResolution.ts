/**
 * Resolve one weapon hit on a ProtoMech into ordered game events.
 *
 * Rules come from the `protomech/` owners (hit table, damage step,
 * criticals), all cited at pinned MegaMek. This file only reads live state,
 * consumes the injected dice in MegaMek order and writes existing event
 * shapes:
 *   location 2d6 (`diceRoller`) -> per location: armor/structure damage,
 *   pilot damage from a destroyed location (consciousness 2d6 on `d6Roller`),
 *   one critical determination 2d6 (`d6Roller`) when structure was damaged,
 *   then excess damage to the Torso (`TWDamageManager.java:577-751`).
 *
 * Head criticals are `CriticalHitResolved { componentType: 'sensor' }`, which
 * also counts as a sensor hit; others use `componentType: 'proto_system'`. The
 * fold counts both per location (`gameState/protoMechCombatStateUpdates.ts`).
 * A torso critical can take equipment with it, and a near miss costs a glider
 * a wing hit. Locations are keyed by `ProtoLocation` values ('Head',
 * 'Torso', ...), matching `protoMechInit`.
 *
 * The caller checks `isSupportedProtoMechDamageState` (`protomech/structure.ts`)
 * before firing; this owner refuses an unsupported state before it rolls or
 * emits anything.
 */
import type {
  IProtoMechCombatState,
  IUnitGameState,
  IWeaponAttackData,
} from '@/types/gameplay';

import { GamePhase } from '@/types/gameplay';
import { ProtoChassis, ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import type {
  INativeAttackHit,
  INativeHitEventWriter,
} from './nativeAttackHitEvents';

import { criticalRollModifier } from './criticalHitResolution/criticalRollModifier';
import { PILOT_DEATH_WOUND_THRESHOLD } from './damage/constants';
import { coreRollIn, resolvePilotConsciousnessCheck } from './damage/pilot';
import { infernoTriples, isInfernoShot } from './damage/targetHeat';
import { roll2d6 } from './diceTypes';
import {
  createAttackResolvedEvent,
  createCriticalHitResolvedEvent,
  createDamageAppliedEvent,
  createLocationDestroyedEvent,
  createPilotHitEvent,
  createTransferDamageEvent,
} from './gameEvents';
import {
  applyProtoCriticalHits,
  PROTO_CRITICAL_SLOTS,
  PROTO_POSSIBLE_PILOT_DAMAGE,
  PROTO_WING_HIT_EFFECT,
  protoCriticalHitCount,
  protoCriticals,
  torsoMountHit,
} from './protomech/criticalHits';
import { applyProtoLocationDamage } from './protomech/damage';
import { determineProtoHitLocationFromRoll } from './protomech/hitLocation';
import {
  type IProtoMechLiveProtection,
  protoMechLiveProtection,
} from './protomech/liveProtection';
import { isSupportedProtoMechDamageState } from './protomech/structure';
import { isMissileWeapon } from './specialWeaponMechanics/missileMechanics';

/** `componentType` of non-Head ProtoMech system criticals. */
const PROTO_SYSTEM_CRITICAL_COMPONENT = 'proto_system';
/** `componentType` of Head criticals; also folded into `sensorHits`. */
const PROTO_HEAD_CRITICAL_COMPONENT = 'sensor';

/** Live view of a ProtoMech assembled from authoritative state. */
interface IProtoMechLiveState extends IProtoMechLiveProtection {
  readonly critsHit: Partial<Record<ProtoLocation, number>>;
  readonly pilotWounds: number;
}

/**
 * Build the live ProtoMech view. Armor and structure come from the reduced
 * unit state, which `DamageApplied` keeps current, and fall back to the
 * initial ProtoMech state for locations not yet damaged.
 */
export function buildProtoMechLiveState(
  targetState: IUnitGameState,
  protoState: IProtoMechCombatState,
): IProtoMechLiveState {
  const protection = protoMechLiveProtection(targetState, protoState);
  const unit = {
    combatState: { kind: 'proto', state: protoState } as const,
    destroyedLocations: [...protection.destroyed],
  };
  const critsHit = Object.fromEntries(
    Object.values(ProtoLocation).map((location) => [
      location,
      protoCriticals(unit, location),
    ]),
  );

  return {
    ...protection,
    critsHit,
    pilotWounds: targetState.pilotWounds,
  };
}

/**
 * Pilot hits a location has already caused. Head, Arm and Leg locations
 * cause their single hit exactly when they are destroyed; each Torso
 * critical causes one (`ProtoMek.java:129,251-258`).
 */
function pilotDamageTaken(
  live: IProtoMechLiveState,
  location: ProtoLocation,
): number {
  if (location === ProtoLocation.TORSO) {
    return Math.min(
      PROTO_POSSIBLE_PILOT_DAMAGE[location],
      live.critsHit[location] ?? 0,
    );
  }
  return live.destroyed.has(location)
    ? PROTO_POSSIBLE_PILOT_DAMAGE[location]
    : 0;
}

/** Read a live value the support predicate guarantees; never invent one. */
function requireLive(
  values: Partial<Record<ProtoLocation, number>>,
  location: ProtoLocation,
  kind: 'armor' | 'structure',
): number {
  const value = values[location];
  if (value === undefined) {
    throw new Error(`ProtoMech ${kind} for '${location}' is missing.`);
  }
  return value;
}

type ProtoDestructionCause = 'damage' | 'pilot_death';

/** What damage to a ProtoMech reads, whether a weapon did it or a fire. */
type BurningProtoMech = Pick<
  INativeAttackHit,
  | 'targetId'
  | 'attackerId'
  | 'targetState'
  | 'glancingModifier'
  | 'd6Roller'
  | 'diceRoller'
>;

interface IResolutionContext {
  readonly protoState: IProtoMechCombatState;
  readonly input: BurningProtoMech;
  readonly output: INativeHitEventWriter;
  live: {
    armor: Partial<Record<ProtoLocation, number>>;
    structure: Partial<Record<ProtoLocation, number>>;
    destroyed: Set<ProtoLocation>;
    critsHit: Partial<Record<ProtoLocation, number>>;
    /** Torso equipment this hit or an earlier one destroyed. */
    lostEquipment: Set<string>;
    pilotWounds: number;
    /** False once a check this hit or an earlier one failed. */
    pilotConscious: boolean;
    edgePointsRemaining: number | undefined;
  };
}

function emitPilotHit(
  ctx: IResolutionContext,
  wounds: number,
  location: ProtoLocation,
): boolean {
  const { input, output, live } = ctx;
  const totalWounds = live.pilotWounds + wounds;
  const check = resolvePilotConsciousnessCheck(
    totalWounds,
    wounds,
    input.targetState.abilities ?? [],
    input.d6Roller,
    input.targetState.pilotToughness ?? 0,
    {
      edgePointsRemaining: live.edgePointsRemaining,
      turn: output.turn,
      unitId: input.targetId,
      pilotConscious: live.pilotConscious,
      coreRoll: coreRollIn(input.targetState, output.phase),
    },
  );
  output.emit(
    createPilotHitEvent({
      gameId: output.gameId,
      sequence: output.nextSequence,
      turn: output.turn,
      phase: GamePhase.WeaponAttack,
      unitId: input.targetId,
      wounds,
      totalWounds,
      source: location === ProtoLocation.HEAD ? 'head_hit' : 'mech_destruction',
      consciousnessCheckRequired: check.consciousnessCheckRequired,
      consciousnessCheckPassed: check.conscious,
      edge: {
        edgeReroll: check.edgeReroll,
        edgeSuperseded: check.edgeSuperseded,
        edgeTrigger: check.edgeTrigger,
        edgePointsRemaining: check.edgePointsRemaining,
      },
    }),
  );
  live.pilotWounds = totalWounds;
  if (check.conscious === false) live.pilotConscious = false;
  if (check.edgePointsRemaining !== undefined) {
    live.edgePointsRemaining = check.edgePointsRemaining;
  }
  return totalWounds >= PILOT_DEATH_WOUND_THRESHOLD;
}

function emitLocationDestroyed(
  ctx: IResolutionContext,
  location: ProtoLocation,
): void {
  ctx.output.emit(
    createLocationDestroyedEvent({
      gameId: ctx.output.gameId,
      sequence: ctx.output.nextSequence,
      turn: ctx.output.turn,
      unitId: ctx.input.targetId,
      location,
    }),
  );
}

/** A location destroyed without damage (the 2nd Head critical, infernos). */
function emitCriticalLocationDestroyed(
  ctx: IResolutionContext,
  location: ProtoLocation,
): void {
  ctx.output.emit(
    createDamageAppliedEvent({
      gameId: ctx.output.gameId,
      sequence: ctx.output.nextSequence,
      turn: ctx.output.turn,
      unitId: ctx.input.targetId,
      sourceUnitId: ctx.input.attackerId,
      location,
      damage: 0,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    }),
  );
  emitLocationDestroyed(ctx, location);
}

/**
 * The torso equipment a torso critical takes with it, if its 1d6 finds a mount
 * that still works (`TWGameManager.java:21155-21257`).
 */
function destroyTorsoMount(ctx: IResolutionContext): void {
  const { input, live, output, protoState } = ctx;
  const index = torsoMountHit(input.d6Roller(), {
    isQuad: protoState.chassisType === ProtoChassis.QUAD,
    tonnage: input.targetState.tonnage ?? 0,
  });
  const mount =
    index === undefined ? undefined : protoState.torsoMounts?.[index];
  if (mount === undefined || live.lostEquipment.has(mount)) return;
  live.lostEquipment.add(mount);
  output.emit(
    createCriticalHitResolvedEvent({
      gameId: output.gameId,
      sequence: output.nextSequence,
      turn: output.turn,
      phase: GamePhase.WeaponAttack,
      unitId: input.targetId,
      location: ProtoLocation.TORSO,
      slotIndex: index ?? 0,
      componentType: 'equipment',
      componentName: mount,
      ...(input.targetState.weaponLocationById?.[mount] && { weaponId: mount }),
      effect: 'equipment_destroyed',
      destroyed: true,
    }),
  );
}

function resolveCriticals(
  ctx: IResolutionContext,
  location: ProtoLocation,
): ProtoDestructionCause | undefined {
  const { input, output, live } = ctx;
  const roll = roll2d6(input.d6Roller);
  const applied = applyProtoCriticalHits({
    location,
    hits: protoCriticalHitCount(
      roll.total +
        (input.glancingModifier ?? 0) +
        criticalRollModifier(input.targetState, location),
    ),
    critsHit: live.critsHit[location] ?? 0,
    pilotDamageTaken: pilotDamageTaken(live, location),
  });
  for (const critical of applied) {
    live.critsHit[location] = critical.numHit;
    const isHead = location === ProtoLocation.HEAD;
    output.emit(
      createCriticalHitResolvedEvent({
        gameId: output.gameId,
        sequence: output.nextSequence,
        turn: output.turn,
        phase: GamePhase.WeaponAttack,
        unitId: input.targetId,
        location,
        slotIndex: critical.slotIndex,
        componentType: isHead
          ? PROTO_HEAD_CRITICAL_COMPONENT
          : PROTO_SYSTEM_CRITICAL_COMPONENT,
        componentName: critical.systemName,
        effect: critical.unitDestroyed
          ? 'proto_torso_destroyed'
          : critical.locationDestroyed
            ? 'proto_location_destroyed'
            : isHead
              ? 'proto_head_sensor_hit'
              : 'proto_system_hit',
        destroyed: true,
      }),
    );
    if (critical.locationDestroyed && !live.destroyed.has(location)) {
      live.destroyed.add(location);
      emitCriticalLocationDestroyed(ctx, location);
    }
    if (location === ProtoLocation.TORSO && !critical.unitDestroyed)
      destroyTorsoMount(ctx);
    // The 3rd Torso critical destroys the ProtoMech before its shaded pilot
    // hit applies (`TWGameManager.java:21152-21153,21346-21356`), so the
    // cause stays 'damage' even when that hit kills the pilot.
    const pilotDied = critical.pilotHit && emitPilotHit(ctx, 1, location);
    if (critical.unitDestroyed) return 'damage';
    if (pilotDied) return 'pilot_death';
  }
  return undefined;
}

/**
 * Emit the events for one weapon hit on a ProtoMech. Returns the
 * `UnitDestroyed` cause when the hit destroys it; the caller emits that
 * event once.
 *
 * Throws, before any roll or event, when
 * `isSupportedProtoMechDamageState(protoState)` is false.
 */
export function emitProtoMechAttackHit(
  input: INativeAttackHit,
  protoState: IProtoMechCombatState,
  output: INativeHitEventWriter,
): ProtoDestructionCause | undefined {
  if (!isSupportedProtoMechDamageState(protoState)) {
    throw new Error(
      `ProtoMech '${protoState.unitId}' fails ` +
        `isSupportedProtoMechDamageState (protomech/structure.ts); ` +
        `callers must refuse the attack before firing.`,
    );
  }
  const ctx = resolutionContext(input, protoState, output);
  if (isInfernoShot(input.weaponData)) {
    const { missiles, triples } = infernoTriples(
      input.weaponData.damage,
      input.targetState.pendingExternalHeat,
    );
    emitAttackResolved(input, output, undefined, 0, missiles);
    let cause: ProtoDestructionCause | undefined;
    for (let triple = 0; triple < triples && !cause; triple++)
      cause = burnLocation(ctx, protoState);
    return cause;
  }

  const { location } = rollLocation(input, protoState);
  emitAttackResolved(
    input,
    output,
    location ?? undefined,
    input.weaponData.damage,
  );

  if (location === null) {
    emitNearMiss(ctx);
    return undefined;
  }

  return applyProtoDamageChain(ctx, location, input.weaponData.damage);
}

/**
 * Fire on a ProtoMech, from every third inferno missile or a burning hex: the
 * location rolled is gone, without a critical roll; on a near miss nothing is
 * (TWGameManager.java:7690-7726, :17637-17670).
 */
export function burnProtoMech(
  input: BurningProtoMech,
  protoState: IProtoMechCombatState,
  output: INativeHitEventWriter,
): ProtoDestructionCause | undefined {
  return burnLocation(resolutionContext(input, protoState, output), protoState);
}

function burnLocation(
  ctx: IResolutionContext,
  protoState: IProtoMechCombatState,
): ProtoDestructionCause | undefined {
  const { location } = rollLocation(ctx.input, protoState);
  if (location === null) emitNearMiss(ctx);
  if (location === null || ctx.live.destroyed.has(location)) return undefined;
  return applyProtoDamageChain(
    ctx,
    location,
    requireLive(ctx.live.armor, location, 'armor') +
      requireLive(ctx.live.structure, location, 'structure'),
    false,
  );
}

function resolutionContext(
  input: BurningProtoMech,
  protoState: IProtoMechCombatState,
  output: INativeHitEventWriter,
): IResolutionContext {
  const seed = buildProtoMechLiveState(input.targetState, protoState);
  return {
    input,
    output,
    protoState,
    live: {
      armor: { ...seed.armor },
      structure: { ...seed.structure },
      destroyed: new Set(seed.destroyed),
      critsHit: { ...seed.critsHit },
      lostEquipment: new Set(input.targetState.destroyedEquipment),
      pilotWounds: seed.pilotWounds,
      pilotConscious: input.targetState.pilotConscious,
      edgePointsRemaining: input.targetState.edgePointsRemaining,
    },
  };
}

function rollLocation(input: BurningProtoMech, state: IProtoMechCombatState) {
  const { dice } = input.diceRoller();
  return determineProtoHitLocationFromRoll([dice[0] ?? 0, dice[1] ?? 0], state);
}

function emitAttackResolved(
  input: INativeAttackHit,
  output: INativeHitEventWriter,
  location: ProtoLocation | undefined,
  damage: number,
  targetHeat?: number,
): void {
  output.emit(
    createAttackResolvedEvent({
      gameId: output.gameId,
      sequence: output.nextSequence,
      turn: output.turn,
      attackerId: input.attackerId,
      targetId: input.targetId,
      weaponId: input.weaponId,
      roll: input.attackRollTotal,
      toHitNumber: input.toHitNumber,
      hit: true,
      location,
      damage,
      targetHeat,
      heat: input.weaponData.heat,
      attackerArc: input.attackDirection,
      ammoBinId: input.ammoBinId ?? null,
    }),
  );
}

/**
 * A near miss deals no damage, but hits a glider's wings
 * (`TWDamageManager.java:318-329`).
 */
function emitNearMiss({ input, output, protoState }: IResolutionContext): void {
  if (protoState.chassisType !== ProtoChassis.GLIDER) return;
  output.emit(
    createCriticalHitResolvedEvent({
      gameId: output.gameId,
      sequence: output.nextSequence,
      turn: output.turn,
      phase: GamePhase.WeaponAttack,
      unitId: input.targetId,
      location: ProtoLocation.TORSO,
      slotIndex: 0,
      componentType: PROTO_SYSTEM_CRITICAL_COMPONENT,
      componentName: 'Wing',
      effect: PROTO_WING_HIT_EFFECT,
      destroyed: false,
    }),
  );
}

function applyProtoDamageChain(
  ctx: IResolutionContext,
  firstLocation: ProtoLocation,
  damage: number,
  rollsCriticals = true,
): ProtoDestructionCause | undefined {
  const { input, output, live } = ctx;
  let location: ProtoLocation | null = firstLocation;
  let remaining = damage;

  while (location !== null && remaining > 0) {
    const step = applyProtoLocationDamage({
      location,
      damage: remaining,
      armor: requireLive(live.armor, location, 'armor'),
      structure: requireLive(live.structure, location, 'structure'),
      destroyed: live.destroyed.has(location),
      pilotDamageTaken: pilotDamageTaken(live, location),
    });

    if (step.absorbed > 0) {
      live.armor[location] = step.armorRemaining;
      live.structure[location] = step.structureRemaining;
      output.emit(
        createDamageAppliedEvent({
          gameId: output.gameId,
          sequence: output.nextSequence,
          turn: output.turn,
          unitId: input.targetId,
          sourceUnitId: input.attackerId,
          location,
          damage: step.absorbed,
          armorRemaining: step.armorRemaining,
          structureRemaining: step.structureRemaining,
          locationDestroyed: step.locationDestroyed,
        }),
      );
    }
    if (step.locationDestroyed) {
      emitLocationDestroyed(ctx, location);
      // The structure is gone now; MegaMek marks the slots hit only after
      // the critical roll below (`TWDamageManager.java:727,735`).
      live.destroyed.add(location);
    }

    if (step.pilotHits > 0 && emitPilotHit(ctx, step.pilotHits, location)) {
      return 'pilot_death';
    }
    if (step.unitDestroyed) return 'damage';

    if (step.criticalRoll && rollsCriticals) {
      const cause = resolveCriticals(ctx, location);
      if (cause) return cause;
    }
    if (step.locationDestroyed) {
      live.critsHit[location] = PROTO_CRITICAL_SLOTS[location];
    }

    if (step.transferTo !== null) {
      output.emit(
        createTransferDamageEvent({
          gameId: output.gameId,
          sequence: output.nextSequence,
          turn: output.turn,
          unitId: input.targetId,
          fromLocation: location,
          toLocation: step.transferTo,
          damage: step.remaining,
        }),
      );
    }
    location = step.transferTo;
    remaining = step.remaining;
  }
  return undefined;
}
