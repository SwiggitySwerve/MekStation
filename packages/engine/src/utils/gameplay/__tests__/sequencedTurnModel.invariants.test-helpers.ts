/**
 * Invariants for the bounded version 4 turn model. Each check reads facts
 * back from the event log (phase entries, slot events, declarations, sides)
 * and compares them with the production scheduler, or compares the live
 * session with a rebuild from serialized events. The two turn shapes
 * and side alternation are independent expectations from the spec.
 * The engine alone decides window eligibility.
 */
import { isDeepStrictEqual } from 'node:util';

import type {
  IStateInvariant,
  ITransitionInvariant,
} from '@/test-utils/stateMachineModelChecker';

import {
  GameEventType as Event,
  GamePhase as Phase,
  type GameSide as Side,
  GameStatus,
  LockState,
  type MovementType as Move,
  type IGameEvent,
  type IGameSession,
  type IPhaseChangedPayload,
} from '@/types/gameplay';
import { nextPhase } from '@/utils/gameplay/gamePhaseTransitions';
import {
  canAdvancePhase,
  getActivePhaseUnitId,
  getPhaseActivationOrder,
  hydrateGameSessionFromEvents,
} from '@/utils/gameplay/gameSessionCore';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

export type MeleeKind = 'punch' | 'kick' | 'charge' | 'dfa';
export type StreetFighterSeats = 'none' | 'p' | 'both';

export type TurnAction =
  | { readonly kind: 'roll' }
  | { readonly kind: 'choose'; readonly first: Side }
  | { readonly kind: 'move'; readonly type: Move | null }
  | { readonly kind: 'fire' }
  | { readonly kind: 'melee'; readonly attack: MeleeKind }
  | { readonly kind: 'lock' }
  | { readonly kind: 'advance' };

export interface ITurnModelState {
  readonly streetFighter: StreetFighterSeats;
  readonly session: IGameSession;
  /** Sessions at the command boundaries inside the last action. */
  readonly checkpoints: readonly IGameSession[];
}

export const ACTION_PHASES: ReadonlySet<Phase> = new Set([
  Phase.Movement,
  Phase.WeaponAttack,
  Phase.PhysicalAttack,
]);
/** Event types that consume a unit's slot, as recorded in the log. */
export const SLOT_EVENTS: ReadonlySet<Event> = new Set([
  Event.MovementLocked,
  Event.AttackLocked,
  Event.PhysicalAttackLocked,
]);
const UNIT_COMMAND_EVENTS: ReadonlySet<Event> = new Set([
  ...SLOT_EVENTS,
  Event.MovementDeclared,
  Event.AttackDeclared,
  Event.AttackInvalid,
  Event.PhysicalAttackDeclared,
]);

/** The two version 4 turn shapes from the spec, as phase-entry sequences. */
export const ORDINARY_TURN: readonly string[] = [
  Phase.Initiative,
  Phase.Movement,
  Phase.WeaponAttack,
  Phase.PhysicalAttack,
  Phase.Heat,
  Phase.End,
];
export const EARLY_TURN: readonly string[] = [
  Phase.Initiative,
  Phase.Movement,
  Phase.PhysicalAttack,
  Phase.WeaponAttack,
  Phase.PhysicalAttack,
  Phase.Heat,
  Phase.End,
];

// ---------------------------------------------------------------- log facts

export function eventKey(e: IGameEvent): string {
  return JSON.stringify([
    e.sequence,
    e.type,
    e.turn,
    e.phase,
    e.actorId,
    e.payload,
  ]);
}

function phaseEntries(events: readonly IGameEvent[], turn: number): string[] {
  const entries: string[] = turn === 1 ? [Phase.Initiative] : [];
  for (const e of events) {
    if (e.type !== Event.PhaseChanged || e.turn !== turn) continue;
    entries.push((e.payload as IPhaseChangedPayload).toPhase);
  }
  return entries;
}

/** Phase-entry sequence of every turn in the log. */
export function turnPaths(events: readonly IGameEvent[]): string[][] {
  const turns = new Set(events.map((e) => e.turn).filter((t) => t >= 1));
  return [...turns].sort((a, b) => a - b).map((t) => phaseEntries(events, t));
}

export function isPrefix(
  path: readonly string[],
  of: readonly string[],
): boolean {
  return path.length <= of.length && path.every((p, i) => p === of[i]);
}

