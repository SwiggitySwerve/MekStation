import type { IGameState, IHexGrid } from '@/types/gameplay';

import { appendSwarmOrderEvents } from '@/utils/gameplay/battlearmor/swarmSession';
import { settleFallsOnUnits } from '@/utils/gameplay/fallOnUnit';
import { rollChainWhipGrapple } from '@/utils/gameplay/physicalAttacks/chainWhip';
import { isAntiMekOrder } from '@/utils/gameplay/physicalTiming';
import { appendDischarge } from '@/utils/gameplay/taserHits';
import { entryAt } from '@/utils/indexed';

import type {
  PhysicalAttackResolutionOptions,
  PhysicalDisplacement,
} from './physicalAttackResolutionTypes';

import { applyPhysicalDamageEffects } from './physicalAttackDamageEffects';
import { applyPhysicalDisplacementsToGrid } from './physicalAttackDisplacement';
import {
  applyBreakGrappleEffects,
  applyPhysicalAttackDisplacementEffects,
  physicalAttackDisplacementOutcome,
} from './physicalAttackDisplacementEffects';
import {
  applyImpossibleDisplacementDestruction,
  emitChainWhipRoll,
  emitPhysicalAttackResolvedEvent,
} from './physicalAttackEvents';
import {
  applyPhysicalFalls,
  physicalDfaMissFallApplies,
} from './physicalAttackFalls';
import { queuePhysicalAttackPSRs } from './physicalAttackPsrEffects';
import { applyRunnerCombatLog } from './runnerUnitFall';

export function applyPhysicalAttackResolution(
  options: PhysicalAttackResolutionOptions,
): { readonly state: IGameState; readonly grid?: IHexGrid } {
  const displacementOutcome = physicalAttackDisplacementOutcome(options);
  const { displacements, fallsOnUnits } = settleFallsOnUnits(
    displacementOutcome.displacements,
    {
      grid: options.grid,
      units: options.state.units,
      attackerId: options.unitId,
      d6Roller: options.d6Roller,
    },
  );
  const impossibleDisplacementDestroyedUnitId =
    displacementOutcome.impossibleDisplacementDestroyedUnitId;
  const chargeHitDisplacementBlocked = physicalChargeHitDisplacementBlocked({
    ...options,
    displacements,
  });
  const dfaMissFallApplies = physicalDfaMissFallApplies({
    ...options,
    displacements,
    impossibleDisplacementDestroyedUnitId,
  });
  const brushOffSelectedINarcPod = physicalBrushOffSelectedINarcPod(options);

  const beforeBlow = options.events.length;
  let currentState = applyPhysicalDamageEffects({
    ...options,
    brushOffSelectedINarcPod,
  });
  currentState = queuePhysicalAttackPSRs({
    ...options,
    state: currentState,
    chargeHitDisplacementBlocked,
    dfaMissFallApplies,
    displacements,
    impossibleDisplacementDestroyedUnitId,
  });
  currentState = applyPhysicalAttackDisplacementEffects({
    ...options,
    state: currentState,
    displacements,
  });
  currentState = applyBreakGrappleEffects({
    ...options,
    state: currentState,
    displacements,
  });
  const nextGrid = applyPhysicalDisplacementsToGrid(
    options.grid,
    displacements,
  );
  currentState = applyPhysicalFalls({
    ...options,
    state: currentState,
    displacements,
    fallsOnUnits,
    dfaMissFallApplies,
  });
  currentState = applyImpossibleDisplacementDestruction({
    state: currentState,
    events: options.events,
    gameId: options.gameId,
    turn: currentState.turn,
    destroyedUnitId: impossibleDisplacementDestroyedUnitId,
    attackerId: options.unitId,
    targetId: options.target.id,
  });

  emitPhysicalAttackResolvedEvent({
    events: options.events,
    gameId: options.gameId,
    turn: currentState.turn,
    attackerId: options.unitId,
    targetId: options.target.id,
    attackType: options.attackType,
    result: options.result,
    displacements,
    fallsOnUnits,
    selectedINarcPod: brushOffSelectedINarcPod,
  });
  const grapple = rollChainWhipGrapple(
    options.attackInput,
    options.result,
    entryAt(currentState.units, options.unitId),
    entryAt(currentState.units, options.target.id),
    options.events.slice(beforeBlow),
    options.d6Roller,
  );
  if (grapple)
    currentState = emitChainWhipRoll(
      options.events,
      options.gameId,
      currentState,
      grapple,
    );

  // The roll that attached a squad or let it go.
  if (options.result.hit && isAntiMekOrder(options.attackType)) {
    currentState = applyRunnerCombatLog(
      currentState,
      { ...options, grid: nextGrid },
      options.unitId,
      (log) =>
        appendSwarmOrderEvents(
          log,
          {
            attackerId: options.unitId,
            targetId: options.target.id,
            attackType: options.attackType,
          },
          options.result,
        ).events.slice(log.events.length),
    );
  }

  if (options.result.hit && options.attackType === 'frenzy') {
    currentState = applyRunnerCombatLog(
      currentState,
      { ...options, grid: nextGrid },
      options.unitId,
      (log) =>
        appendDischarge(
          log,
          {
            attackerId: options.unitId,
            targetId: options.target.id,
            damage: options.result.targetDamage,
          },
          nextGrid,
          options.d6Roller,
        ).events.slice(log.events.length),
    );
  }

  return { state: currentState, grid: nextGrid };
}

function physicalChargeHitDisplacementBlocked(options: {
  readonly grid?: IHexGrid;
  readonly attackType: PhysicalAttackResolutionOptions['attackType'];
  readonly result: PhysicalAttackResolutionOptions['result'];
  readonly displacements: readonly PhysicalDisplacement[];
}): boolean {
  return (
    options.result.hit &&
    options.attackType === 'charge' &&
    Boolean(options.grid) &&
    options.displacements.length === 0
  );
}

function physicalBrushOffSelectedINarcPod(
  options: PhysicalAttackResolutionOptions,
): PhysicalAttackResolutionOptions['selectedINarcPod'] {
  if (options.attackType !== 'brush-off') return undefined;
  return options.selectedINarcPod ?? options.target.iNarcPods?.[0];
}
