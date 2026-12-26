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

import type { IMovementCapability } from '@/types/gameplay';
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
import { resolveAirExposure } from '@/utils/gameplay/airExposure';
import { resolveSwarmsAfterMovement } from '@/utils/gameplay/battlearmor/swarmAfterMove';
import { collapseBuildings } from '@/utils/gameplay/buildingCollapse';
import { resolveDemolition } from '@/utils/gameplay/demolitionCharges';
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
import {
  canAdvancePhase,
  enterNextPhase,
} from '@/utils/gameplay/gameSessionCore';
import { createLocationIndexRollerFromD6 } from '@/utils/gameplay/gameSessionHeat.helpers';
import { rollSessionStuckRecovery } from '@/utils/gameplay/gameSessionStuckRecovery';
import { resolveIncomingArtillery } from '@/utils/gameplay/hexAttackResolution';
import { endTurnFires } from '@/utils/gameplay/hexFire';
import { breachesHulls, resolveSuffocation } from '@/utils/gameplay/hullBreach';
import { searchForMines } from '@/utils/gameplay/minefields/probeSearch';
import { runMoraleAndWithdrawalPass } from '@/utils/gameplay/morale';
import { applyMissionExits } from '@/utils/gameplay/morale/withdrawalProcessing';
import { runSessionObjectivePass } from '@/utils/gameplay/objectives/objectiveSession';
import { settlePhaseEnd } from '@/utils/gameplay/phaseEnd';
import { rollSessionPilotWakeUps } from '@/utils/gameplay/pilotWakeUp';
import { bringReinforcements } from '@/utils/gameplay/reinforcements';
import { checkSearchlights } from '@/utils/gameplay/searchlightOrders';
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
  /** What each unit can move, before damage. */
  readonly movementByUnit: ReadonlyMap<string, IMovementCapability>;
  /** Full stable weapon inventory for legacy name-only damage attribution. */
  readonly weaponRosters?: WeaponRostersByUnit;
  /** Encounter grid for cover damage and physical displacement validation. */
  readonly grid?: () => IHexGrid | undefined;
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
  // this phase and the passes after it see them. So it is with passengers, who
  // may have to leave a wreck.
  const settle = (next: IGameSession): IGameSession => {
    if (!breachesHulls(next) && !next.currentState.passengers) return next;
    context.setSession(next);
    return context.getSession();
  };

  // Check before spending any dice or applying any pending effects, and only
  // here: those effects can set a unit free that has no turn in this phase.
  if (sequencedTurns && !canAdvancePhase(session))
    throw new Error('Unit activations pending');

  if (phase === GamePhase.Movement) {
    // Lock any units that haven't been locked yet
    if (!sequencedTurns)
      session = lockStragglers(session, (board, unitId) =>
        lockMovementOrFlyOn(
          board,
          unitId,
          context.grid?.(),
          context.d6RollerForResolvers() ?? missingDiceRoller,
        ),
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
    session = settle(checkAndQueueDamagePSRs(shelled));
    // A withdrawing unit that
    // moved onto its target edge exits here via `UnitRetreated`.
    session = settle(
      settlePhaseEnd(
        session,
        context.diceRollerForResolvers() ?? missingDiceRoller,
        context.movementByUnit,
        context.grid?.(),
      ),
    );
    session = runMoraleAndWithdrawalPass(session);
    session = applyMissionExits(session);
    session = enterNextPhase(session);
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
    // After weapon damage has
    // accumulated via the reducer, scan every unit and enqueue a
    // `TwentyPlusPhaseDamage` PSR on any that crossed 20 damage.
    session = checkAndQueueDamagePSRs(session);
    // Weapon-phase destruction
    // / vital crits feed the morale pass, which may break a side and
    // trip the Forced Withdrawal check.
    session = settle(
      settlePhaseEnd(
        session,
        context.diceRollerForResolvers() ?? missingDiceRoller,
        context.movementByUnit,
        context.grid?.(),
      ),
    );
    session = runMoraleAndWithdrawalPass(session);
    session = enterNextPhase(session);
    context.setSession(session);
    return;
  }

  if (phase === GamePhase.PhysicalAttack) {
    // Resolve any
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
    // Physical-attack damage can
    // also breach the 20+ threshold.
    session = checkAndQueueDamagePSRs(session);
    session = settle(
      settlePhaseEnd(
        session,
        context.diceRollerForResolvers() ?? missingDiceRoller,
        context.movementByUnit,
        context.grid?.(),
      ),
    );
    session = runMoraleAndWithdrawalPass(session);
    session = enterNextPhase(session);
    context.setSession(session);
    return;
  }

  if (phase === GamePhase.Heat) {
    // Derive the MaxTech
    // heat-scale critical-location roller from the same injected
    // stream as every other resolver here. When no roller was
    // injected (roller-less direct constructions), pass `undefined`
    // so the resolver keeps its legacy `Math.random` default —
    // recovered sessions inherit the fix automatically because they
    // drive phases through this same call.
    const heatD6Roller = context.d6RollerForResolvers();
    session = resolveHeatPhase(session, context.diceRollerForResolvers(), {
      getEnvironmentHeatEffect: (_unitId, position) =>
        context.environmentHeatEffectAt(position),
      board: context.grid?.(),
      maxTechCriticalLocationRoller: heatD6Roller
        ? createLocationIndexRollerFromD6(heatD6Roller)
        : undefined,
    });
    // A reactor that shut down asks for its check here (MegaMek 48fcb2f64
    // HeatResolver.java:701, 747).
    session = settle(
      resolvePendingPSRs(
        settle(session),
        context.diceRollerForResolvers() ?? missingDiceRoller,
        context.grid?.(),
      ),
    );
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
    const blown = resolveDemolition(session, {
      d6Roller: context.d6RollerForResolvers() ?? missingDiceRoller,
      grid,
    });
    applyChangedSessionTerrain(grid, session, blown);
    session = blown;
    // Roll what the End phase itself asked for, and what a battle recorded
    // before every phase rolled its own checks still owes. Failures invoke
    // `applyFall` (→ `UnitFell` + `PilotHit`) and clear the rest of that
    // unit's queue.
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
    session = resolveAirExposure(
      session,
      context.d6RollerForResolvers() ?? missingDiceRoller,
    );
    // The End-phase morale +
    // forced-withdrawal pass runs before the game-over guard so a
    // forced withdrawal that empties the board is reflected in the
    // victory check this same advance.
    session = settle(
      settlePhaseEnd(
        session,
        context.diceRollerForResolvers() ?? missingDiceRoller,
        context.movementByUnit,
        context.grid?.(),
      ),
    );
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