/** Events since the last phase entry: the current activation window. */
function currentWindow(events: readonly IGameEvent[]): IGameEvent[] {
  let start = 0;
  events.forEach((e, i) => {
    if (e.type === Event.PhaseChanged) start = i + 1;
  });
  return events.slice(start);
}

/** Physical windows of the turn, split at each phase entry, oldest first. */
export function physicalWindows(
  events: readonly IGameEvent[],
  turn: number,
): IGameEvent[][] {
  const windows: IGameEvent[][] = [];
  let open: IGameEvent[] | null = null;
  for (const e of events) {
    if (e.turn !== turn) continue;
    if (e.type === Event.PhaseChanged) {
      open =
        (e.payload as IPhaseChangedPayload).toPhase === Phase.PhysicalAttack
          ? []
          : null;
      if (open) windows.push(open);
    } else if (open) open.push(e);
  }
  return windows;
}

export function meleeAttackers(window: readonly IGameEvent[]): string[] {
  return window
    .filter((e) => e.type === Event.PhysicalAttackDeclared)
    .map((e) => e.actorId ?? '');
}

function sideOf(session: IGameSession, id: string): Side {
  return session.currentState.units[id].side;
}

/**
 * True when `sides` alternates starting with `first` and, once one side has
 * no entries left, continues with the other side only. A prefix of such a
 * sequence has the same shape, so this also checks partial windows.
 */
function alternatesFrom(sides: readonly Side[], first: Side): boolean {
  const left = new Map<boolean, number>([
    [true, sides.filter((s) => s === first).length],
    [false, sides.filter((s) => s !== first).length],
  ]);
  let leadingTurn = true;
  for (const side of sides) {
    if (left.get(leadingTurn) === 0) leadingTurn = !leadingTurn;
    if ((side === first) !== leadingTurn) return false;
    left.set(leadingTurn, left.get(leadingTurn)! - 1);
    leadingTurn = !leadingTurn;
  }
  return true;
}

// ---------------------------------------------------------------- rebuild

export function rebuild(session: IGameSession, events = session.events) {
  return hydrateGameSessionFromEvents(
    session.id,
    JSON.parse(JSON.stringify(events)) as IGameEvent[],
  );
}

/** Equal once serialized; the slower deep look only forgives key order. */
function samePlainData(a: unknown, b: unknown): boolean {
  const [left, right] = [JSON.stringify(a), JSON.stringify(b)];
  return (
    left === right || isDeepStrictEqual(JSON.parse(left), JSON.parse(right))
  );
}

function phaseLabel(s: IGameSession): string {
  const { phase } = s.currentState;
  if (phase !== Phase.PhysicalAttack) return phase;
  const entries = phaseEntries(s.events, s.currentState.turn);
  return entries.at(-2) === Phase.Movement ? 'early_physical' : phase;
}

/** Everything a scheduler consumer reads from a session. */
function schedulerReading(s: IGameSession) {
  return {
    phase: phaseLabel(s),
    turn: s.currentState.turn,
    active: getActivePhaseUnitId(s),
    order: getPhaseActivationOrder(s),
    canAdvance: canAdvancePhase(s),
    next: nextPhase(s.currentState.phase, s),
    winner: pendingInitiativeWinner(s),
  };
}

function rebuildMismatch(s: IGameSession): string | null {
  const cold = rebuild(s);
  if (!samePlainData(cold.currentState, s.currentState))
    return 'state differs after rebuilding from serialized events';
  const a = schedulerReading(cold);
  const b = schedulerReading(s);
  if (!isDeepStrictEqual(a, b))
    return `scheduler differs after rebuild: live ${JSON.stringify(b)} cold ${JSON.stringify(a)}`;
  return null;
}

// ---------------------------------------------------------------- invariants

function schedulerConsistent(s: IGameSession): string | null {
  const { phase, status } = s.currentState;
  const active = getActivePhaseUnitId(s);
  const order = getPhaseActivationOrder(s);
  if (status !== GameStatus.Active) return 'game left the active status';
  if (!ACTION_PHASES.has(phase))
    return active === null ? null : `active unit ${active} outside a window`;
  if (active !== null && !order.includes(active))
    return `active ${active} not in order ${order.join(',')}`;
  if (canAdvancePhase(s) !== (active === null))
    return `canAdvance ${canAdvancePhase(s)} with active ${active}`;
  const finished = new Set(
    currentWindow(s.events)
      .filter((e) => SLOT_EVENTS.has(e.type))
      .map((e) => e.actorId),
  );
  const waiting = order.filter((id) => !finished.has(id));
  if ((waiting[0] ?? null) !== active)
    return `active ${active} is not the first unit without a slot event (${waiting.join(',')})`;
  return null;
}

