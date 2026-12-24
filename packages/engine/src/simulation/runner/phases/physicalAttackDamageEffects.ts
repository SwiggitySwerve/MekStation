import type { IGameState } from '@/types/gameplay';

import { GamePhase } from '@/types/gameplay';
import { applyEvent } from '@/utils/gameplay/gameState';
import { applyPheromoneImpairment } from '@/utils/gameplay/gameState/physicalAttackResolution';
import {
  chargeAttackerHitArc,
  rollMeleeHitLocation,
  splitPhysicalDamageIntoClusters,
} from '@/utils/gameplay/physicalAttacks';
import {
  CHAIN_WHIP_SNARE_PSR,
  rollChainWhipSnare,
} from '@/utils/gameplay/physicalAttacks/chainWhip';
import { strikingLimb } from '@/utils/gameplay/physicalAttacks/kickLeg';
import {
  LANCE_PIERCE_CRITICAL_MODIFIER,
  LANCE_PIERCE_DAMAGE,
  rollLancePierce,
} from '@/utils/gameplay/physicalAttacks/lancePenetration';
import {
  bladeCriticalLocations,
  rollRetractableBladeBreak,
} from '@/utils/gameplay/physicalAttacks/retractableBlade';
import { destroysVtolRotor } from '@/utils/gameplay/physicalAttacks/rotorStrike';
import { hasWorkingSpikes } from '@/utils/gameplay/physicalAttacks/spikes';
import { zweihanderCriticalLocations } from '@/utils/gameplay/physicalAttacks/zweihander';
import { getWeakLegsCriticalLocations } from '@/utils/gameplay/quirkModifiers';
import { entryAt } from '@/utils/indexed';

import type { PhysicalAttackResolutionOptions } from './physicalAttackResolutionTypes';

import { emitPhysicalCriticalEvents } from './physicalAttackCriticalEvents';
import {
  applyDfaAttackerLegDamage,
  applyPhysicalCriticalHits,
  applyPhysicalDamageClusters,
  applySpikeRetaliation,
} from './physicalAttackDamage';
import { applyPhysicalDamage } from './physicalAttackDamageApplication';
import {
  clearBrushOffSwarmingState,
  removeOneBrushOffINarcPod,
} from './physicalAttackHelpers';
import { applyLegAttackCheck } from './physicalAttackLegCheck';
import { queuePendingPSR } from './physicalAttackPsr';
import { applyGrappleState } from './physicalAttackState';
import { shelterRunnerBlows } from './weaponAttackDamageableCover';

export function applyPhysicalDamageEffects(
  options: PhysicalAttackResolutionOptions & {
    readonly brushOffSelectedINarcPod?: NonNullable<
      PhysicalAttackResolutionOptions['selectedINarcPod']
    >;
  },
): IGameState {
  let currentState = applyTargetPhysicalDamage(options);
  currentState = applyPushSpikes({ ...options, state: currentState });
  currentState = applyBladeBreak({ ...options, state: currentState });
  currentState = applyLegAttackCheck({ ...options, state: currentState });
  currentState = applyWeakLegsChecks(
    { ...options, state: currentState },
    'target',
  );
  currentState = applyChainWhipSnare({ ...options, state: currentState });
  currentState = applyBrushOffHitEffects({ ...options, state: currentState });
  currentState = applyGrappleHitEffects({ ...options, state: currentState });
  if (options.result.hit && options.attackType === 'pheromone-gas')
    currentState = {
      ...currentState,
      units: applyPheromoneImpairment(currentState.units, options.target.id),
    };
  currentState = applyTwoHandedZweihanderCriticals({
    ...options,
    state: currentState,
  });
  currentState = applyMissSelfDamage({
    ...options,
    state: currentState,
  });
  currentState = applyChargeAttackerDamage({ ...options, state: currentState });
  currentState = applyDfaAttackerLegDamageEffects({
    ...options,
    state: currentState,
  });
  return applyWeakLegsChecks({ ...options, state: currentState }, 'attacker');
}

function applyWeakLegsChecks(
  options: PhysicalAttackResolutionOptions,
  role: 'attacker' | 'target',
): IGameState {
  const unitId = role === 'target' ? options.target.id : options.unitId;
  const unit = options.state.units[unitId];
  const locations = getWeakLegsCriticalLocations(unit?.unitQuirks, {
    attackType: options.attackType,
    hit: options.result.hit,
    hitLocation: options.result.hitLocation,
    role,
    isQuad: unit?.isQuad,
    unitType: unit?.unitType,
  });
  return applyPhysicalCriticalHits({
    state: options.state,
    events: options.events,
    gameId: options.gameId,
    unitId,
    sourceUnitId: options.unitId,
    locations,
    rollNumber: true,
    d6Roller: options.d6Roller,
    optionalRules: options.optionalRules,
    manifestsByUnit: options.manifestsByUnit,
  });
}

