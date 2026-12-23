/**
 * Spectator seat tests — `add-matchmaking-and-spectator` (M3).
 *
 * Covers the `spectator` seat kind (design D4): a spectator seat owns
 * no game units, is excluded from the readiness gate, and does not
 * count toward a layout's player-seat budget.
 *
 * @spec openspec/changes/add-matchmaking-and-spectator/specs/multiplayer-server/spec.md
 */

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IPlayerRef } from '@/types/multiplayer/Player';

import {
  canLaunch,
  occupySeat,
  setReady,
} from '@/lib/multiplayer/server/lobby/lobbyStateMachine';
import {
  addSpectatorSeat,
  findSpectatorSeat,
  isSpectatorPlayer,
  holdsAutoReleasableSpectatorSeat,
  isAutoReleasableSpectatorSeat,
  isSpectatorSeat,
  MAX_SPECTATORS_PER_MATCH,
  removeSpectatorSeat,
  spectatorSeats,
  SpectatorSeatError,
} from '@/lib/multiplayer/server/lobby/spectatorSeats';
import {
  defaultSeats,
  isPlayingSeat,
  playingSeatCount,
  SPECTATOR_SIDE,
} from '@/types/multiplayer/Lobby';

const ALICE: IPlayerRef = { playerId: 'pid_alice', displayName: 'Alice' };
const BOB: IPlayerRef = { playerId: 'pid_bob', displayName: 'Bob' };
const WATCHER: IPlayerRef = { playerId: 'pid_watcher', displayName: 'Watcher' };

/** A `1v1` lobby with both human seats occupied + ready. */
function readyOneVOne() {
  let seats = defaultSeats('1v1');
  seats = occupySeat(seats, 'alpha-1', ALICE);
  seats = occupySeat(seats, 'bravo-1', BOB);
  seats = setReady(seats, 'alpha-1', true);
  seats = setReady(seats, 'bravo-1', true);
  return seats;
}

describe('addSpectatorSeat', () => {
  it('reuses a vacant middle slot without duplicating a surviving slot', () => {
    let seats = defaultSeats('1v1');
    for (let i = 0; i < MAX_SPECTATORS_PER_MATCH; i += 1) {
      seats = addSpectatorSeat(seats, {
        playerId: `watch-${i}`,
        displayName: `Watch ${i}`,
      });
    }
    seats = removeSpectatorSeat(seats, 'watch-4');
    seats = addSpectatorSeat(seats, WATCHER);
    expect(spectatorSeats(seats)).toHaveLength(MAX_SPECTATORS_PER_MATCH);
    expect(findSpectatorSeat(seats, WATCHER.playerId)?.slotId).toBe(
      'spectator-5',
    );
    expect(new Set(seats.map((seat) => seat.slotId)).size).toBe(seats.length);
  });
  it('appends a spectator seat that owns no playing slot', () => {
    const seats = addSpectatorSeat(defaultSeats('1v1'), WATCHER);
    const seat = findSpectatorSeat(seats, WATCHER.playerId);
    expect(seat).not.toBeNull();
    expect(seat?.kind).toBe('spectator');
    expect(seat?.side).toBe(SPECTATOR_SIDE);
    expect(seat?.occupant).toEqual(WATCHER);
    expect(isPlayingSeat(seat!)).toBe(false);
  });

  it('1-indexes spectator slot ids', () => {
    let seats = defaultSeats('1v1');
    seats = addSpectatorSeat(seats, WATCHER);
    seats = addSpectatorSeat(seats, {
      playerId: 'pid_w2',
      displayName: 'W2',
    });
    expect(spectatorSeats(seats).map((s) => s.slotId)).toEqual([
      'spectator-1',
      'spectator-2',
    ]);
  });

  it('is idempotent for a player already spectating', () => {
    let seats = addSpectatorSeat(defaultSeats('1v1'), WATCHER);
    seats = addSpectatorSeat(seats, WATCHER);
    expect(spectatorSeats(seats)).toHaveLength(1);
  });

  it('rejects a player who occupies a playing seat', () => {
    const seats = occupySeat(defaultSeats('1v1'), 'alpha-1', ALICE);
    expect(() => addSpectatorSeat(seats, ALICE)).toThrow(SpectatorSeatError);
  });

  it('rejects past the spectator cap', () => {
    let seats = defaultSeats('1v1');
    for (let i = 0; i < MAX_SPECTATORS_PER_MATCH; i += 1) {
      seats = addSpectatorSeat(seats, {
        playerId: `pid_s${i}`,
        displayName: `S${i}`,
      });
    }
    expect(spectatorSeats(seats)).toHaveLength(MAX_SPECTATORS_PER_MATCH);
    expect(() =>
      addSpectatorSeat(seats, { playerId: 'pid_over', displayName: 'Over' }),
    ).toThrow(SpectatorSeatError);
  });
});

describe('removeSpectatorSeat', () => {
  it('drops the spectator seat for a player', () => {
    let seats = addSpectatorSeat(defaultSeats('1v1'), WATCHER);
    seats = removeSpectatorSeat(seats, WATCHER.playerId);
    expect(findSpectatorSeat(seats, WATCHER.playerId)).toBeNull();
  });

  it('is a no-op for a non-spectating player', () => {
    const seats = defaultSeats('1v1');
    expect(removeSpectatorSeat(seats, 'pid_nobody')).toHaveLength(seats.length);
  });
});

