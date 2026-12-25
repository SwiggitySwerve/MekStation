/**
 * Combat morale + withdrawal session processing.
 *
 * Engine-facing helpers that thread the three new event types onto a
 * live `IGameSession`:
 *
 *   - `applyMoralePass` — emits the `MoraleShifted` events the combat
 *     log implies but has not yet recorded.
 *   - `applyForcedWithdrawalCheck` — the end-of-phase Forced Withdrawal
 *     check; emits `WithdrawalDeclared` + `ForcedWithdrawalTriggered`
 *     for every eligible unit when the scenario rule is on.
 *   - `applyWithdrawalEdgeExits` — emits `UnitRetreated` for any
 *     withdrawing OR retreating unit that has reached its target edge.
 *     This generalizes the previously bot-only edge check (design D6).
 *   - `declarePlayerWithdrawal` — the player-facing withdrawal action.
 *
 * Each function is pure with respect to the session: it returns the
 * next `IGameSession`. They reuse the existing `appendEvent` +
 * `hasReachedEdge` machinery — no parallel retreat code path
 * (design D6).
 */

import type { GameSide, IGameSession, IUnitGameState } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { resolveEdge } from '@/simulation/ai/RetreatAI';
import { isInFlight } from '@/utils/gameplay/aerospace/flightState';
import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import {
  createForcedWithdrawalTriggeredEvent,
  createUnitRetreatedEvent,
  createWithdrawalDeclaredEvent,
} from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { hasReachedEdge } from '@/utils/gameplay/mapEdge';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

import { missionExitEdge } from '../objectives/battleMission';
import {
  collectForcedWithdrawals,
  forcedWithdrawalApplies,
} from './forcedWithdrawal';
import { buildMissingMoraleEvents } from './moraleEvaluation';

/**
 * Run the in-battle morale pass. Appends every `MoraleShifted` event
 * the combat-event log implies but has not yet recorded. Idempotent —
 * a second call appends nothing because the missing-suffix is empty.
 *
 * Stamps the new events with the session's current turn + phase.
 */
export function applyMoralePass<Log extends ICombatLog>(session: Log): Log {
  const { turn, phase } = session.currentState;
  let updated = session;
  // A `MoraleShifted` event triggers no shift itself, so appending one never
  // changes the rest of the suffix: derive it once and append it in order.
  for (const event of buildMissingMoraleEvents(
    session.id,
    session.events,
    turn,
    phase,
  )) {
    updated = appendEvent(updated, event);
  }
  return updated;
}

/**
 * Run the end-of-phase Forced Withdrawal check. When the battle
 * uses the rule (`forcedWithdrawalApplies`), every unit whose side morale
 * is broken — or that is crippled — and is not already withdrawing is
 * flagged: a `ForcedWithdrawalTriggered` event records the reason and
 * a paired `WithdrawalDeclared` (`declaredBy: 'forced'`) latches
 * `isWithdrawing` + the unit's target edge.
 *
 * A withdrawing unit of a player is not made to move: MegaMek leaves that to
 * the player and only steers a computer's units (48fcb2f64
 * ForcedWithdrawalOrderCommand.java:84-87, ForcedWithdrawalOrder.java:57-62).
 *
 * When the rule is off the function is a no-op — nothing is
 * withdrawn, units fight to destruction (spec scenario "Rule disabled
 * leaves units fighting").
 *
 * `resolveEdgeFor` picks the target edge for a unit — the engine
 * supplies a bot-style edge resolver. When it returns `null` the unit
 * is skipped (no edge to head toward).
 */
export function applyForcedWithdrawalCheck<Log extends ICombatLog>(
  session: Log,
  resolveEdgeFor: (
    unitId: string,
  ) => 'north' | 'south' | 'east' | 'west' | null,
): Log {
  if (!forcedWithdrawalApplies(session.config)) {
    return session;
  }

  let updated = session;
  // `collectForcedWithdrawals` already excludes units that are already
  // withdrawing / retreating, so a unit is never withdrawn twice.
  const eligible = collectForcedWithdrawals(updated.currentState);
  for (const { unitId, reason } of eligible) {
    const edge = resolveEdgeFor(unitId);
    if (edge === null) continue;
    const { turn, phase } = updated.currentState;

    updated = appendEvent(
      updated,
      createForcedWithdrawalTriggeredEvent(
        updated.id,
        updated.events.length,
        turn,
        phase,
        unitId,
        reason,
      ),
    );
    updated = appendEvent(
      updated,
      createWithdrawalDeclaredEvent(
        updated.id,
        updated.events.length,
        turn,
        phase,
        unitId,
        edge,
        'forced',
      ),
    );
  }
  return updated;
}

/**
 * Whether the unit is in a state to walk off the board (Entity.java:11536-11543).
 * MegaMek also asks for walking MP, which the state of a unit does not hold.
 */
function canLeaveByEdge(unit: IUnitGameState): boolean {
  return (
    getUnitOperability(unit).canAct &&
    !unit.prone &&
    !unit.isStuck &&
    swarmHostId(unit) === undefined
  );
}

/**
 * Emit `UnitRetreated` for any unit that is withdrawing or retreating
 * and has reached its locked target edge. Generalizes the bot-only
 * edge check: a unit flagged by `isWithdrawing` (player declaration or
 * forced withdrawal) and a unit flagged by `isRetreating` (bot damage
 * trigger) both converge here.
 *
 * Idempotent — a unit that has already emitted `UnitRetreated`
 * (`hasRetreated`) is skipped, and `applyUnitRetreated` short-circuits
 * on re-entry. A destroyed unit never retreats: if `UnitDestroyed`
 * fired first, `destroyed` is true and this function skips it (the
 * first-event-wins discriminator, design D7).
 */
