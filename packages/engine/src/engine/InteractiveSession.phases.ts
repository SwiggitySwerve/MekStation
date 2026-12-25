/**
 * Interactive Session — phase-transition collaborator.
 *
 * Extracted from `InteractiveSession` so the class stays a thin
 * state-machine coordinator. This module owns the per-`GamePhase`
 * branch logic that `advancePhase()` runs: rolling initiative, locking
 * stragglers, resolving attacks / heat / physical attacks, queuing and
 * draining piloting-skill rolls, and the End-phase game-over guard.
 *
 * Behaviour is preserved exactly — the End-phase `isGameOver` guard
 * (do not advance past End once the game is over) and every resolver
 * call order are identical to the pre-extraction class body.
 */

import type {
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay/HexGridInterfaces';
import type { D6Roller, DiceRoller } from '@/utils/gameplay/diceTypes';
import type { WeaponRostersByUnit } from '@/utils/gameplay/gameSessionAttackResolution';

import {
  GamePhase,
  type GameSide,
  LockState,
  type IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import { resolveSwarmsAfterMovement } from '@/utils/gameplay/battlearmor/swarmAfterMove';
import { collapseBuildings } from '@/utils/gameplay/buildingCollapse';
import { resolveDemolition } from '@/utils/gameplay/demolitionCharges';
import { checkFlawedCooling } from '@/utils/gameplay/flawedCooling';
import {
  advancePhase,
  checkAndQueueDamagePSRs,
  lockAttack,
  resolveAllPhysicalAttacks,
  resolveHeatPhase,
  resolvePendingPSRs,
  rollInitiative,
  type IPhysicalAttackContext,
} from '@/utils/gameplay/gameSession';
import { rollSessionControlRolls } from '@/utils/gameplay/gameSessionControlRolls';
import { canAdvancePhase } from '@/utils/gameplay/gameSessionCore';
import { createLocationIndexRollerFromD6 } from '@/utils/gameplay/gameSessionHeat.helpers';
import { rollSessionStuckRecovery } from '@/utils/gameplay/gameSessionStuckRecovery';
import { resolveIncomingArtillery } from '@/utils/gameplay/hexAttackResolution';
import { endTurnFires } from '@/utils/gameplay/hexFire';
import { breachesHulls, resolveSuffocation } from '@/utils/gameplay/hullBreach';
import { searchForMines } from '@/utils/gameplay/minefields/probeSearch';
import { runMoraleAndWithdrawalPass } from '@/utils/gameplay/morale';
import { applyMissionExits } from '@/utils/gameplay/morale/withdrawalProcessing';
import { runSessionObjectivePass } from '@/utils/gameplay/objectives/objectiveSession';
import { rollSessionPilotWakeUps } from '@/utils/gameplay/pilotWakeUp';
import { bringReinforcements } from '@/utils/gameplay/reinforcements';
import { checkSearchlights } from '@/utils/gameplay/searchlights';
import { applyChangedSessionTerrain } from '@/utils/gameplay/sessionTerrain';
import { hasReachedTurnLimit } from '@/utils/gameplay/turnLimitOutcome';
import {
  chooseFirstMover,
  pendingInitiativeWinner,
} from '@/utils/gameplay/turnSequence';
import { burnUnitsInFire } from '@/utils/gameplay/unitsInFire';
import { entryAt } from '@/utils/indexed';

import { lockMovementOrFlyOn } from './InteractiveSession.actions.flight';
import { missingDiceRoller } from './InteractiveSession.resolvers';
import { resolveWeaponPhaseAttacks } from './resolveWeaponPhaseAttacks';

/**
 * Collaborator context the coordinator threads into the phase-advance
 * driver. Mirrors the `InteractiveSession.ai` context shape: the class
 * exposes its private state through getter/setter + provider callbacks
 * so this module never reaches into the class internals directly.
 */
export interface IInteractiveSessionPhaseContext {
  /** Current session snapshot — read fresh at the start of the call. */
  readonly getSession: () => IGameSession;
  /** Writes a new session snapshot back onto the coordinator. */
  readonly setSession: (session: IGameSession) => void;
  /** Resolver-shaped `D6Roller`; `undefined` falls back to engine default. */
  readonly d6RollerForResolvers: () => D6Roller | undefined;
  /** 2d6 `DiceRoller`; `undefined` falls back to engine default. */
  readonly diceRollerForResolvers: () => DiceRoller | undefined;
  /** Per-unit physical-attack context (tonnage / piloting / hexes moved). */
  readonly physicalContextByUnit: () => Map<string, IPhysicalAttackContext>;
  /** Full stable weapon inventory for legacy name-only damage attribution. */
  readonly weaponRosters?: WeaponRostersByUnit;
  /** Encounter grid for cover damage and physical displacement validation. */
  readonly grid?: () => IHexGrid | undefined;
  /** Water-depth provider for the Heat-phase cooling bonus. */
  readonly waterDepthAt: (position: IHexCoordinate) => number;
  /** Terrain heat provider for fire and other environmental heat sources. */
  readonly environmentHeatEffectAt: (position: IHexCoordinate) => number;
  /** Win-condition predicate — gates the End-phase advance. */
  readonly isGameOver: () => boolean;
}

/**
 * Lock every unit still in `Free`/`Declared` so the phase rolls over
 * with a fully-locked board. Shared by the Movement and WeaponAttack
 * branches, which differ only in the lock function they apply.
 */
function lockStragglers(
  session: IGameSession,
  lock: (session: IGameSession, unitId: string) => IGameSession,
): IGameSession {
  let next = session;
  for (const unitId of Object.keys(next.currentState.units)) {
    const u = entryAt(next.currentState.units, unitId);
    if (
      u.lockState !== LockState.Locked &&
      u.lockState !== LockState.Revealed &&
      u.lockState !== LockState.Resolved
    ) {
      next = lock(next, unitId);
    }
  }
  return next;
}

/**
 * The rolls the ending phase calls for: on a searchlight a hit reached, then on
 * a flawed cooling system.
 */
function checkCoolingAtPhaseEnd(
  context: IInteractiveSessionPhaseContext,
  session: IGameSession,
): IGameSession {
  const dice = context.diceRollerForResolvers() ?? missingDiceRoller;
  return checkFlawedCooling(checkSearchlights(session, dice), dice);
}

/**
 * Run the phase-transition branch for the session's current `GamePhase`
 * and write the resulting session back onto the coordinator. This is the
 * verbatim body of `InteractiveSession.advancePhase()` minus the trailing
 * `tryFinalizeAndPublish()` call, which the coordinator still owns so the
 * outcome-publication idempotency guard stays in one place.
 */
export function advanceInteractiveSessionPhase(
  context: IInteractiveSessionPhaseContext,
  firstMover?: GameSide,
): void {
  let session = context.getSession();
  const { phase, sequencedTurns } = session.currentState;
  const winner = pendingInitiativeWinner(session);
  if (firstMover !== undefined && !winner)
    throw new Error('No pending initiative choice');
  if (phase === GamePhase.Initiative) {
    if (winner) {
      if (firstMover === undefined)
        throw new Error('Initiative winner must choose first side');
      session = chooseFirstMover(session, winner, firstMover);
    } else if (!sequencedTurns || !session.currentState.firstMover) {
      session = rollInitiative(
        session,
        undefined,
        context.d6RollerForResolvers(),
      );
      // The winner chooses next. With more than two sides nobody does: the
      // roll has set the order, and movement starts.
      if (sequencedTurns && !session.currentState.firstMover) {
        context.setSession(session);
        return;
      }
    }
    session = bringReinforcements(session, context.grid?.());
    session = advancePhase(session);
    session = rollSessionStuckRecovery(
      session,
      context.grid?.(),
      context.d6RollerForResolvers(),
    );
    context.setSession(session);
    return;
  }

  // In thin air the damage is committed first, so that its breaches belong to
  // this phase and the passes after it see them.
  const settle = (next: IGameSession): IGameSession => {
    if (!breachesHulls(next)) return next;
    context.setSession(next);
    return context.getSession();
  };

  // Check before spending any dice or applying any pending effects.
  if (sequencedTurns && !canAdvancePhase(session))
    throw new Error('Unit activations pending');

  if (phase === GamePhase.Movement) {
    // Lock any units that haven't been locked yet
    if (!sequencedTurns)
      session = lockStragglers(session, (board, unitId) =>
        lockMovementOrFlyOn(board, unitId, context.grid?.()),
      );
    // Swarmed units that jumped or dropped may be rid of their squads.
    session = resolveSwarmsAfterMovement(session, {
      d6Roller: context.d6RollerForResolvers() ?? missingDiceRoller,
      grid: context.grid?.(),
    });
    session = settle(session);
    session = searchForMines(
      session,
      context.d6RollerForResolvers() ?? missingDiceRoller,
    );
    session = burnUnitsInFire(
      session,
      context.d6RollerForResolvers() ?? missingDiceRoller,
      context.grid?.(),
    );
    // Artillery of earlier turns comes down before anyone fires.
    const shelled = resolveIncomingArtillery(
      session,
      () => context.diceRollerForResolvers() ?? missingDiceRoller,
      context.grid?.(),
    );
    if (shelled !== session) session = settle(checkAndQueueDamagePSRs(shelled));
    // Per `add-combat-morale-and-withdrawal`: a withdrawing unit that
    // moved onto its target edge exits here via `UnitRetreated`.
    session = checkCoolingAtPhaseEnd(context, session);
    session = runMoraleAndWithdrawalPass(session);
    session = applyMissionExits(session);
    session = advancePhase(session);
    context.setSession(session);
    return;
  }

  if (phase === GamePhase.WeaponAttack) {
    // Lock any units that haven't been locked yet
    if (!sequencedTurns) session = lockStragglers(session, lockAttack);
    session = resolveWeaponPhaseAttacks(session, {
      diceRoller: context.diceRollerForResolvers(),
      d6Roller: context.d6RollerForResolvers() ?? missingDiceRoller,
      weaponRosters: context.weaponRosters,
      physicalContexts: context.physicalContextByUnit,
      grid: context.grid?.(),
    });
    session = settle(session);
    // Per `wire-piloting-skill-rolls` § 2: after weapon damage has
    // accumulated via the reducer, scan every unit and enqueue a
    // `TwentyPlusPhaseDamage` PSR on any that crossed 20 damage.
    // Resolution deliberately waits for the End phase.
    session = checkAndQueueDamagePSRs(session);
    // Per `add-combat-morale-and-withdrawal`: weapon-phase destruction
    // / vital crits feed the morale pass, which may break a side and
    // trip the Forced Withdrawal check.
    session = checkCoolingAtPhaseEnd(context, session);
    session = runMoraleAndWithdrawalPass(session);
    session = advancePhase(session);
    context.setSession(session);
    return;
  }

  if (phase === GamePhase.PhysicalAttack) {
    // Per `wire-bot-ai-helpers-and-capstone`: resolve any
    // PhysicalAttackDeclared events for the current turn before
    // advancing — without this, declarations made by `runAITurn`
    // would silently expire when the phase rolls over.
    const grid = context.grid?.();
    const struck = resolveAllPhysicalAttacks(
      session,
      context.physicalContextByUnit(),
      context.diceRollerForResolvers(),
      grid,
    );
    session = settle(struck);
    // Per `wire-piloting-skill-rolls` § 5: physical-attack damage can
    // also breach the 20+ threshold. Queue any new damage PSRs before
    // the phase flips so they resolve in the End phase.
    session = checkAndQueueDamagePSRs(session);
    session = checkCoolingAtPhaseEnd(context, session);
    session = runMoraleAndWithdrawalPass(session);
    session = advancePhase(session);
    context.setSession(session);
    return;
  }

  if (phase === GamePhase.Heat) {
    // Per `wire-heat-generation-and-effects` task 5 (water cooling):
    // `resolveHeatPhase` accepts an optional `getWaterDepth`
    // provider. `IHex.terrain` is a plain `string` here (no
    // structured depth), so we parse the `water:N` convention (used
    // by future water-tagged hexes) and return 0 for any terrain
    // that doesn't match. Existing grids use `'clear'` → bonus 0.
    //
    // Per `add-sp-combat-determinism` design D7: derive the MaxTech
    // heat-scale critical-location roller from the same injected
    // stream as every other resolver here. When no roller was
    // injected (roller-less direct constructions), pass `undefined`
    // so the resolver keeps its legacy `Math.random` default —
    // recovered sessions inherit the fix automatically because they
    // drive phases through this same call.
    const heatD6Roller = context.d6RollerForResolvers();
    session = resolveHeatPhase(session, context.diceRollerForResolvers(), {
      getWaterDepth: (_unitId, position) => context.waterDepthAt(position),
      getEnvironmentHeatEffect: (_unitId, position) =>
        context.environmentHeatEffectAt(position),
      board: context.grid?.(),
      maxTechCriticalLocationRoller: heatD6Roller
        ? createLocationIndexRollerFromD6(heatD6Roller)
        : undefined,
    });
    session = settle(session);
    session = checkSearchlights(
      session,
      context.diceRollerForResolvers() ?? missingDiceRoller,
    );
    session = runMoraleAndWithdrawalPass(session);
    session = advancePhase(session);
    context.setSession(session);
    session = context.getSession();
    // The coordinator finalizes a capped round as soon as End is entered.
    // Drain the same end-of-round effects before that check can close it.
    if (
      !sequencedTurns ||
      !hasReachedTurnLimit(session.currentState, session.config.turnLimit)
    )
      return;
  }

  if (session.currentState.phase === GamePhase.End) {
    const grid = context.grid?.();
    const sinceEnd = session.events.length;
    const blown = resolveDemolition(session, grid);
    applyChangedSessionTerrain(grid, session, blown);
    session = blown;
    // Per `wire-piloting-skill-rolls` § 7: drain the PSR queue for
    // every unit. Failures invoke `applyFall` (→ `UnitFell` +
    // `PilotHit`) and clear the remaining queue on that unit.
    // A session with no injected roller cannot resolve a roll: it throws
    // rather than reading Math.random.
    session = resolvePendingPSRs(
      session,
      context.diceRollerForResolvers() ?? missingDiceRoller,
      context.grid?.(),
    );
    session = settle(session);
    session = rollSessionControlRolls(
      session,
      context.d6RollerForResolvers() ?? missingDiceRoller,
      context.grid?.(),
    );
    session = rollSessionPilotWakeUps(
      session,
      context.d6RollerForResolvers() ?? missingDiceRoller,
    );
    session = resolveSuffocation(
      session,
      context.d6RollerForResolvers() ?? missingDiceRoller,
    );
    // Per `add-combat-morale-and-withdrawal`: the End-phase morale +
    // forced-withdrawal pass runs before the game-over guard so a
    // forced withdrawal that empties the board is reflected in the
    // victory check this same advance.
    session = checkCoolingAtPhaseEnd(context, session);
    session = runMoraleAndWithdrawalPass(session);
    session = runSessionObjectivePass(session);
    // The End-phase advance is gated on `isGameOver`, which inspects
    // the coordinator's live session. The PSR drain above can itself
    // trip the win condition, so the post-drain session MUST be
    // committed before the guard runs — matching the pre-extraction
    // behaviour where `this.session` was reassigned in place.
    const board = context.grid?.();
    const d6 = context.d6RollerForResolvers() ?? missingDiceRoller;
    // A building that was blown up or burned down falls on whoever is in it.
    const burned = collapseBuildings(
      endTurnFires(session, d6, board),
      sinceEnd,
      d6,
      board,
    );
    applyChangedSessionTerrain(board, session, burned);
    session = burned;
    context.setSession(session);
    session = context.getSession();
    if (!context.isGameOver()) {
      session = advancePhase(session);
    }
    context.setSession(session);
    return;
  }

  context.setSession(session);
}
