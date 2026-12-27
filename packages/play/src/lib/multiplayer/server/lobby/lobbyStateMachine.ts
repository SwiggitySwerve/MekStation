/**
 * Lobby State Machine — pure functions over `IMatchSeat[]`.
 *
 * Every mutation flows through one of these
 * functions: occupy / leave / reassign / set AI / set ready. The
 * functions are deliberately pure so the `ServerMatchHost` intent
 * dispatchers stay thin (validate auth -> call function -> persist).
 *
 * Errors are thrown as plain `Error`s with a stable prefix so the host
 * can map them to typed `Error` envelopes (`code: 'INVALID_INTENT'`)
 * for the client without re-classifying.
 *
 * Why pure functions instead of a class: tests want to assert seat
 * mutations in isolation, and the host wants to compute the *next*
 * seat array before persisting (so a failed persist leaves the lobby
 * untouched). A class with internal state would couple those concerns.
 */

import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { IPlayerRef } from '@/types/multiplayer/Player';

// Errors

/**
 * Tag thrown errors with a known prefix so the host's intent handler
 * can lift them straight into an `INVALID_INTENT` Error envelope.
 */
export class LobbyStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LobbyStateError';
  }
}

/**
 * Locate a seat by id or throw a `LobbyStateError`. Centralised so each
 * mutation function gets the same error message format.
 */
function requireSeat(seats: readonly IMatchSeat[], slotId: string): IMatchSeat {
  const seat = seats.find((s) => s.slotId === slotId);
  if (!seat) {
    throw new LobbyStateError(`Unknown slotId: ${slotId}`);
  }
  return seat;
}

/**
 * Replace one seat in the array, returning a new array. Pure — the
 * input is never mutated. We rebuild the whole array because seats are
 * usually <=8 elements; the cost is trivial and immutability gives the
 * host a clean before/after for diffing/broadcasts.
 */
function replaceSeat(
  seats: readonly IMatchSeat[],
  next: IMatchSeat,
): IMatchSeat[] {
  return seats.map((s) => (s.slotId === next.slotId ? next : s));
}

// occupySeat

/**
 * A joining player occupies an unoccupied human seat. Each seat is one unit,
 * so with `unitsPerPlayer` above one the player also gets further open seats
 * of that side, up to that many. A player who gave some up takes one at a
 * time. Rejects if:
 *   - The slot is unknown
 *   - The slot is `kind: 'ai'`
 *   - The slot is already occupied by another player
 *   - The same player already occupies `unitsPerPlayer` seats, or one that is
 *     not on this side (the player must `LeaveSeat` first)
 *
 * Idempotent for self: if the player already occupies the target seat,
 * the seats array is returned unchanged.
 */
export function occupySeat(
  seats: readonly IMatchSeat[],
  slotId: string,
  player: IPlayerRef,
  unitsPerPlayer = 1,
): IMatchSeat[] {
  const seat = requireSeat(seats, slotId);
  if (seat.kind !== 'human') {
    throw new LobbyStateError(`Slot ${slotId} is not a human slot`);
  }
  if (seat.occupant && seat.occupant.playerId === player.playerId) {
    return seats.slice();
  }
  if (seat.occupant) {
    throw new LobbyStateError(`Slot ${slotId} is already occupied`);
  }
  // Host can use ReassignSeat to move someone instead.
  const held = seats.filter((s) => s.occupant?.playerId === player.playerId);
  const conflict =
    held.length >= unitsPerPlayer
      ? held[0]
      : held.find((s) => s.side !== seat.side);
  if (conflict) {
    throw new LobbyStateError(
      `Player ${player.playerId} already occupies slot ${conflict.slotId}`,
    );
  }
  const taken = [
    seat,
    ...(held.length === 0 ? openSeatsBeside(seats, seat) : []),
  ].slice(0, unitsPerPlayer);
  return taken.reduce(
    (next, each) =>
      replaceSeat(next, { ...each, occupant: player, ready: false }),
    seats.slice(),
  );
}

/** The other seats of the same side that a player could take. */
const openSeatsBeside = (
  seats: readonly IMatchSeat[],
  { side, slotId }: IMatchSeat,
): IMatchSeat[] =>
  seats.filter(
    (each) =>
      each.side === side &&
      each.slotId !== slotId &&
      each.kind === 'human' &&
      !each.occupant,
  );

// leaveSeat

/**
 * Player leaves a seat they occupy. Rejects if the slot is unknown or
 * the player isn't the current occupant. Clears the ready flag along
 * with the occupant so a re-join doesn't inherit stale readiness.
 */
export function leaveSeat(
  seats: readonly IMatchSeat[],
  slotId: string,
  playerId: string,
): IMatchSeat[] {
  const seat = requireSeat(seats, slotId);
  if (seat.kind !== 'human') {
    throw new LobbyStateError(`Slot ${slotId} is not a human slot`);
  }
  if (!seat.occupant || seat.occupant.playerId !== playerId) {
    throw new LobbyStateError(
      `Player ${playerId} does not occupy slot ${slotId}`,
    );
  }
  return replaceSeat(seats, {
    ...seat,
    occupant: null,
    ready: false,
  });
}

// reassignSeat

/**
 * Host moves an occupant from `slotId` to a different `(toSide,
 * toSeat)`. Rejects if either slot is unknown, if the source has no
 * occupant, or if the destination is occupied / not human. A player who may
 * bring several units changes sides with all their seats, and only when the
 * other side has room for them. Auth (host only) is enforced by the caller.
 */
