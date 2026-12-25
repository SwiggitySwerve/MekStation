/**
 * Tier 3 moment detection - Specialized tactical events
 * Detects: heat-crisis, mobility-kill, weapons-kill, rear-arc-hit (also in tier2), overkill (also in tier2)
 */

import type { IKeyMoment } from '@/types/simulation-viewer/IKeyMoment';

import {
  GameEventType,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

import { getPayload } from '../utils/getPayload';
import {
  type BattleState,
  type DetectorTrackingState,
  type MomentFactory,
  LEG_ACTUATOR_COMPONENTS,
  getUnitName,
} from './types';

export function processCriticalHitTier3(
  event: IGameEvent,
  battleState: BattleState,
  state: DetectorTrackingState,
  createMoment: MomentFactory,
): IKeyMoment[] {
  const payload = getPayload(event, GameEventType.CriticalHit);
  const moments: IKeyMoment[] = [];
  const targetName = getUnitName(battleState.units, payload.unitId);
  const relatedUnits = payload.sourceUnitId
    ? [payload.sourceUnitId, payload.unitId]
    : [payload.unitId];

  // Canonical ICriticalHitPayload.component is optional (legacy emitters may
  // omit it); both tier-3 detections require a named component.
  const component = payload.component;
  if (component === undefined) return moments;

  // 15. Mobility kill - leg actuator critical hit
  if (LEG_ACTUATOR_COMPONENTS.has(component)) {
    if (!state.mobilityKillDetected.has(payload.unitId)) {
      state.mobilityKillDetected.add(payload.unitId);

      moments.push(
        createMoment(
          'mobility-kill',
          event,
          `Mobility kill on ${targetName}: ${component} destroyed`,
          relatedUnits,
          state,
          { component, location: payload.location },
        ),
      );
    }
  }

  return moments;
}

// 16. Weapons kill - every weapon of a unit destroyed by critical hits
export function processWeaponsKill(
  event: IGameEvent,
  battleState: BattleState,
  state: DetectorTrackingState,
  createMoment: MomentFactory,
): IKeyMoment[] {
  const payload = getPayload(event, GameEventType.CriticalHitResolved);
  const { destroyed: isDestroyed, unitId, weaponId } = payload;
  const unit = battleState.units.find((u) => u.id === unitId);
  if (!isDestroyed || !weaponId || !unit?.weaponIds.includes(weaponId)) {
    return [];
  }

  if (!state.destroyedWeaponsPerUnit.has(unitId)) {
    state.destroyedWeaponsPerUnit.set(unitId, new Set());
  }
  const destroyed = state.destroyedWeaponsPerUnit.get(unitId)!;
  destroyed.add(weaponId);

  if (
    destroyed.size < unit.weaponIds.length ||
    state.weaponsKillDetected.has(unitId)
  ) {
    return [];
  }
  state.weaponsKillDetected.add(unitId);

  const attackerId = event.actorId;
  return [
    createMoment(
      'weapons-kill',
      event,
      `All weapons destroyed on ${getUnitName(battleState.units, unitId)}`,
      attackerId && attackerId !== unitId ? [attackerId, unitId] : [unitId],
      state,
      { destroyedWeapons: Array.from(destroyed) },
    ),
  ];
}

export function processHeatEffectApplied(
  event: IGameEvent,
  battleState: BattleState,
  state: DetectorTrackingState,
  createMoment: MomentFactory,
): IKeyMoment[] {
  // Audit 2026-06-09 G (W5.1b): the stale detector-local payload read
  // `payload.heat`, a field the runner's heatThresholdEvents emitter never
  // sets — the canonical IHeatEffectAppliedPayload carries `heatLevel`.
  const payload = getPayload(event, GameEventType.HeatEffectApplied);

  if (payload.effect !== 'shutdown') return [];

  const unitName = getUnitName(battleState.units, payload.unitId);

  return [
    createMoment(
      'heat-crisis',
      event,
      `Heat shutdown: ${unitName} shut down (${payload.heatLevel} heat)`,
      [payload.unitId],
      state,
      { heat: payload.heatLevel },
    ),
  ];
}