function orderAlternates(s: IGameSession): string | null {
  if (!ACTION_PHASES.has(s.currentState.phase)) return null;
  const first = s.currentState.firstMover;
  if (!first) return 'action window without a chosen first mover';
  const order = getPhaseActivationOrder(s);
  const window = currentWindow(s.events);
  // Damage can remove the first mover from the displayed order after all
  // slots have been taken. The slot log still has to alternate. The units
  // left in the resolved window must retain that relative order.
  if (
    window.some(
      (e) =>
        e.type === Event.AttackResolved ||
        e.type === Event.PhysicalAttackResolved,
    )
  ) {
    const remaining = window
      .filter((event) => SLOT_EVENTS.has(event.type))
      .map((event) => event.actorId)
      .filter((id) => id !== undefined && order.includes(id));
    return isDeepStrictEqual(remaining, order)
      ? null
      : `resolved order ${order.join(',')} differs from slots ${remaining.join(',')}`;
  }
  return alternatesFrom(
    order.map((id) => sideOf(s, id)),
    first,
  )
    ? null
    : `order ${order.join(',')} does not alternate from ${first}`;
}

function slotsAlternate(s: IGameSession): string | null {
  const first = s.currentState.firstMover;
  const window = currentWindow(s.events);
  const lockers = window
    .filter((e) => SLOT_EVENTS.has(e.type))
    .map((e) => e.actorId ?? '');
  if (new Set(lockers).size !== lockers.length)
    return `a unit took two slots in one window: ${lockers.join(',')}`;
  for (const type of [
    Event.MovementDeclared,
    Event.PhysicalAttackDeclared,
  ] as const) {
    const actors = window.filter((e) => e.type === type).map((e) => e.actorId);
    if (new Set(actors).size !== actors.length)
      return `repeated ${type} in one window: ${actors.join(',')}`;
  }
  if (
    first &&
    !alternatesFrom(
      lockers.map((id) => sideOf(s, id)),
      first,
    )
  )
    return `slots ${lockers.join(',')} do not alternate from ${first}`;
  return null;
}

function turnShape(s: IGameSession): string | null {
  for (const path of turnPaths(s.events))
    if (!isPrefix(path, ORDINARY_TURN) && !isPrefix(path, EARLY_TURN))
      return `turn path ${path.join(' > ')} is not a version 4 turn`;
  return null;
}

/** Neither pilot in this model can make multiple attacks in a window. */
function meleeOncePerTurn(s: IGameSession): string | null {
  const { turn, phase } = s.currentState;
  const windows = physicalWindows(s.events, turn);
  const declared = windows.flatMap(meleeAttackers);
  if (new Set(declared).size !== declared.length)
    return `a unit declared melee twice in turn ${turn}: ${declared.join(',')}`;
  if (phase === Phase.PhysicalAttack && windows.length === 2) {
    const early = meleeAttackers(windows[0]);
    const order = getPhaseActivationOrder(s);
    const back = early.filter((id) => order.includes(id));
    if (back.length > 0)
      return `early attacker ${back.join(',')} has an ordinary slot`;
  }
  return null;
}

function rebuildEqualsLive(state: ITurnModelState): string | null {
  for (const point of [...state.checkpoints, state.session]) {
    const mismatch = rebuildMismatch(point);
    if (mismatch) return mismatch;
  }
  return null;
}

function check(
  name: string,
  find: (s: ITurnModelState) => string | null,
): IStateInvariant<ITurnModelState> {
  return {
    name,
    check: (s) => find(s) === null,
    describeFailure: (s) => find(s) ?? name,
  };
}

const onSession =
  (f: (s: IGameSession) => string | null) => (state: ITurnModelState) =>
    f(state.session);

