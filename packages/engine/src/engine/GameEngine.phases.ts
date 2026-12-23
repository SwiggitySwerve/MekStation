import type { IWeapon } from '@/simulation/ai/types';

import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { hasReachedEdge } from '@/simulation/ai/RetreatAI';
import { type IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import {
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';
import {
  type D6Roller,
  defaultD6Roller,
  roll2d6,
} from '@/utils/gameplay/diceTypes';
import { createUnitRetreatedEvent } from '@/utils/gameplay/gameEvents';
import {
  appendEvent,
  lockMovement,
  lockAttack,
  declarePhysicalAttack,
  resolveAllPhysicalAttacks,
} from '@/utils/gameplay/gameSession';
import { isActivationComplete } from '@/utils/gameplay/gameSessionActivation';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';

import { declareAuthoritativeAIAttack } from './aiAttackDeclaration';
import { executeAuthoritativeAIMovement } from './aiMovementResolution';
import { toAIUnitState } from './GameEngine.helpers';
import { canUnitAct, canUnitBeTargeted } from './GameEngine.phaseGuards';
import { emitRetreatTriggers } from './GameEngine.retreat';
import { buildEnginePhysicalContext } from './InteractiveSession.physicalAttackContext';
import { physicalContextByUnit } from './InteractiveSession.resolvers';

export function runMovementPhase(
  session: IGameSession,
  grid: IHexGrid,
  botPlayer: BotPlayer,
  weaponsByUnit: Map<string, readonly IWeapon[]>,
  movementByUnit: Map<string, IMovementCapability>,
  gunneryByUnit: Map<string, number>,
  d6Roller?: D6Roller,
): IGameSession {
  // Per `wire-bot-ai-helpers-and-capstone`: evaluate retreat BEFORE
  // any movement so the move scorer sees `isRetreating: true` when
  // picking destinations.
  let updatedSession = emitRetreatTriggers(
    session,
    botPlayer,
    weaponsByUnit,
    gunneryByUnit,
  );

  for (const unitId of Object.keys(updatedSession.currentState.units)) {
    const unit = updatedSession.currentState.units[unitId];
    if (unit.destroyed) {
      updatedSession = lockMovement(updatedSession, unitId);
      continue;
    }
    if (!canUnitAct(unit)) continue;

    const weapons = weaponsByUnit.get(unitId) ?? [];
    const gunnery = gunneryByUnit.get(unitId) ?? 4;
    const rawCap = movementByUnit.get(unitId) ?? {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
    };
    const cap = resolveRuntimeMovementCapability(unit, rawCap) ?? rawCap;

    updatedSession = executeAuthoritativeAIMovement({
      session: updatedSession,
      movementByUnit,
      grid: gridWithUnitOccupants(
        grid,
        updatedSession.currentState.units,
        unit,
        movementByUnit,
        updatedSession.currentState,
      ),
      unitId,
      unit,
      capability: cap,
      botPlayer,
      weapons,
      gunnery,
      handleGoProne: true,
      d6Roller,
    });

    // Emit UnitRetreated once the unit reaches its declared retreat edge.
    const postMoveUnit = updatedSession.currentState.units[unitId];
    if (
      postMoveUnit &&
      !postMoveUnit.destroyed &&
      !postMoveUnit.hasEjected &&
      postMoveUnit.isRetreating &&
      !postMoveUnit.hasRetreated &&
      postMoveUnit.retreatTargetEdge
    ) {
      if (
        hasReachedEdge(
          postMoveUnit.position,
          postMoveUnit.retreatTargetEdge,
          updatedSession.config.mapRadius,
        )
      ) {
        const sequence = updatedSession.events.length;
        const { turn, phase } = updatedSession.currentState;
        updatedSession = appendEvent(
          updatedSession,
          createUnitRetreatedEvent(
            updatedSession.id,
            sequence,
            turn,
            phase,
            unitId,
            postMoveUnit.retreatTargetEdge,
          ),
        );
      }
    }
  }

  return updatedSession;
}

export function runAttackPhase(
  session: IGameSession,
  botPlayer: BotPlayer,
  weaponsByUnit: Map<string, readonly IWeapon[]>,
  gunneryByUnit: Map<string, number>,
  // Wave 8 PR-K5: optional grid for indirect-fire LOS + spotter election.
  // When omitted, the bot's attack-phase loop behaves identically to its
  // pre-K5 contract — no indirect-fire dispatch.
  grid?: IHexGrid,
  optionalRules?: readonly string[],
): IGameSession {
  // Per `wire-bot-ai-helpers-and-capstone`: re-evaluate retreat — a
  // unit might have crossed the threshold from damage taken during
  // movement (e.g., charge / DFA) or stale crits.
  let updatedSession = emitRetreatTriggers(
    session,
    botPlayer,
    weaponsByUnit,
    gunneryByUnit,
  );

  const allAIUnits = Object.keys(updatedSession.currentState.units).map(
    (uid) => {
      const u = updatedSession.currentState.units[uid];
      const w = weaponsByUnit.get(uid) ?? [];
      const g = gunneryByUnit.get(uid) ?? 4;
      return toAIUnitState(u, w, g);
    },
  );

  for (const unitId of Object.keys(updatedSession.currentState.units)) {
    const unit = updatedSession.currentState.units[unitId];
    if (isActivationComplete(unit)) continue;
    if (unit.destroyed) {
      updatedSession = lockAttack(updatedSession, unitId);
      continue;
    }
    if (!canUnitAct(unit)) continue;

    const weapons = weaponsByUnit.get(unitId) ?? [];
    const gunnery = gunneryByUnit.get(unitId) ?? 4;
    const aiUnit = toAIUnitState(unit, weapons, gunnery);
    const enemies = allAIUnits.filter(
      (a) =>
        canUnitBeTargeted(updatedSession.currentState.units[a.unitId]) &&
        updatedSession.currentState.units[a.unitId].side !== unit.side,
    );

    const shooter = withAttackSight(aiUnit, enemies, grid, {
      currentState: updatedSession.currentState,
      events: updatedSession.events,
      rosterUnits: updatedSession.units,
      environmentalConditions: updatedSession.config.environmentalConditions,
      optionalRules: optionalRules ?? updatedSession.config.optionalRules,
    });
    const atkEvt =
      grid === undefined
        ? botPlayer.playAttackPhase(shooter, enemies)
        : botPlayer.playAttackPhase(shooter, enemies, undefined, grid);
    if (atkEvt) {
      updatedSession = declareAuthoritativeAIAttack({
        session: updatedSession,
        attackerId: unitId,
        attackEvent: atkEvt,
        weaponsByUnit,
        grid,
        optionalRules,
        compactRedundantEnrichment: true,
      });
    }
    updatedSession = lockAttack(updatedSession, unitId);
  }

  return updatedSession;
}

/** Run autonomous physical attack declarations and resolution. */
export function runPhysicalAttackPhase(input: {
  readonly session: IGameSession;
  readonly botPlayer: BotPlayer;
  readonly weaponsByUnit: Map<string, readonly IWeapon[]>;
  readonly gunneryByUnit: Map<string, number>;
  readonly pilotingByUnit: Map<string, number>;
  readonly tonnageByUnit?: ReadonlyMap<string, number>;
  readonly d6Roller?: D6Roller;
  readonly grid?: IHexGrid;
}): IGameSession {
  const {
    session,
    botPlayer,
    weaponsByUnit,
    gunneryByUnit,
    pilotingByUnit,
    d6Roller = defaultD6Roller,
    grid,
  } = input;
  let updatedSession = session;

  const allAIUnits = Object.keys(updatedSession.currentState.units).map(
    (uid) => {
      const u = updatedSession.currentState.units[uid];
      const w = weaponsByUnit.get(uid) ?? [];
      const g = gunneryByUnit.get(uid) ?? 4;
      return toAIUnitState(u, w, g);
    },
  );

  for (const unitId of Object.keys(updatedSession.currentState.units)) {
    const unit = updatedSession.currentState.units[unitId];
    if (isActivationComplete(unit)) continue;
    if (!canUnitAct(unit)) continue;

    const weapons = weaponsByUnit.get(unitId) ?? [];
    const gunnery = gunneryByUnit.get(unitId) ?? 4;
    const aiUnit = toAIUnitState(unit, weapons, gunnery);
    const enemies = allAIUnits.filter(
      (a) =>
        canUnitBeTargeted(updatedSession.currentState.units[a.unitId]) &&
        updatedSession.currentState.units[a.unitId].side !== unit.side,
    );

    const physEvt = botPlayer.playPhysicalAttackPhase(aiUnit, enemies);
    if (physEvt) {
      const targetUnit =
        updatedSession.currentState.units[physEvt.payload.targetId];
      updatedSession = declarePhysicalAttack(
        updatedSession,
        physEvt.payload.attackerId,
        physEvt.payload.targetId,
        physEvt.payload.attackType,
        buildEnginePhysicalContext({
          unit,
          grid,
          target: targetUnit,
          weapons,
          attackerTonnage: input.tonnageByUnit?.get(unitId),
          pilotingSkill: pilotingByUnit.get(unitId),
        }),
      );
    }
  }

  // Build the per-attacker context map for resolution.
  const contextMap = physicalContextByUnit(
    updatedSession,
    input.tonnageByUnit,
    pilotingByUnit,
    grid,
    weaponsByUnit,
  );
  // Per `add-quick-resolve-monte-carlo`: thread the seeded roller into
  // physical-attack resolution so Monte Carlo batches stay deterministic.
  updatedSession = resolveAllPhysicalAttacks(
    updatedSession,
    contextMap,
    () => roll2d6(d6Roller),
    grid,
  );

  return updatedSession;
}