export function applyWithdrawalEdgeExits<Log extends ICombatLog>(
  session: Log,
  unitIds: readonly string[] = Object.keys(session.currentState.units),
): Log {
  let updated = session;
  for (const unitId of unitIds) {
    const unit = updated.currentState.units[unitId];
    if (!unit) continue;
    if (!canLeaveByEdge(unit)) continue;
    // An aircraft leaves by its flight (gameSessionControlRolls.ts).
    if (isInFlight(unit)) continue;
    if (!unit.isWithdrawing && !unit.isRetreating) continue;
    if (!unit.retreatTargetEdge) continue;
    if (
      !hasReachedEdge(
        unit.position,
        unit.retreatTargetEdge,
        updated.config.mapRadius,
      )
    ) {
      continue;
    }
    const { turn, phase } = updated.currentState;
    updated = appendEvent(
      updated,
      createUnitRetreatedEvent(
        updated.id,
        updated.events.length,
        turn,
        phase,
        unitId,
        unit.retreatTargetEdge,
      ),
    );
  }
  return updated;
}

/** Takes every unit a conceding side has left off the field, by its nearest edge. */
export function withdrawSide<Log extends ICombatLog>(
  session: Log,
  side: GameSide,
): Log {
  let updated = session;
  const { turn, phase, units } = session.currentState;
  for (const [unitId, unit] of Object.entries(units)) {
    if (unit.side !== side || !getUnitOperability(unit).onField) continue;
    updated = appendEvent(
      updated,
      createUnitRetreatedEvent(
        updated.id,
        updated.events.length,
        turn,
        phase,
        unitId,
        nearestEdge(updated, unit) ?? 'south',
      ),
    );
  }
  return updated;
}

function nearestEdge(session: ICombatLog, unit: IUnitGameState) {
  return resolveEdge(
    { retreatEdge: 'nearest' },
    unit.position,
    session.config.mapRadius,
  );
}

/**
 * A unit that a mission sends over an edge leaves when its move ends there.
 * One that is withdrawing goes by its own edge instead.
 */
export function applyMissionExits<Log extends ICombatLog>(session: Log): Log {
  let updated = session;
  for (const unitId of session.currentState.mission?.exit?.unitIds ?? []) {
    const unit = updated.currentState.units[unitId];
    const edge = missionExitEdge(updated.currentState, unitId);
    if (
      !unit ||
      !edge ||
      !canLeaveByEdge(unit) ||
      unit.isWithdrawing ||
      unit.isRetreating ||
      !hasReachedEdge(unit.position, edge, updated.config.mapRadius)
    )
      continue;
    const { turn, phase } = updated.currentState;
    updated = appendEvent(
      updated,
      createWithdrawalDeclaredEvent(
        updated.id,
        updated.events.length,
        turn,
        phase,
        unitId,
        edge,
        'player',
      ),
    );
  }
  return applyWithdrawalEdgeExits(updated);
}

/**
 * Per `add-combat-morale-and-withdrawal`: run the in-battle morale pass
 * and the withdrawal-processing chain at the end of a phase. Order
 * matters:
 *
 *   1. `applyMoralePass` folds new combat events into `MoraleShifted`
 *      events so `battleMorale` is current before the next step reads
 *      it.
 *   2. `applyForcedWithdrawalCheck` withdraws eligible units when the
 *      scenario rule is on (no-op otherwise).
 *   3. `applyWithdrawalEdgeExits` emits `UnitRetreated` for any unit
 *      (player-withdrawing or bot-retreating) that has reached its
 *      target edge.
 *
 * The forced-withdrawal edge resolver heads each unit toward its
 * nearest map edge via the existing `RetreatAI.resolveEdge` 'nearest'
 * logic — the same edge resolution the bot uses (design D6).
 */
export function runMoraleAndWithdrawalPass<Log extends ICombatLog>(
  session: Log,
): Log {
  let next = applyMoralePass(session);
  next = applyForcedWithdrawalCheck(next, (unitId) => {
    const unit = next.currentState.units[unitId];
    if (!unit) return null;
    return (
      missionExitEdge(next.currentState, unitId) ?? nearestEdge(next, unit)
    );
  });
  next = applyWithdrawalEdgeExits(next);
  return next;
}

/**
 * The player-facing withdrawal action. A human player declares
 * withdrawal for a unit they own, choosing the target map `edge`. Emits
 * a `WithdrawalDeclared` event (`declaredBy: 'player'`) — the reducer
 * latches `isWithdrawing` + `retreatTargetEdge`, after which the unit
 * is routed through the same edge-ward exit machinery the bot uses.
 *
 * Returns the unchanged session when:
 *   - the unit id is unknown,
 *   - the unit is destroyed or has already retreated,
 *   - the unit is already withdrawing (the declaration is sticky — the
 *     player cannot re-declare or cancel),
 *   - the unit is already retreating (its edge is already locked).
 */
export function declarePlayerWithdrawal(
  session: IGameSession,
  unitId: string,
  edge: 'north' | 'south' | 'east' | 'west',
): IGameSession {
  const unit = session.currentState.units[unitId];
  if (!unit) return session;
  if (!getUnitOperability(unit).onField) return session;
  if (unit.isWithdrawing || unit.isRetreating) return session;

  const { turn, phase } = session.currentState;
  return appendEvent(
    session,
    createWithdrawalDeclaredEvent(
      session.id,
      session.events.length,
      turn,
      phase,
      unitId,
      edge,
      'player',
    ),
  );
}
