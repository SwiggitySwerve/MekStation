import type { IGameCreatedPayload } from '@/types/gameplay/GameSessionInterfaces';

/**
 * A declaration is public after its recorded phase closes. The engine and
 * the board both work in event sequence numbers, including sparse views.
 * In a version-4 alternating match a unit's movement lock also commits
 * its move, so an audience entitled to see that unit may read it early.
 */
import { battleRuleEnabled } from '@/lib/events/replay/RecordedBattleOpening';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameSession,
  type IHexAttackDeclaredPayload,
  type IUnitOrderGivenPayload,
  type UnitOrder,
} from '@/types/gameplay';
import { isIndirectOrder } from '@/utils/gameplay/artillery/indirectFire';
import { isDemolitionOrder } from '@/utils/gameplay/demolitionState';
import { isDetonationOrder } from '@/utils/gameplay/infantry/identity';
import { isMineLayingOrder } from '@/utils/gameplay/minefields/mineDispensers';

/** Whether this audience may see the unit whose movement lock is given. */
export type SealedLockAudience = (lock: IGameEvent) => boolean;

/** Whether this audience may see the declaring unit when its phase closes. */
export type SealedFinalizedAudience = (
  finalization: IGameEvent,
  actorId: string | null,
) => boolean;

const SEALED_DECLARATION_TYPES = [
  GameEventType.MovementDeclared,
  GameEventType.MovementInterrupted,
  GameEventType.AttackDeclared,
  GameEventType.HexAttackDeclared,
  GameEventType.PhysicalAttackDeclared,
] as const;

/** Tactical choices that are withheld until their authoritative reveal. */
export const MATCH_WIRE_SEALED_DECLARATION_TYPES = new Set<GameEventType>(
  SEALED_DECLARATION_TYPES,
);

type SealedDeclarationType =
  | (typeof SEALED_DECLARATION_TYPES)[number]
  | GameEventType.UnitOrderGiven;

interface IWireEvent {
  readonly type: string;
  readonly turn: number;
  readonly sequence: number;
  readonly phase?: unknown;
  readonly actorId?: string;
  readonly payload: unknown;
}

/** Setting off implants is an attack too, given as an order to the unit. */
export function isMatchWireSealedDeclaration(event: {
  readonly type?: unknown;
  readonly payload?: unknown;
}): event is Pick<IGameEvent, 'type'> & {
  readonly type: SealedDeclarationType;
} {
  return (
    (typeof event.type === 'string' &&
      MATCH_WIRE_SEALED_DECLARATION_TYPES.has(event.type as GameEventType)) ||
    (event.type === GameEventType.UnitOrderGiven &&
      isDetonationOrder((event.payload as IUnitOrderGivenPayload).order))
  );
}

/**
 * An order for artillery that lands on a later turn. Only its side sees the
 * order while the battle runs; the others learn the hex when the shell comes
 * down, as MegaMek's incoming marks are for the own team
 * (ArtilleryWeaponDistantFireHandler.java:149-180).
 */
export function isSecretFireMission({
  type,
  payload,
}: {
  readonly type: string;
  readonly payload: unknown;
}): boolean {
  return (
    type === GameEventType.HexAttackDeclared &&
    isIndirectOrder(payload as IHexAttackDeclaredPayload)
  );
}

const isSecretUnitOrder = (order: UnitOrder): boolean =>
  isDemolitionOrder(order) || isMineLayingOrder(order);

/**
 * An order only its side is told of while the battle runs: such artillery, work
 * on demolition charges, laying mines, the hex a reinforcement is to arrive in,
 * or the exit of a unit in a tunnel. The others learn of it from what comes of
 * it, the shell coming down, the charges going off, the unit arriving or coming
 * up, and of all of them at the end.
 */
export function isSecretOrder(event: {
  readonly type: string;
  readonly payload: unknown;
}): boolean {
  return (
    isSecretFireMission(event) ||
    event.type === GameEventType.ArrivalHexChosen ||
    event.type === GameEventType.TunnelExitChosen ||
    (event.type === GameEventType.UnitOrderGiven &&
      isSecretUnitOrder((event.payload as IUnitOrderGivenPayload).order))
  );
}

/**
 * An order the rules refused. It tells what a unit meant to do, so the others
 * learn of it only when the battle is over. A shot of an open order that can no
 * longer be fired is told as it happens (`createSealedChoiceReveal`).
 */
export const isRefusedOrder = ({ type }: { readonly type: string }): boolean =>
  type === GameEventType.MovementInvalid ||
  type === GameEventType.AttackInvalid;