export const STATE_INVARIANTS: readonly IStateInvariant<ITurnModelState>[] = [
  check('turn-shape-is-version-4', onSession(turnShape)),
  check('scheduler-consistent', onSession(schedulerConsistent)),
  check('order-alternates-from-first-mover', onSession(orderAlternates)),
  check('one-slot-per-window-and-alternating', onSession(slotsAlternate)),
  check('melee-once-per-turn', onSession(meleeOncePerTurn)),
  check('rebuild-equals-live-at-command-boundaries', rebuildEqualsLive),
];

function appendOnly(from: ITurnModelState, to: ITurnModelState): string | null {
  const before = from.session.events.map(eventKey);
  const after = to.session.events.map(eventKey);
  if (after.length <= before.length) return 'command appended no event';
  return before.every((k, i) => k === after[i])
    ? null
    : 'command rewrote earlier events';
}

function unitEventsByActive(
  from: ITurnModelState,
  to: ITurnModelState,
): string | null {
  const active = getActivePhaseUnitId(from.session);
  for (const e of to.session.events.slice(from.session.events.length)) {
    if (UNIT_COMMAND_EVENTS.has(e.type) && e.actorId !== active)
      return `${e.type} by ${e.actorId} while ${active} was active`;
  }
  return null;
}

/**
 * Every event boundary strictly inside the command rebuilds into a coherent
 * session, and equals the live session where a command ended there. The
 * boundary after the last event is the new state, which the state
 * invariants check under their own names.
 */
function everyEventPrefix(
  from: ITurnModelState,
  to: ITurnModelState,
  extra?: (session: IGameSession) => string | null,
): string | null {
  const { events } = to.session;
  const checkpoints = new Map(to.checkpoints.map((c) => [c.events.length, c]));
  for (let n = from.session.events.length + 1; n < events.length; n += 1) {
    const prefix = rebuild(to.session, events.slice(0, n));
    const failure =
      extra?.(prefix) ??
      turnShape(prefix) ??
      schedulerConsistent(prefix) ??
      orderAlternates(prefix) ??
      slotsAlternate(prefix);
    if (failure) return `after event ${n}: ${failure}`;
    const live = checkpoints.get(n);
    if (live && !samePlainData(prefix.currentState, live.currentState))
      return `after event ${n}: prefix rebuild differs from the command result`;
  }
  return null;
}

function nextTurnReset(
  from: ITurnModelState,
  to: ITurnModelState,
): string | null {
  const a = from.session.currentState;
  const b = to.session.currentState;
  if (b.turn === a.turn) {
    if (b.phase === Phase.Movement && a.phase !== Phase.Movement) {
      const moved = Object.values(b.units).filter(
        (u) => u.hexesMovedThisTurn !== 0 || u.lockState !== LockState.Pending,
      );
      if (moved.length > 0)
        return `movement window opened with carried state on ${moved.map((u) => u.id).join(',')}`;
    }
    return null;
  }
  if (b.turn !== a.turn + 1) return `turn jumped from ${a.turn} to ${b.turn}`;
  if (a.phase !== Phase.End || b.phase !== Phase.Initiative)
    return `turn changed on ${a.phase} -> ${b.phase}`;
  if (b.firstMover !== undefined || b.initiativeWinner !== undefined)
    return 'initiative order carried into the next turn';
  if (pendingInitiativeWinner(to.session) !== null)
    return 'pending initiative winner carried into the next turn';
  const locked = Object.values(b.units).filter(
    (u) => u.lockState !== LockState.Pending,
  );
  if (locked.length > 0)
    return `lock state carried on ${locked.map((u) => u.id).join(',')}`;
  if (getActivePhaseUnitId(to.session) !== null)
    return 'an activation is open in Initiative';
  return null;
}

function transition(
  name: string,
  find: (from: ITurnModelState, to: ITurnModelState) => string | null,
): ITransitionInvariant<ITurnModelState, unknown> {
  return {
    name,
    check: (from, _action, to) => find(from, to) === null,
    describeFailure: (from, _action, to) => find(from, to) ?? name,
  };
}

/** The two turn models share one event walk, with optional extra checks. */
export function turnTransitions(
  extra?: (session: IGameSession) => string | null,
) {
  return [
    transition('events-append-only', appendOnly),
    transition('unit-commands-by-active-unit', unitEventsByActive),
    transition('next-turn-reset', nextTurnReset),
    transition('every-event-prefix-rebuilds', (from, to) =>
      everyEventPrefix(from, to, extra),
    ),
  ] as const;
}

export const TRANSITION_INVARIANTS = turnTransitions();
