import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import type { D6Roller } from '@/utils/gameplay/hitLocation';

import {
  GameEventType,
  type IComponentDamageState,
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
  type IPendingPSR,
  type IUnitGameState,
} from '@/types/gameplay';
import { lostLegPSR } from '@/utils/gameplay/lostLegFall';
import { failedBogDownGrantsJumpUnstick } from '@/utils/gameplay/movement/stuckState';
import { canFall } from '@/utils/gameplay/movement/terrainPsrTriggers';
import {
  type IPSRBatchResult,
  resolveAllPSRs,
} from '@/utils/gameplay/pilotingSkillRolls';
import { buildPsrUnitModifierInputs } from '@/utils/gameplay/pilotingSkillRolls/unitModifierInputs';
import { entryAt } from '@/utils/indexed';

import type { SeededRandom } from '../../core/SeededRandom';

import {
  DEFAULT_COMPONENT_DAMAGE,
  DEFAULT_PILOTING,
} from '../SimulationRunnerConstants';
import { emitPsrResolvedEvents } from './postCombatPsrEvents';
import { applyRunnerUnitFall, type IRunnerFallContext } from './runnerUnitFall';
import {
  appendPsrTriggeredEvent,
  createD6Roller,
  createGameEvent,
} from './utils';

type CriticalSlotManifestsByUnit = Map<string, CriticalSlotManifest>;

interface IPsrPhaseRuntime extends IRunnerFallContext {
  readonly d6Roller: D6Roller;
}

function componentDamageFor(unit: IUnitGameState): IComponentDamageState {
  return unit.componentDamage ?? DEFAULT_COMPONENT_DAMAGE;
}

/** A player's battle rolls through the same `resolveAllPSRs`. */
export function resolveRunnerPSRs(options: {
  readonly unit: IUnitGameState;
  readonly pendingPSRs: readonly IPendingPSR[];
  readonly componentDamage: IComponentDamageState;
  readonly pilotingSkill: number;
  readonly d6Roller: D6Roller;
  /** The runner keeps the critical slots beside the unit. */
  readonly manifest?: CriticalSlotManifest;
  readonly optionalRules?: readonly string[];
  readonly grid: IHexGrid | undefined;
}): IPSRBatchResult {
  const { unit } = options;
  return resolveAllPSRs({
    pilotingSkill: options.pilotingSkill,
    pendingPSRs: options.pendingPSRs,
    componentDamage: options.componentDamage,
    pilotWounds: unit.pilotWounds,
    diceRoller: options.d6Roller,
    ...buildPsrUnitModifierInputs(
      {
        ...unit,
        criticalSlotManifest: options.manifest ?? unit.criticalSlotManifest,
      },
      { grid: options.grid },
    ),
    optionalRules: options.optionalRules,
  });
}

function applyPsrStuckResult(options: {
  readonly state: IGameState;
  readonly runtime: IPsrPhaseRuntime;
  readonly unitId: string;
  readonly batchResult: IPSRBatchResult;
}): IGameState {
  const { batchResult, runtime, state, unitId } = options;
  const failedPsr = batchResult.failedResult;
  const eligibility =
    failedPsr && failedBogDownGrantsJumpUnstick(failedPsr.psr)
      ? { canUnstickByJumping: true }
      : {};
  const nextState = {
    ...state,
    units: {
      ...state.units,
      [unitId]: {
        ...entryAt(state.units, unitId),
        isStuck: true,
        ...eligibility,
        pendingPSRs: [],
      },
    },
  };

  runtime.events.push(
    createGameEvent(
      runtime.gameId,
      runtime.events.length,
      GameEventType.UnitStuck,
      nextState.turn,
      nextState.phase,
      {
        unitId,
        ...(failedPsr ? { reason: failedPsr.psr.reason } : {}),
        ...(failedPsr?.psr.reasonCode !== undefined
          ? { reasonCode: failedPsr.psr.reasonCode }
          : {}),
        ...eligibility,
      },
      unitId,
    ),
  );

  return nextState;
}

