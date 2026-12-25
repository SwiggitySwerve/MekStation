import {
  GameEventType,
  type IAttackDeclaredPayload,
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
} from '@/types/gameplay';
import { fireCrossingHeat } from '@/utils/gameplay/fireCrossing';
import {
  declaredMovementHeatForUnit,
  standUpTryHeat,
} from '@/utils/gameplay/movement/declaredHeat';
import { getHeatStartupShutdownAction } from '@/utils/gameplay/shutdownStartup';
import { entryAt } from '@/utils/indexed';

import type { IWeapon } from '../../ai/types';
import type { SeededRandom } from '../../core/SeededRandom';

import { applyRunnerHeatPilotDamage } from './heatPilotDamage';
import { applyRunnerStartupAttempt } from './heatStartup';
import {
  computeHeatAccounting,
  createHeatEmissionContext,
  emitHeatAccountingEvents,
} from './postCombatHeatAccounting';
import {
  applyHeatAmmoExplosions,
  applyHeatBlueShield,
  applyHeatCriticalDamage,
  applyHeatRadicalSinks,
  applyHeatShutdownCheck,
  commitHeatPhaseUnit,
  type CriticalSlotManifestsByUnit,
  wakePilotIfConsciousnessReturns,
} from './postCombatHeatLifecycle';
import { resetPhaseDamage } from './utils';

export function runHeatPhase(options: {
  state: IGameState;
  events?: IGameEvent[];
  gameId?: string;
  random?: SeededRandom;
  /**
   * Per `add-combat-fidelity-suite` Phase 1: per-unit hydrated weapon
   * list, keyed by runner unit id. When supplied, weapon heat is
   * sourced from the catalog per mount; without it, the legacy
   * synthetic-laser fallback fires.
   */
  weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
  grid?: IHexGrid;
  environmentalConditions?: IEnvironmentalConditions;
  maxTechHeatScale?: boolean;
  manifestsByUnit?: CriticalSlotManifestsByUnit;
  optionalRules?: readonly string[];
}): IGameState {
  const {
    environmentalConditions,
    grid,
    manifestsByUnit,
    maxTechHeatScale,
    state,
    weaponsByUnit,
  } = options;
  let currentState = { ...resetPhaseDamage(state) };
  const emission = createHeatEmissionContext(options);
  const turnEvents = (options.events ?? state.turnEvents).filter(
    (event) => event.turn === state.turn && event.gameId === state.gameId,
  );

  for (const unitId of Object.keys(currentState.units)) {
    const unit = entryAt(currentState.units, unitId);
    if (unit.destroyed || unit.hasEjected) {
      continue;
    }

    const accounting = computeHeatAccounting({
      manifest: manifestsByUnit?.get(unitId),
      unit,
      unitId,
      declaredMovementHeat: declaredMovementHeatForUnit(turnEvents, unitId),
      standUpHeat: standUpTryHeat(turnEvents, unit),
      fireCrossingHeat: fireCrossingHeat(turnEvents, unitId, grid),
      pulsedWeaponIds: pulsedWeaponIds(turnEvents, unitId),
      weaponsByUnit,
      grid,
      environmentalConditions,
    });
    emitHeatAccountingEvents({
      emission,
      state: currentState,
      unitId,
      accounting,
    });

    let heatPhaseUnit = applyHeatRadicalSinks({
      unit: accounting.unitAfterHeatAccounting,
      turn: currentState.turn,
      emission,
    });
    const action = getHeatStartupShutdownAction(
      heatPhaseUnit,
      accounting.newHeat,
    );
    heatPhaseUnit = applyRunnerStartupAttempt({
      unit: heatPhaseUnit,
      unitId,
      heat: accounting.newHeat,
      turn: currentState.turn,
      events: emission?.events,
      gameId: emission?.gameId,
      d6Roller: emission?.d6Roller,
      hotDogTargetNumberModifier: accounting.hotDogTargetNumberModifier,
    });

    const shutdownResult =
      action === 'shutdown-check'
        ? applyHeatShutdownCheck({
            unit: heatPhaseUnit,
            unitId,
            heat: accounting.newHeat,
            turn: currentState.turn,
            hotDogTargetNumberModifier: accounting.hotDogTargetNumberModifier,
            emission,
          })
        : { unit: heatPhaseUnit, shutdown: heatPhaseUnit.shutdown ?? false };
    heatPhaseUnit = shutdownResult.unit;

    const ammoResult = applyHeatAmmoExplosions({
      currentState,
      unit: heatPhaseUnit,
      unitId,
      heat: accounting.newHeat,
      emission,
      weaponsByUnit,
      targetNumberModifier: accounting.hotDogTargetNumberModifier,
      maxTechHeatScale,
      manifestsByUnit,
      optionalRules: options.optionalRules,
    });
    currentState = ammoResult.state;
    // An explosion's criticals add to the damage counted at the phase start.
    const componentDamage =
      ammoResult.unit.componentDamage ?? accounting.componentDamage;
    heatPhaseUnit = applyRunnerHeatPilotDamage({
      unit: ammoResult.unit,
      unitId,
      heat: accounting.newHeat,
      lifeSupportHits: componentDamage.lifeSupport ?? 0,
      turn: currentState.turn,
      events: emission?.events,
      gameId: emission?.gameId,
      d6Roller: emission?.d6Roller,
      hotDogTargetNumberModifier: accounting.hotDogTargetNumberModifier,
      maxTechHeatScale,
    });

    currentState = applyHeatCriticalDamage({
      state: {
        ...currentState,
        units: { ...currentState.units, [unitId]: heatPhaseUnit },
      },
      unitId,
      heat: accounting.newHeat,
      hotDogTargetNumberModifier: accounting.hotDogTargetNumberModifier,
      maxTechHeatScale,
      manifestsByUnit,
      optionalRules: options.optionalRules,
      emission,
    });
    currentState = commitHeatPhaseUnit({
      state: currentState,
      unitId,
      // A pilot comes to after the heat of the turn is settled.
      unit: wakePilotIfConsciousnessReturns({
        unit: entryAt(currentState.units, unitId),
        turn: currentState.turn,
        emission,
      }),
      heat: accounting.newHeat,
      shutdown: shutdownResult.shutdown,
    });
    currentState = applyHeatBlueShield(currentState, unitId, emission);
  }

  return currentState;
}

/** The weapons the unit declared in Pulse mode. */
function pulsedWeaponIds(
  turnEvents: readonly IGameEvent[],
  unitId: string,
): ReadonlySet<string> {
  return new Set(
    turnEvents
      .filter((event) => event.type === GameEventType.AttackDeclared)
      .map((event) => event.payload as IAttackDeclaredPayload)
      .filter(({ attackerId }) => attackerId === unitId)
      .flatMap(({ weaponModes }) => Object.entries(weaponModes ?? {}))
      .flatMap(([weaponId, mode]) => (mode === 'Pulse' ? [weaponId] : [])),
  );
}