function applyTargetPhysicalDamage(
  options: PhysicalAttackResolutionOptions,
): IGameState {
  if (!options.result.hit || options.result.targetDamage <= 0) {
    return options.state;
  }
  const clusters =
    options.attackType === 'charge' || options.attackType === 'dfa'
      ? splitPhysicalDamageIntoClusters(options.result.targetDamage)
      : [options.result.targetDamage];
  const sheltered = shelterRunnerBlows({
    ...options,
    grid: options.grid,
    phase: GamePhase.PhysicalAttack,
    attackerId: options.unitId,
    targetId: options.target.id,
    physicalAttack: options.attackType,
    damages: clusters,
  });
  const targetClusters = sheltered.damages.filter((damage) => damage > 0);
  if (targetClusters.length === 0) return sheltered.state;
  const state = applyPhysicalDamageClusters({
    state: sheltered.state,
    grid: options.grid,
    events: options.events,
    gameId: options.gameId,
    unitId: options.target.id,
    clusters: targetClusters,
    hitTable:
      options.result.hitTable ??
      (options.attackType === 'kick' ? 'kick' : 'punch'),
    hitArc: options.result.hitArc,
    d6Roller: options.d6Roller,
    optionalRules: options.optionalRules,
    sourceUnitId: options.unitId,
    firstHitLocation: options.result.hitLocation,
    firstHitEdge: options.result.hitLocationEdge,
    manifestsByUnit: options.manifestsByUnit,
    lance: options.attackType === 'lance',
    gas: options.attackType === 'toxin-gas',
    destroysRotor: destroysVtolRotor(options.attackType),
    spikes: {
      attackType: options.attackType,
      otherId: options.unitId,
      limb: strikingLimb(
        options.attackType,
        options.effectiveLimb,
        options.state.units[options.unitId],
        options.target,
      ),
    },
  });
  return applyLancePierce({ ...options, state });
}

function applyBladeBreak(options: PhysicalAttackResolutionOptions): IGameState {
  const { events, unitId } = options;
  const state = applyPhysicalCriticalHits({
    state: options.state,
    events,
    gameId: options.gameId,
    unitId: options.target.id,
    sourceUnitId: unitId,
    locations: bladeCriticalLocations(
      options.attackType,
      options.result.hit,
      options.result.hitLocation,
      options.state.units[options.target.id],
    ),
    rollNumber: true,
    d6Roller: options.d6Roller,
    optionalRules: options.optionalRules,
    manifestsByUnit: options.manifestsByUnit,
  });
  const broken = rollRetractableBladeBreak({
    attackType: options.attackType,
    hit: options.result.hit,
    unitId,
    manifest:
      options.manifestsByUnit?.get(unitId) ??
      state.units[unitId]?.criticalSlotManifest,
    limb: options.effectiveLimb,
    d6Roller: options.d6Roller,
  });
  if (!broken) return state;
  const from = events.length;
  emitPhysicalCriticalEvents({
    events,
    gameId: options.gameId,
    turn: state.turn,
    targetId: unitId,
    critEvents: [broken],
  });
  return events.slice(from).reduce(applyEvent, state);
}

function applyLancePierce(
  options: PhysicalAttackResolutionOptions,
): IGameState {
  const { attackType, d6Roller, result, state, target } = options;
  const location = result.hitLocation;
  if (
    location === undefined ||
    !rollLancePierce(
      attackType,
      entryAt(state.units, target.id),
      location,
      d6Roller,
    )
  ) {
    return state;
  }
  return applyPhysicalDamage({
    state,
    events: options.events,
    gameId: options.gameId,
    unitId: target.id,
    sourceUnitId: options.unitId,
    hitLocation: location,
    damage: LANCE_PIERCE_DAMAGE,
    internal: true,
    criticalHitModifier: LANCE_PIERCE_CRITICAL_MODIFIER,
    d6Roller,
    optionalRules: options.optionalRules,
    manifestsByUnit: options.manifestsByUnit,
  });
}

function applyChainWhipSnare(
  options: PhysicalAttackResolutionOptions,
): IGameState {
  const { attackInput, d6Roller, result, state, target } = options;
  if (
    !rollChainWhipSnare(
      attackInput,
      result,
      entryAt(state.units, target.id),
      d6Roller,
    )
  ) {
    return state;
  }
  return queuePendingPSR(state, target.id, {
    entityId: target.id,
    ...CHAIN_WHIP_SNARE_PSR,
  });
}