/** An order its own side reads at once and the others later or never. */
export function isKeptBack(event: {
  readonly type: string;
  readonly payload: unknown;
}): boolean {
  return (
    isMatchWireSealedDeclaration(event) ||
    isSecretOrder(event) ||
    isRefusedOrder(event)
  );
}

/** The campaign opening assigns seats. Adapted profiles never grant access. */
export function soloPlayerEvents(
  session: Pick<IGameSession, 'units' | 'events'>,
): readonly IGameEvent[] {
  const playerIds = new Set(
    session.units
      .filter((unit) => unit.side === GameSide.Player)
      .map((unit) => unit.id),
  );
  return filterSealedChoices(session, playerIds);
}

/** Filter declarations only. The source separately removes private dice,
 * seeds and combat profiles before it exposes a session to the player.
 * Solo battles are open-information, so every locked unit is visible. */
export function filterSealedChoices(
  { events }: Pick<IGameSession, 'events'>,
  ownedIds: ReadonlySet<string>,
): readonly IGameEvent[] {
  const revealed = createSealedChoiceReveal(
    events,
    events.at(-1)?.sequence ?? -1,
  );
  return events.filter((event) => {
    if (!isKeptBack(event)) return true;
    const actor = declarationActorId(event);
    return (
      (actor !== null && ownedIds.has(actor)) || revealed(event, everyUnit)
    );
  });
}

export function createSealedChoiceReveal(
  events: readonly IGameEvent[],
  visibleThroughSequence: number,
) {
  // Once the battle is over no order is sealed, for anyone.
  const over = events.some(
    ({ type, sequence }) =>
      type === GameEventType.GameEnded && sequence <= visibleThroughSequence,
  );
  const closesAt = finalizationEvents(events, visibleThroughSequence);
  const lockFor = movementLockLookup(events, visibleThroughSequence);
  const lockOfEventful = eventfulMoveLockLookup(events);
  /**
   * `canSeeLock` is absent when the audience is unknown: no early reveal.
   * `canSeeFinalized` is absent when the phase close is public to everyone;
   * a fogged audience passes it so a hidden unit's order stays hidden.
   */
  return (
    event: unknown,
    canSeeLock?: SealedLockAudience,
    canSeeFinalized?: SealedFinalizedAudience,
  ): boolean => {
    const declaration = readWireEvent(event);
    if (declaration === null) return false;
    if (over && isMatchWireSealedDeclaration(declaration)) return true;
    if (isSecretOrder(declaration)) return over;
    if (isRefusedOrder(declaration)) {
      const opened = closesAt.get(
        finalizationKey(declaration.turn, GamePhase.WeaponAttack),
      );
      return (
        over ||
        (declaration.type === GameEventType.AttackInvalid &&
          opened?.some(({ sequence }) => sequence < declaration.sequence) ===
            true)
      );
    }
    // Any other order was never sealed.
    if (!isMatchWireSealedDeclaration(declaration))
      return declaration.type === GameEventType.UnitOrderGiven;
    const declarationPhase = phaseForDeclaration(declaration);
    if (declarationPhase === null) return false;
    // Replay consults exactly the closes that offered this order live.
    const offeredBy = closesOffering(
      closesAt.get(finalizationKey(declaration.turn, declarationPhase)) ?? [],
      declarationPhase,
      declaration.sequence,
    );
    const actorId = declarationActorId(declaration);
    if (
      offeredBy.some(
        (close) =>
          canSeeFinalized === undefined || canSeeFinalized(close, actorId),
      )
    ) {
      return true;
    }
    if (canSeeLock === undefined) return false;
    const lock = lockOfEventful(declaration) ?? lockFor(declaration);
    return lock !== undefined && canSeeLock(lock);
  };
}

export function declarationActorId(event: unknown): string | null {
  const declaration = readWireEvent(event);
  if (!declaration) return null;
  return (
    declaration.actorId ??
    stringField(declaration.payload, 'attackerId') ??
    stringField(declaration.payload, 'unitId')
  );
}

export function sealedDeclarationsRevealedBy(
  events: readonly IGameEvent[],
  revealEvent: IGameEvent,
): readonly IGameEvent[] {
  if (revealEvent.type === GameEventType.GameEnded) {
    const before = events.filter(
      ({ sequence }) => sequence < revealEvent.sequence,
    );
    const shown = new Set(filterSealedChoices({ events: before }, new Set()));
    return before.filter((event) => !shown.has(event));
  }
  const lockedUnit = movementLockUnit(revealEvent);
  if (lockedUnit !== null) {
    return hasUnitLockReveal(events)
      ? movementDeclarationsCommittedBy(events, revealEvent, lockedUnit)
      : [];
  }
  const finalizedPhase = finalizedPhaseFor(revealEvent);
  if (finalizedPhase === null) return [];
  const previousLock = closeReoffersEarlierOrders(finalizedPhase)
    ? -1
    : (events.findLast(
        (event) =>
          event.turn === revealEvent.turn &&
          event.sequence < revealEvent.sequence &&
          finalizedPhaseFor(event) === finalizedPhase,
      )?.sequence ?? -1);
  return events.filter(
    (event) =>
      event.sequence > previousLock &&
      event.sequence < revealEvent.sequence &&
      event.turn === revealEvent.turn &&
      event.phase === finalizedPhase &&
      isMatchWireSealedDeclaration(event) &&
      !isSecretFireMission(event),
  );
}