export function reassignSeat(
  seats: readonly IMatchSeat[],
  slotId: string,
  toSide: string,
  toSeat: number,
  unitsPerPlayer = 1,
): IMatchSeat[] {
  const source = requireSeat(seats, slotId);
  if (source.kind !== 'human') {
    throw new LobbyStateError(`Source slot ${slotId} is not a human slot`);
  }
  if (!source.occupant) {
    throw new LobbyStateError(`Source slot ${slotId} has no occupant`);
  }
  const targetId = `${toSide.toLowerCase()}-${toSeat}`;
  if (targetId === slotId) {
    return seats.slice();
  }
  const target = requireSeat(seats, targetId);
  if (target.kind !== 'human') {
    throw new LobbyStateError(`Target slot ${targetId} is not a human slot`);
  }
  if (target.occupant) {
    throw new LobbyStateError(`Target slot ${targetId} is already occupied`);
  }
  const { occupant } = source;
  const moving = [
    source,
    ...seats.filter(
      (each) =>
        unitsPerPlayer > 1 &&
        target.side !== source.side &&
        each.side === source.side &&
        each.slotId !== slotId &&
        each.occupant?.playerId === occupant.playerId,
    ),
  ];
  const targets = [target, ...openSeatsBeside(seats, target)];
  if (targets.length < moving.length) {
    throw new LobbyStateError(
      `${target.side} has no room for every unit of ${occupant.playerId}`,
    );
  }
  // Vacate the sources, then fill the targets. All flips happen in the same
  // returned array so observers see one transition.
  return [
    ...moving.map((each) => ({ ...each, occupant: null, ready: false })),
    ...targets
      .slice(0, moving.length)
      .map((each) => ({ ...each, occupant, ready: false })),
  ].reduce(replaceSeat, seats.slice());
}

// setAiSlot

/**
 * Toggle a slot to AI. If the slot is currently human and occupied,
 * the occupant is evicted (use case: host fills a no-show seat with a
 * bot at launch). Going to AI sets `ready: true` because AI seats are
 * always considered ready per spec 6.2.
 *
 * Pass `aiProfile: undefined` (or omit) to default to `'basic'`. Auth
 * (host only) is enforced by the caller.
 */
export function setAiSlot(
  seats: readonly IMatchSeat[],
  slotId: string,
  aiProfile?: string,
): IMatchSeat[] {
  const seat = requireSeat(seats, slotId);
  if (seat.kind === 'spectator') {
    throw new LobbyStateError(`Slot ${slotId} is not a playing slot`);
  }
  return replaceSeat(seats, {
    ...seat,
    kind: 'ai',
    occupant: null,
    ready: true,
    aiProfile: aiProfile ?? 'basic',
  });
}

// setHumanSlot

/**
 * Open an AI slot, or the slot of a player who is gone, to another player.
 * Rejects an open slot. Who may do this, and whether the player is gone, is
 * decided by the caller.
 */
export function setHumanSlot(
  seats: readonly IMatchSeat[],
  slotId: string,
): IMatchSeat[] {
  const seat = requireSeat(seats, slotId);
  switch (seat.kind) {
    case 'ai':
      break;
    case 'human':
      if (seat.occupant) break;
      throw new LobbyStateError(`Slot ${slotId} is already a human slot`);
    case 'spectator':
      throw new LobbyStateError(
        `Slot ${slotId} is a spectator slot — not an AI slot`,
      );
    default: {
      const unreachable: never = seat.kind;
      throw new LobbyStateError(`Unknown seat kind: ${String(unreachable)}`);
    }
  }
  // Strip aiProfile by spreading without it.
  return replaceSeat(seats, {
    slotId: seat.slotId,
    side: seat.side,
    seatNumber: seat.seatNumber,
    occupant: null,
    kind: 'human',
    ready: false,
  });
}

// setReady

/**
 * Toggle the ready flag on an occupied human seat. Rejects if the
 * slot is unknown, the seat is unoccupied, or the seat is AI (AI is
 * always ready by spec).
 */
export function setReady(
  seats: readonly IMatchSeat[],
  slotId: string,
  ready: boolean,
): IMatchSeat[] {
  const seat = requireSeat(seats, slotId);
  switch (seat.kind) {
    case 'human':
      break;
    case 'ai':
      throw new LobbyStateError(`Slot ${slotId} is an AI slot — always ready`);
    case 'spectator':
      throw new LobbyStateError(
        `Slot ${slotId} is a spectator slot — cannot set ready`,
      );
    default: {
      const unreachable: never = seat.kind;
      throw new LobbyStateError(`Unknown seat kind: ${String(unreachable)}`);
    }
  }
  if (!seat.occupant) {
    throw new LobbyStateError(`Slot ${slotId} is empty — cannot set ready`);
  }
  return replaceSeat(seats, { ...seat, ready });
}

// canLaunch

/**
 * Readiness gate: every *playing* seat must be either AI (always ready)
 * or a human seat with an occupant who has set `ready: true`. Empty
 * human seats block launch.
 *
 * `kind: 'spectator'` seats are
 * excluded from the gate entirely: a spectator never blocks or enables
 * launch. At least one playing seat must be human: only a player can
 * advance a phase, so a battle between computer seats would never move.
 */
export function canLaunch(seats: readonly IMatchSeat[]): boolean {
  const playing = seats.filter((s) => s.kind !== 'spectator');
  if (!playing.some((s) => s.kind === 'human')) return false;
  return playing.every((s) => {
    switch (s.kind) {
      case 'ai':
        return true;
      case 'human':
        return s.occupant !== null && s.ready;
      case 'spectator':
        return true;
      default: {
        const unreachable: never = s.kind;
        throw new LobbyStateError(`Unknown seat kind: ${String(unreachable)}`);
      }
    }
  });
}