function applyBrushOffHitEffects(
  options: PhysicalAttackResolutionOptions & {
    readonly brushOffSelectedINarcPod?: PhysicalAttackResolutionOptions['selectedINarcPod'];
  },
): IGameState {
  if (!options.result.hit || options.attackType !== 'brush-off') {
    return options.state;
  }
  let currentState = options.state;
  if (options.attackInput.targetIsSwarmingInfantryOnAttacker === true) {
    currentState = clearBrushOffSwarmingState(currentState, options.target.id);
  }
  if (options.targetHasINarcPods) {
    currentState = removeOneBrushOffINarcPod(
      currentState,
      options.target.id,
      options.brushOffSelectedINarcPod,
    );
  }
  return currentState;
}

function applyGrappleHitEffects(
  options: PhysicalAttackResolutionOptions,
): IGameState {
  if (!options.result.hit || options.attackType !== 'grapple') {
    return options.state;
  }
  return applyGrappleState(options.state, options.unitId, options.target.id);
}

function applyTwoHandedZweihanderCriticals(
  options: PhysicalAttackResolutionOptions,
): IGameState {
  return applyPhysicalCriticalHits({
    state: options.state,
    events: options.events,
    gameId: options.gameId,
    unitId: options.unitId,
    locations: zweihanderCriticalLocations(
      options.attackInput,
      options.result,
      options.effectiveLimb,
    ),
    rollNumber: true,
    d6Roller: options.d6Roller,
    optionalRules: options.optionalRules,
    sourceUnitId: options.unitId,
    manifestsByUnit: options.manifestsByUnit,
  });
}

function applyMissSelfDamage(
  options: PhysicalAttackResolutionOptions,
): IGameState {
  if (
    options.result.hit ||
    options.result.attackerDamage <= 0 ||
    !options.result.hitLocation
  ) {
    return options.state;
  }
  return applyPhysicalDamageClusters({
    state: options.state,
    grid: options.grid,
    events: options.events,
    gameId: options.gameId,
    unitId: options.unitId,
    clusters: [options.result.attackerDamage],
    hitTable: 'punch',
    d6Roller: options.d6Roller,
    optionalRules: options.optionalRules,
    sourceUnitId: options.unitId,
    firstHitLocation: options.result.hitLocation,
    firstHitEdge: options.result.hitLocationEdge,
    manifestsByUnit: options.manifestsByUnit,
  });
}

function applyChargeAttackerDamage(
  options: PhysicalAttackResolutionOptions,
): IGameState {
  if (
    !options.result.hit ||
    options.attackType !== 'charge' ||
    options.result.attackerDamage <= 0
  ) {
    return options.state;
  }
  return applyPhysicalDamageClusters({
    state: options.state,
    grid: options.grid,
    events: options.events,
    gameId: options.gameId,
    unitId: options.unitId,
    clusters: splitPhysicalDamageIntoClusters(options.result.attackerDamage),
    hitTable: options.result.hitTable ?? 'punch',
    hitArc: chargeAttackerHitArc(options.unit, options.target),
    d6Roller: options.d6Roller,
    optionalRules: options.optionalRules,
    manifestsByUnit: options.manifestsByUnit,
    spikes: { attackType: 'charge', otherId: options.target.id },
  });
}

/** A push does no damage, but the spikes it lands on still hurt the arms. */
function applyPushSpikes(options: PhysicalAttackResolutionOptions): IGameState {
  const { attackType, result, state, target, unitId } = options;
  const unit = state.units[target.id];
  const manifest =
    options.manifestsByUnit?.get(target.id) ?? unit?.criticalSlotManifest;
  if (!result.hit || attackType !== 'push' || !hasWorkingSpikes(manifest)) {
    return state;
  }
  const { location } = rollMeleeHitLocation('punch', {
    defender: entryAt(state.units, target.id),
    turn: state.turn,
    d6Roller: options.d6Roller,
    arc: result.hitArc,
  });
  return applySpikeRetaliation(
    {
      ...options,
      unitId: target.id,
      spikes: { attackType, otherId: unitId },
    },
    location,
    0,
  ).state;
}

function applyDfaAttackerLegDamageEffects(
  options: PhysicalAttackResolutionOptions,
): IGameState {
  if (
    !options.result.hit ||
    options.attackType !== 'dfa' ||
    options.result.attackerDamage <= 0
  ) {
    return options.state;
  }
  return applyDfaAttackerLegDamage({
    state: options.state,
    events: options.events,
    gameId: options.gameId,
    unitId: options.unitId,
    clusters: splitPhysicalDamageIntoClusters(options.result.attackerDamage),
    d6Roller: options.d6Roller,
    optionalRules: options.optionalRules,
    manifestsByUnit: options.manifestsByUnit,
  });
}