/**
 * The event kinds at which a sealed order can reach a viewer: a unit's
 * movement lock or a phase close. Fog-aware audiences judge a reveal by
 * the state right after one of these. The end of the battle is not one of them:
 * it opens every order to everyone, whatever they saw.
 */
export function isSealedChoiceRevealPoint(event: IGameEvent): boolean {
  return movementLockUnit(event) !== null || finalizedPhaseFor(event) !== null;
}

const everyUnit: SealedLockAudience = () => true;

/**
 * A turn may contain two physical windows, and each close publishes only
 * its own window's orders. The weapon phase closes twice (the attack
 * reveal, then the phase change) and both offer every earlier order.
 */
function closeReoffersEarlierOrders(phase: GamePhase): boolean {
  return phase !== GamePhase.PhysicalAttack;
}

/** The closes, in sequence order, that publish an order made at `sequence`. */
function closesOffering(
  closes: readonly IGameEvent[],
  phase: GamePhase,
  sequence: number,
): readonly IGameEvent[] {
  const later = closes.filter((close) => close.sequence > sequence);
  return closeReoffersEarlierOrders(phase) ? later : later.slice(0, 1);
}

/** Only battles of alternating turns (version 4, or 5 in that order) commit a move at its unit's lock. */
function hasUnitLockReveal(events: readonly IWireEvent[]): boolean {
  const opening = events.find(
    (event) => event.type === GameEventType.GameCreated,
  );
  if (opening === undefined) return false;
  try {
    return battleRuleEnabled(
      opening.payload as IGameCreatedPayload,
      'sequencedTurns',
    );
  } catch {
    return false;
  }
}

interface IMovementWireEvent extends IWireEvent {
  readonly phase: GamePhase;
}

function movementLockUnit(event: IMovementWireEvent): string | null {
  if (event.type !== GameEventType.MovementLocked) return null;
  if (event.phase !== GamePhase.Movement) return null;
  return stringField(event.payload, 'unitId');
}

/**
 * Find the first visible lock after a declaration for the same turn and
 * unit. A viewer can use its own stream to tell when its order is committed.
 * Servers must still check the audience of the returned lock.
 */
export function movementLockLookup<T extends IMovementWireEvent>(
  events: readonly T[],
  visibleThroughSequence: number,
): (declaration: IWireEvent) => T | undefined {
  if (!hasUnitLockReveal(events)) return () => undefined;
  const locks = new Map<string, T[]>();
  for (const event of events) {
    if (event.sequence > visibleThroughSequence) continue;
    const unitId = movementLockUnit(event);
    if (unitId === null) continue;
    const key = finalizationKey(event.turn, unitId);
    locks.set(key, [...(locks.get(key) ?? []), event]);
  }
  for (const list of locks.values()) {
    list.sort((left, right) => left.sequence - right.sequence);
  }
  return (declaration) => {
    if (
      declaration.type !== GameEventType.MovementDeclared &&
      declaration.type !== GameEventType.MovementInterrupted
    )
      return undefined;
    const unitId = declarationActorId(declaration);
    if (unitId === null) return undefined;
    return locks
      .get(finalizationKey(declaration.turn, unitId))
      ?.find((candidate) => candidate.sequence > declaration.sequence);
  };
}

/**
 * The lock of a move that something came of on the way. That is told as it
 * happens, so the order goes out in its own place, ahead of it, without waiting
 * for the lock to be published: a log would tell of a blast before the walk
 * into it, and a screen applying the order after a fall would stand the unit up
 * again. A unit that may move on after the fall has no lock yet, so the stop
 * itself then releases the order it cut short.
 */
