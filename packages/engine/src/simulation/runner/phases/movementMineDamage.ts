import type {
  CombatLocation,
  IGameEvent,
  IGameState,
  IUnitGameState,
  GamePhase,
} from '@/types/gameplay';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import type { D6Roller } from '@/utils/gameplay/hitLocation';

import {
  applyDamageResultToState,
  buildDamageState,
} from '@/simulation/runner/SimulationRunnerState';
import { buildDefaultComponentDamageState } from '@/utils/gameplay/componentDamage';
import {
  type IUnitDamageState,
  type IResolveDamageResult,
  phaseDamageOf,
  resolveDamage,
} from '@/utils/gameplay/damage';
import { criticalSlotsNow } from '@/utils/gameplay/weaponExplosion';
import { entryAt } from '@/utils/indexed';

import {
  emitMovementDamageChainEvents,
  queueMineDamageThresholdPSR,
} from './movementMineDamageEvents';
import { appendUnitDestroyedEvent } from './utils';
import { persistDamageManifest } from './weaponAttackHitResolutionState';

/** The slots a side torso takes with it when the blast reaches one. */
function withCriticalSlots(
  damageState: IUnitDamageState,
  unit: IUnitGameState,
  manifestsByUnit: Map<string, CriticalSlotManifest> | undefined,
): IUnitDamageState {
  return {
    ...damageState,
    criticalContext: {
      unitId: unit.id,
      manifest: criticalSlotsNow(unit, manifestsByUnit?.get(unit.id)),
      componentDamage:
        unit.componentDamage ?? buildDefaultComponentDamageState(),
    },
  };
}

/** One blow of mine damage in the runner's own state; mines roll no criticals. */
export function applyMineBlowToBattleMech(options: {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  location: CombatLocation;
  damage: number;
  phase: GamePhase;
  d6Roller: D6Roller;
  manifestsByUnit?: Map<string, CriticalSlotManifest>;
}): {
  readonly state: IGameState;
  readonly locationDamages: IResolveDamageResult['result']['locationDamages'];
} {
  const { damage, d6Roller, events, gameId, location, phase, unitId } = options;
  let currentState = options.currentState;
  const unitBeforeDamage = entryAt(currentState.units, unitId);
  const damageState = buildDamageState(unitBeforeDamage);
  const damageResult = resolveDamage(
    withCriticalSlots(damageState, unitBeforeDamage, options.manifestsByUnit),
    location,
    damage,
    d6Roller,
    { rollCriticalHits: false, shields: true },
  );

  currentState = applyDamageResultToState(
    currentState,
    unitId,
    damageResult.state,
    damageResult.result,
    damageResult.componentDamage,
  );
  persistDamageManifest({
    manifestsByUnit: options.manifestsByUnit,
    targetId: unitId,
    manifest: damageResult.manifest,
  });
  const unitAfterDamage = entryAt(currentState.units, unitId);
  emitMovementDamageChainEvents({
    events,
    gameId,
    phase,
    turn: currentState.turn,
    unitId,
    damageResult,
    previouslyDestroyed: damageState.destroyedLocations,
    target: unitAfterDamage,
  });

  return {
    state: {
      ...currentState,
      units: {
        ...currentState.units,
        [unitId]: {
          ...unitAfterDamage,
          damageThisPhase:
            (unitAfterDamage.damageThisPhase ?? 0) +
            phaseDamageOf(damageResult.result.locationDamages, damage),
        },
      },
    },
    locationDamages: damageResult.result.locationDamages,
  };
}

/** The 20+ damage check and the destruction of a unit after its mine damage. */
export function settleMineDamage(options: {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  phase: GamePhase;
}): IGameState {
  const { events, gameId, phase, unitId } = options;
  const currentState = queueMineDamageThresholdPSR(options);
  const unit = entryAt(currentState.units, unitId);
  if (unit.destroyed) {
    appendUnitDestroyedEvent({
      events,
      gameId,
      turn: currentState.turn,
      phase,
      unitId,
      cause: unit.destructionCause ?? 'damage',
      actorId: unitId,
    });
  }
  return currentState;
}

export function applyInfernoMinefieldExternalHeatToBattleMech(options: {
  currentState: IGameState;
  unitId: string;
  externalHeat: number;
}): IGameState {
  const { externalHeat, unitId } = options;
  const unit = options.currentState.units[unitId];
  if (
    !unit ||
    unit.destroyed ||
    externalHeat <= 0 ||
    !Number.isFinite(externalHeat)
  ) {
    return options.currentState;
  }

  return {
    ...options.currentState,
    units: {
      ...options.currentState.units,
      [unitId]: {
        ...unit,
        pendingExternalHeat:
          Math.max(0, unit.pendingExternalHeat ?? 0) + externalHeat,
        infernoBurning: true,
      },
    },
  };
}