describe('spectator classification', () => {
  it('isSpectatorPlayer is true for a seated spectator', () => {
    const seats = addSpectatorSeat(defaultSeats('1v1'), WATCHER);
    expect(isSpectatorPlayer(seats, WATCHER.playerId)).toBe(true);
  });

  it('isSpectatorPlayer is false for a playing occupant', () => {
    const seats = addSpectatorSeat(
      occupySeat(defaultSeats('1v1'), 'alpha-1', ALICE),
      WATCHER,
    );
    expect(isSpectatorPlayer(seats, ALICE.playerId)).toBe(false);
  });

  it('isSpectatorSeat distinguishes seat kinds', () => {
    const seats = addSpectatorSeat(defaultSeats('1v1'), WATCHER);
    expect(seats.filter(isSpectatorSeat)).toHaveLength(1);
    expect(seats.filter((s) => !isSpectatorSeat(s))).toHaveLength(2);
  });
});

describe('which spectator seats automatic cleanup may release', () => {
  /** A 1v1 with Alice/Bob playing, the host in a spectator seat and a viewer. */
  function gmMatch(
    status: IMatchMeta['status'] = 'active',
    hostPlayerId = 'pid_gm',
  ) {
    let seats = readyOneVOne();
    seats = addSpectatorSeat(seats, { playerId: 'pid_gm', displayName: 'GM' });
    seats = addSpectatorSeat(seats, WATCHER);
    return { hostPlayerId, status, seats };
  }

  it('releases a viewer', () => {
    expect(holdsAutoReleasableSpectatorSeat(gmMatch(), WATCHER.playerId)).toBe(
      true,
    );
  });

  it.each(['lobby', 'active'] as const)(
    "keeps the host's own spectator seat while the match is %s",
    (status) => {
      const match = gmMatch(status);
      expect(holdsAutoReleasableSpectatorSeat(match, 'pid_gm')).toBe(false);
      const seat = match.seats.find((s) => s.occupant?.playerId === 'pid_gm');
      expect(seat && isAutoReleasableSpectatorSeat(seat, match)).toBe(false);
    },
  );

  it("releases the GM's seat like any other once the match is completed", () => {
    const match = gmMatch('completed');
    expect(holdsAutoReleasableSpectatorSeat(match, 'pid_gm')).toBe(true);
    expect(holdsAutoReleasableSpectatorSeat(match, WATCHER.playerId)).toBe(
      true,
    );
  });

  it('follows the host, not the seat: a former host is an ordinary spectator', () => {
    expect(
      holdsAutoReleasableSpectatorSeat(
        gmMatch('active', 'pid_other'),
        'pid_gm',
      ),
    ).toBe(true);
  });

  it('is false for playing occupants and strangers', () => {
    const match = gmMatch();
    expect(holdsAutoReleasableSpectatorSeat(match, ALICE.playerId)).toBe(false);
    expect(holdsAutoReleasableSpectatorSeat(match, 'pid_nobody')).toBe(false);
  });

  it('classifies seats, not players: an empty spectator seat is releasable', () => {
    const match = gmMatch();
    const empty = spectatorSeats(match.seats)[0];
    expect(
      isAutoReleasableSpectatorSeat({ ...empty, occupant: null }, match),
    ).toBe(true);
  });

  it('is not consulted by deliberate removal: removeSpectatorSeat still removes the GM seat', () => {
    // The exemption lives only in the automatic-cleanup predicate above, so a
    // deliberate removal of the host's own spectator seat is unchanged.
    const match = gmMatch();
    expect(
      removeSpectatorSeat(match.seats, 'pid_gm').some(
        (seat) => seat.occupant?.playerId === 'pid_gm',
      ),
    ).toBe(false);
  });
});

describe('canLaunch with spectator seats — design D4', () => {
  it('launches with exactly its human seats ready, ignoring spectators', () => {
    // Scenario: Spectator seat does not block launch.
    let seats = readyOneVOne();
    seats = addSpectatorSeat(seats, WATCHER);
    expect(canLaunch(seats)).toBe(true);
  });

  it('an empty human seat still blocks launch even with a spectator', () => {
    let seats = occupySeat(defaultSeats('1v1'), 'alpha-1', ALICE);
    seats = setReady(seats, 'alpha-1', true);
    seats = addSpectatorSeat(seats, WATCHER);
    // bravo-1 is still empty — the spectator does not paper over it.
    expect(canLaunch(seats)).toBe(false);
  });

  it('a roster of spectators alone cannot launch', () => {
    const seats = addSpectatorSeat([], WATCHER);
    expect(canLaunch(seats)).toBe(false);
  });
});

describe('player-seat budget — design D4', () => {
  it('a 1v1 with a spectator still has exactly two playing seats', () => {
    // Scenario: Spectator does not consume a player slot.
    let seats = readyOneVOne();
    seats = addSpectatorSeat(seats, WATCHER);
    expect(playingSeatCount(seats)).toBe(2);
    expect(seats.filter((s) => s.kind === 'human')).toHaveLength(2);
    expect(seats.filter((s) => s.kind === 'spectator')).toHaveLength(1);
  });
});
