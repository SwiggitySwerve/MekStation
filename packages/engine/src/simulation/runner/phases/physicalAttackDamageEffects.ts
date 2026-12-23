import { IGameState } from '@/types/gameplay';
import { applyEvent } from '@/utils/gameplay/gameState';
import {
  chargeAttackerHitArc,
  isZweihanderPhysicalAttackType,
  splitPhysicalDamageIntoClusters,
} from '@/utils/gameplay/physicalAttacks';
import {
  CHAIN_WHIP_SNARE_PSR,
  rollChainWhipSnare,
} from '@/utils/gameplay/physicalAttacks/chainWhip';
import {
  LANCE_PIERCE_CRITICAL_MODIFIER,
  LANCE_PIERCE_DAMAGE,
  rollLancePierce,
} from '@/utils/gameplay/physicalAttacks/lancePenetration';
import { rollRetractableBladeBreak } from '@/utils/gameplay/physicalAttacks/retractableBlade';
import { getWeakLegsCriticalLocations } from '@/utils/gameplay/quirkModifiers';

import type { PhysicalAttackResolutionOptions } from './physicalAttackResolutionTypes';

import { emitPhysicalCriticalEvents } from './physicalAttackCriticalEvents';
import {
  applyDfaAttackerLegDamage,
  applyPhysicalCriticalHits,
  applyPhysicalDamageClusters,
} from './physicalAttackDamage';
import { applyPhysicalDamage } from './physicalAttackDamageApplication';
import {
  clearBrushOffSwarmingState,
  removeOneBrushOffINarcPod,
  zweihanderSelfCriticalLocations,
} from './physicalAttackHelpers';
import { queuePendingPSR } from './physicalAttackPsr';
import { applyGrappleState } from './physicalAttackState';

export function applyPhysicalDamageEffects(
  options: PhysicalAttackResolutionOptions & {
    readonly brushOffSelectedINarcPod?: NonNullable<
      PhysicalAttackResolutionOptions['selectedINarcPod']
    >;
  },
): IGameState {
  let currentState = applyTargetPhysicalDamage(options);
  currentState = applyBladeBreak({ ...options, state: currentState });
  currentState = applyWeakLegsChecks(
    { ...options, state: currentState },
    'target',
  );
  currentState = applyChainWhipSnare({ ...options, state: currentState });
  currentState = applyBrushOffHitEffects({ ...options, state: currentState });
  currentState = applyGrappleHitEffects({ ...options, state: currentState });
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
  const targetClusters =
    options.attackType === 'charge' || options.attackType === 'dfa'
      ? splitPhysicalDamageIntoClusters(options.result.targetDamage)
      : [options.result.targetDamage];
  const state = applyPhysicalDamageClusters({
    state: options.state,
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
  });
  return applyLancePierce({ ...options, state });
}

function applyBladeBreak(options: PhysicalAttackResolutionOptions): IGameState {
  const { events, state, unitId } = options;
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
    !rollLancePierce(attackType, state.units[target.id], location, d6Roller)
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
    !rollChainWhipSnare(attackInput, result, state.units[target.id], d6Roller)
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
  if (
    !options.declaredTwoHandedZweihander ||
    options.result.restrictionReasonCode !== undefined ||
    !isZweihanderPhysicalAttackType(options.attackType)
  ) {
    return options.state;
  }
  return applyPhysicalCriticalHits({
    state: options.state,
    events: options.events,
    gameId: options.gameId,
    unitId: options.unitId,
    locations: zweihanderSelfCriticalLocations(
      options.attackType,
      options.effectiveLimb,
    ),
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
  });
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