function eventfulMoveLockLookup<T extends IMovementWireEvent>(
  events: readonly T[],
): (declaration: IWireEvent) => T | undefined {
  const lockFor = movementLockLookup(events, Number.MAX_SAFE_INTEGER);
  return (declaration) => {
    if (
      !hasUnitLockReveal(events) ||
      (declaration.type !== GameEventType.MovementDeclared &&
        declaration.type !== GameEventType.MovementInterrupted)
    ) {
      return undefined;
    }
    const lock = lockFor(declaration);
    const unitId = declarationActorId(declaration);
    const sameMove = (event: T, type: GameEventType) =>
      event.type === type &&
      event.turn === declaration.turn &&
      declarationActorId(event) === unitId;
    const stop = events.find(
      (event) =>
        sameMove(event, GameEventType.MovementInterrupted) &&
        event.sequence >= declaration.sequence &&
        (!lock || event.sequence < lock.sequence),
    );
    if (!stop) {
      const told = events.some(
        (event) =>
          event.sequence > declaration.sequence &&
          lock !== undefined &&
          event.sequence < lock.sequence &&
          !isMatchWireSealedDeclaration(event),
      );
      return told ? lock : undefined;
    }
    const movedOn =
      !lock ||
      events.some(
        (event) =>
          sameMove(event, GameEventType.MovementDeclared) &&
          event.sequence > stop.sequence &&
          event.sequence < lock.sequence,
      );
    return movedOn ? stop : lock;
  };
}

/** The unit's declarations since its previous lock in this turn. */
function movementDeclarationsCommittedBy(
  events: readonly IGameEvent[],
  lock: IGameEvent,
  unitId: string,
): readonly IGameEvent[] {
  const previousLock =
    events.findLast(
      (event) =>
        event.turn === lock.turn &&
        event.sequence < lock.sequence &&
        movementLockUnit(event) === unitId,
    )?.sequence ?? -1;
  return events.filter(
    (event) =>
      (event.type === GameEventType.MovementDeclared ||
        event.type === GameEventType.MovementInterrupted) &&
      event.turn === lock.turn &&
      event.sequence > previousLock &&
      event.sequence < lock.sequence &&
      declarationActorId(event) === unitId,
  );
}

/** Visible phase closes by turn and phase, in sequence order. */
function finalizationEvents(
  events: readonly IGameEvent[],
  visibleThroughSequence: number,
): ReadonlyMap<string, readonly IGameEvent[]> {
  const closes = new Map<string, IGameEvent[]>();
  for (const event of events) {
    if (event.sequence > visibleThroughSequence) continue;
    const finalizedPhase = finalizedPhaseFor(event);
    if (finalizedPhase === null) continue;
    const key = finalizationKey(event.turn, finalizedPhase);
    closes.set(key, [...(closes.get(key) ?? []), event]);
  }
  for (const list of closes.values()) {
    list.sort((left, right) => left.sequence - right.sequence);
  }
  return closes;
}

function finalizedPhaseFor(event: IGameEvent): GamePhase | null {
  if (event.type === GameEventType.AttacksRevealed) {
    return GamePhase.WeaponAttack;
  }
  if (event.type !== GameEventType.PhaseChanged) return null;
  const fromPhase = stringField(event.payload, 'fromPhase');
  if (fromPhase === GamePhase.Movement) return GamePhase.Movement;
  if (fromPhase === GamePhase.WeaponAttack) return GamePhase.WeaponAttack;
  if (fromPhase === GamePhase.PhysicalAttack) return GamePhase.PhysicalAttack;
  return null;
}

function finalizationKey(turn: number, phase: string): string {
  return `${turn}:${phase}`;
}

function phaseForDeclaration({ type, phase }: IWireEvent): GamePhase | null {
  if (
    type === GameEventType.MovementDeclared ||
    type === GameEventType.MovementInterrupted
  )
    return GamePhase.Movement;
  if (
    type === GameEventType.AttackDeclared ||
    type === GameEventType.HexAttackDeclared ||
    type === GameEventType.UnitOrderGiven
  )
    return GamePhase.WeaponAttack;
  if (type === GameEventType.PhysicalAttackDeclared) {
    // A leg or swarm attack is an order of the weapon phase.
    return phase === GamePhase.WeaponAttack
      ? GamePhase.WeaponAttack
      : GamePhase.PhysicalAttack;
  }
  return null;
}

function readWireEvent(value: unknown): IWireEvent | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Readonly<Record<string, unknown>>;
  const type = record['type'];
  const turn = record['turn'];
  const sequence = record['sequence'];
  if (
    typeof type !== 'string' ||
    typeof turn !== 'number' ||
    typeof sequence !== 'number'
  ) {
    return null;
  }
  const actorId = record['actorId'];
  return {
    type,
    turn,
    sequence,
    phase: record['phase'],
    ...(typeof actorId === 'string' ? { actorId } : {}),
    payload: record['payload'],
  };
}

function stringField(value: unknown, key: string): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const field = (value as Readonly<Record<string, unknown>>)[key];
  return typeof field === 'string' ? field : null;
}
