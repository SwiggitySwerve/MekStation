import {
  GameEventType,
  GamePhase,
  GameStatus,
  GameSide,
  LockState,
  type IGameSession,
  type IGameState,
  type ISwarmDismountedPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { entryAt } from '@/utils/indexed';

import { isInFlight } from './aerospace/flightStatus';
import { alternatingOrder } from './alternatingOrder';
import { battleSides } from './battleSides';
import { choosesGhostTarget } from './electronicWarfare/ghostTargets';
import {
  isEarlyPhysical,
  physicalWindowStart,
  physicalResolutionStarted,
  participatesInPhysicalWindow,
  type IActivationSource,
} from './physicalTiming';
import { isPhaseActivationEligible } from './unitOperability';

/**
 * Refuses a command for a unit that has not the activation. While units still
 * name their ghost targets the active one may only do that, or pass.
 */
export function assertActiveUnit(
  session: IGameSession,
  unitId: string,
  { namesGhostTarget = false }: { readonly namesGhostTarget?: boolean } = {},
): void {
  if (
    session.currentState.sequencedTurns &&
    (session.currentState.status !== GameStatus.Active ||
      getActivePhaseUnitId(session) !== unitId)
  ) {
    throw new Error('Only the active unit can declare or lock an action');
  }
  if (!namesGhostTarget && choosesGhostTarget(session, unitId))
    throw new GameplayActionRefused(
      'Name a ghost target, or pass, before anyone fires',
    );
}

/** A refused proposal can be corrected or passed. Engine failures propagate. */
export class GameplayActionRefused extends Error {}

export const COMMITTED_DECLARATION_REASON = 'unit-already-committed';

export function isActivationComplete(unit: IUnitGameState): boolean {
  return (
    unit.lockState === LockState.Locked ||
    unit.lockState === LockState.Revealed ||
    unit.lockState === LockState.Resolved
  );
}

export const PHASE_LOCK_EVENTS: Readonly<
  Partial<Record<GamePhase, GameEventType>>
> = {
  [GamePhase.Movement]: GameEventType.MovementLocked,
  [GamePhase.WeaponAttack]: GameEventType.AttackLocked,
  [GamePhase.PhysicalAttack]: GameEventType.PhysicalAttackLocked,
};

/**
 * Actors with a phase-lock event in the current window: this turn and phase,
 * and after the entry edge of the current early or ordinary physical window.
 * An ejection resolves lockState even if the unit never acted, so only an
 * actual phase-lock event proves its slot was consumed before it left.
 */
export function phaseLockedActors(session: IGameSession): Set<string> {
  return phaseCommitments(session).locked;
}

/**
 * Infantry thrown off its host in a phase does not act in it; only one that
 * let go, or whose host was destroyed, does (TWGameManager.java:9279-9284,
 * :24061-24064, :25145-25149; MovePathHandler.java:1503, :1739).
 */
const KEEPS_ITS_TURN: ReadonlySet<ISwarmDismountedPayload['cause']> = new Set([
  'let_go',
  'target_destroyed',
]);

function phaseCommitments(
  session: Pick<IActivationSource, 'currentState' | 'events'>,
) {
  const { phase, turn, sequencedTurns } = session.currentState;
  const start = physicalWindowStart(session.currentState);
  const locked = new Set<string>();
  const thrownOff = new Set<string>();
  let volleyStarted = false;
  for (const event of session.events ?? []) {
    if (
      event.turn !== turn ||
      event.phase !== phase ||
      (start && event.sequence <= start)
    )
      continue;
    if (event.actorId && event.type === PHASE_LOCK_EVENTS[phase])
      locked.add(event.actorId);
    if (event.type === GameEventType.SwarmDismounted) {
      const { unitId, cause } = event.payload as ISwarmDismountedPayload;
      if (!KEEPS_ITS_TURN.has(cause)) thrownOff.add(unitId);
    }
    // The last actor may eject without triggering AttacksRevealed. A resolved
    // shot always precedes its damage and cannot admit another shooter.
    if (
      sequencedTurns &&
      phase === GamePhase.WeaponAttack &&
      event.type === GameEventType.AttackResolved
    )
      volleyStarted = true;
  }
  return { locked, thrownOff, volleyStarted };
}

/** ProtoMechs of a Point (TWGameManager.java:26394-26410). */
const POINT_SIZE = 5;

/**
 * The activations of one side: a unit each, except that the ProtoMechs of a
 * Point act one after the other in a single activation. A Point is five
 * ProtoMechs in roster order, whoever of them is left
 * (TWGameManager.java:2020-2050, 3160-3190).
 */
function activationsOf(
  unitIds: readonly string[],
  units: Readonly<Record<string, IUnitGameState>>,
): readonly (readonly string[])[] {
  const side = units[unitIds[0] ?? '']?.side;
  const protoMechs = Object.values(units)
    .filter((unit) => unit.side === side && unit.combatState?.kind === 'proto')
    .map(({ id }) => id);
  const activations: string[][] = [];
  const points = new Map<number, string[]>();
  for (const id of unitIds) {
    const place = protoMechs.indexOf(id);
    const number = Math.floor(place / POINT_SIZE);
    const point = place < 0 ? undefined : points.get(number);
    if (point) {
      point.push(id);
      continue;
    }
    const activation = [id];
    if (place >= 0) points.set(number, activation);
    activations.push(activation);
  }
  return activations;
}

/** In the Movement phase: 0 for the ground, 1 for small craft, 2 for aircraft. */
function moveClass(phase: GamePhase, unit: IUnitGameState | undefined) {
  if (phase !== GamePhase.Movement || !isInFlight(unit)) return 0;
  return unit?.unitType === UnitType.SMALL_CRAFT ? 1 : 2;
}

/**
 * The sides in turn. In the Movement phase the ground units come first,
 * then small craft in flight, then the other aircraft
 * (TWGameManager.java:3202-3209 and 3340-3375, MegaMek 48fcb2f64).
 */
export function phaseAlternation(
  { phase, units }: Pick<IGameState, 'phase' | 'units'>,
  ...sides: readonly (readonly string[])[]
): string[] {
  return [0, 1, 2].flatMap((rank) =>
    alternatingOrder(
      ...sides.map((ids) =>
        activationsOf(
          ids.filter((id) => moveClass(phase, units[id]) === rank),
          units,
        ),
      ),
    ).flat(),
  );
}

/**
 * The sides in the order they act this turn. A game master can name another
 * first side; the others then keep their places behind it.
 */
export function sideActingOrder({
  firstMover = GameSide.Player,
  sideOrder,
  units,
}: Pick<
  IGameState,
  'firstMover' | 'sideOrder' | 'units'
>): readonly GameSide[] {
  const sides = sideOrder ?? battleSides(units);
  return [firstMover, ...sides.filter((side) => side !== firstMover)];
}

/** Eligible actors in alternating order, preserving slots already consumed. */
export function getPhaseActivationOrder(session: IActivationSource): string[] {
  const { phase, units } = session.currentState;
  const early = isEarlyPhysical(session.currentState);
  const { locked, thrownOff, volleyStarted } = phaseCommitments(session);
  const resolving = volleyStarted || physicalResolutionStarted(session);
  const bySide = new Map<GameSide | null, string[]>(
    sideActingOrder(session.currentState).map((side) => [side, []]),
  );
  for (const gameUnit of session.units) {
    const unit = units[gameUnit.id];
    if (
      !locked.has(gameUnit.id) &&
      (resolving ||
        thrownOff.has(gameUnit.id) ||
        !isPhaseActivationEligible(unit, phase) ||
        (phase === GamePhase.PhysicalAttack &&
          !participatesInPhysicalWindow(session, unit, early)))
    )
      continue;
    const side = unit?.side ?? gameUnit.side ?? null;
    bySide.get(side)?.push(gameUnit.id);
  }
  const eligible = [...bySide.values()].map((ids) =>
    ids.filter((id) => isPhaseActivationEligible(units[id], phase)),
  );
  // Before anyone fires, the units that make ghost targets name them in turn.
  if (eligible.flat().some((id) => choosesGhostTarget(session, id)))
    return phaseAlternation(
      session.currentState,
      ...eligible.map((ids) =>
        ids.filter(
          (id) =>
            units[id]?.ghostTargetOrders !== undefined ||
            choosesGhostTarget(session, id),
        ),
      ),
    );
  const order = phaseAlternation(session.currentState, ...bySide.values());
  return order.filter((unitId) =>
    isPhaseActivationEligible(units[unitId], phase),
  );
}

/** Lock state identifies unfinished work; a shrinking roster cannot skip it. */
export function getActivePhaseUnitId(
  session: IActivationSource,
): string | null {
  // A fogged view lacks units, so the server's answer replaces the count.
  const { fogView } = session.currentState;
  if (fogView) return fogView.activeUnitId;
  const { sequencedTurns, phase, status, units } = session.currentState;
  if (
    sequencedTurns &&
    (status !== GameStatus.Active || !PHASE_LOCK_EVENTS[phase])
  )
    return null;
  const order = getPhaseActivationOrder(session);
  const open = order.filter((unitId) => {
    const lock = entryAt(units, unitId).lockState;
    return lock === LockState.Pending || lock === LockState.Planning;
  });
  // A unit whose move was cut short finishes it before anyone who gets a turn
  // on the way, such as infantry whose host was destroyed.
  return (
    order.find((unitId) => choosesGhostTarget(session, unitId)) ??
    open.find((unitId) => entryAt(units, unitId).movingOnAfterFall) ??
    open[0] ??
    null
  );
}
