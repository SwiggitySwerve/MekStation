import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';
import type { IResolveDamageResult } from '@/utils/gameplay/damage/types';

import { IGameState, type CombatLocation } from '@/types/gameplay';
import { INARC_EXPLOSIVE_DAMAGE } from '@/utils/gameplay/designatorMarkers';
import { applyPhysicalEquipmentCriticalEvents } from '@/utils/gameplay/physicalAttacks/equipmentLifecycle';
import { resolveLowProfileGlancingHit } from '@/utils/gameplay/quirkModifiers';

export function applyHitLocationEdgePoints(
  currentState: IGameState,
  targetId: string,
  edgePointsRemaining: number | undefined,
): IGameState {
  if (edgePointsRemaining === undefined) return currentState;

  const target = currentState.units[targetId];
  return {
    ...currentState,
    units: {
      ...currentState.units,
      [targetId]: {
        ...target,
        edgePointsRemaining,
      },
    },
  };
}

export function resolveWeaponHitDamage(options: {
  baseDamage: number;
  isINarcExplosiveAmmo: boolean;
  location: CombatLocation;
  target: IGameState['units'][string] | undefined;
  attackRoll: number;
  toHitNumber: number;
  projectileCount?: number;
}): {
  readonly damage: number;
  readonly lowProfileCriticalHitModifier: number;
} {
  const {
    attackRoll,
    baseDamage,
    isINarcExplosiveAmmo,
    projectileCount,
    target,
    toHitNumber,
  } = options;
  const glancing = resolveLowProfileGlancingHit({
    targetQuirks: target?.unitQuirks,
    attackRoll,
    toHitNumber,
    damage: isINarcExplosiveAmmo ? INARC_EXPLOSIVE_DAMAGE : baseDamage,
    projectileResolved: projectileCount !== undefined,
  });

  return {
    damage: glancing.damage,
    lowProfileCriticalHitModifier: glancing.criticalHitModifier,
  };
}

export function persistDamageManifest(options: {
  manifestsByUnit: Map<string, CriticalSlotManifest> | undefined;
  targetId: string;
  manifest: CriticalSlotManifest | undefined;
}): void {
  const { manifest, manifestsByUnit, targetId } = options;
  if (manifestsByUnit && manifest) {
    manifestsByUnit.set(targetId, manifest);
  }
}

export function applyEquipmentCriticalEventsToState(
  currentState: IGameState,
  targetId: string,
  criticalEvents: IResolveDamageResult['criticalEvents'],
): IGameState {
  const targetAfterCriticals = applyPhysicalEquipmentCriticalEvents(
    currentState.units[targetId],
    criticalEvents,
  );
  if (targetAfterCriticals === currentState.units[targetId]) {
    return currentState;
  }

  return {
    ...currentState,
    units: {
      ...currentState.units,
      [targetId]: targetAfterCriticals,
    },
  };
}