function applyPsrFallResult(options: {
  readonly state: IGameState;
  readonly runtime: IPsrPhaseRuntime;
  readonly unitId: string;
  readonly batchResult: IPSRBatchResult;
}): IGameState {
  const { batchResult, runtime, state, unitId } = options;
  const failedPsr = batchResult.failedResult;
  const currentUnit = entryAt(state.units, unitId);

  return applyRunnerUnitFall(state, runtime, {
    unitId,
    pilotingTarget: (failedPsr?.modifiers ?? []).reduce(
      (target, modifier) => target + modifier.value,
      currentUnit.piloting ?? DEFAULT_PILOTING,
    ),
    d6Roller: runtime.d6Roller,
    drop: failedPsr?.psr.fallDrop,
    reason: failedPsr?.psr.reason,
    reasonCode: failedPsr?.psr.reasonCode,
  });
}

function applyPsrPassResult(state: IGameState, unitId: string): IGameState {
  return {
    ...state,
    units: {
      ...state.units,
      [unitId]: {
        ...entryAt(state.units, unitId),
        pendingPSRs: [],
      },
    },
  };
}

function applyPsrBatchResult(options: {
  readonly state: IGameState;
  readonly runtime: IPsrPhaseRuntime;
  readonly unitId: string;
  readonly batchResult: IPSRBatchResult;
}): IGameState {
  const { batchResult, runtime, state, unitId } = options;
  if (batchResult.unitStuck) {
    return applyPsrStuckResult({ state, runtime, unitId, batchResult });
  }
  if (batchResult.unitFell) {
    return applyPsrFallResult({ state, runtime, unitId, batchResult });
  }
  return applyPsrPassResult(state, unitId);
}

export function runPSRPhase(options: {
  state: IGameState;
  events: IGameEvent[];
  gameId: string;
  random: SeededRandom;
  manifestsByUnit?: CriticalSlotManifestsByUnit;
  grid?: IHexGrid;
  environmentalConditions?: IEnvironmentalConditions;
  optionalRules?: readonly string[];
}): IGameState {
  const { random, state, ...context } = options;
  let currentState = state;
  const runtime: IPsrPhaseRuntime = {
    ...context,
    d6Roller: createD6Roller(random),
  };

  for (const unitId of Object.keys(currentState.units)) {
    const unit = entryAt(currentState.units, unitId);
    // Only a standing Mek rolls: a prone one has already fallen
    // (MegaMek 48fcb2f64 TWGameManager.java:18360).
    if (unit.destroyed || unit.hasEjected || !canFall(unit)) {
      continue;
    }

    const lostLeg = lostLegPSR(runtime.events, currentState.turn, unit);
    if (lostLeg) {
      appendPsrTriggeredEvent({
        events: runtime.events,
        gameId: runtime.gameId,
        turn: currentState.turn,
        phase: currentState.phase,
        unitId,
        actorId: unitId,
        reason: lostLeg.reason,
        reasonCode: lostLeg.reasonCode,
        additionalModifier: lostLeg.additionalModifier,
        triggerSource: lostLeg.triggerSource,
        basePilotingSkill: unit.piloting,
      });
    }
    const pendingPSRs = [
      ...(unit.pendingPSRs ?? []),
      ...(lostLeg ? [lostLeg] : []),
    ];
    if (pendingPSRs.length === 0) {
      continue;
    }

    const batchResult = resolveRunnerPSRs({
      unit,
      pendingPSRs,
      componentDamage: componentDamageFor(unit),
      pilotingSkill: unit.piloting ?? DEFAULT_PILOTING,
      d6Roller: runtime.d6Roller,
      manifest: runtime.manifestsByUnit?.get(unitId),
      optionalRules: runtime.optionalRules,
      grid: runtime.grid,
    });

    emitPsrResolvedEvents({
      runtime,
      state: currentState,
      unitId,
      batchResult,
    });
    currentState = applyPsrBatchResult({
      state: currentState,
      runtime,
      unitId,
      batchResult,
    });
  }

  return currentState;
}
