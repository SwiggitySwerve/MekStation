import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { IPlayerRef } from '@/types/multiplayer/Player';

import {
  canLaunch,
  leaveSeat,
  LobbyStateError,
  occupySeat,
  reassignSeat,
  setAiSlot,
  setHumanSlot,
  setReady,
} from '@/lib/multiplayer/server/lobby/lobbyStateMachine';
import {
  addSpectatorSeat,
  removeSpectatorSeat,
  SpectatorSeatError,
} from '@/lib/multiplayer/server/lobby/spectatorSeats';
import {
  formatModelCheckFailure,
  verifyStateMachine,
} from '@/test-utils/stateMachineModelChecker';
import { defaultSeats, isPlayingSeat } from '@/types/multiplayer/Lobby';

const ALICE: IPlayerRef = { playerId: 'p1', displayName: 'Alice' };
const BOB: IPlayerRef = { playerId: 'p2', displayName: 'Bob' };
const PLAYERS: readonly IPlayerRef[] = [ALICE, BOB];
const PLAYING_SLOTS = ['alpha-1', 'bravo-1'] as const;
const ALL_SLOTS = ['alpha-1', 'bravo-1', 'spectator-1'] as const;

type LobbyAction =
  | {
      readonly type: 'occupy';
      readonly slotId: string;
      readonly player: IPlayerRef;
    }
  | {
      readonly type: 'leave';
      readonly slotId: string;
      readonly playerId: string;
    }
  | {
      readonly type: 'reassign';
      readonly fromSlotId: string;
      readonly toSide: 'Alpha' | 'Bravo';
      readonly toSeat: 1;
    }
  | { readonly type: 'setAi'; readonly slotId: string }
  | { readonly type: 'setHuman'; readonly slotId: string }
  | {
      readonly type: 'setReady';
      readonly slotId: string;
      readonly ready: boolean;
    }
  | { readonly type: 'addSpectator'; readonly player: IPlayerRef }
  | { readonly type: 'removeSpectator'; readonly playerId: string };

const ACTIONS: readonly LobbyAction[] = [
  ...ALL_SLOTS.flatMap((slotId) =>
    PLAYERS.map((player): LobbyAction => ({ type: 'occupy', slotId, player })),
  ),
  ...ALL_SLOTS.flatMap((slotId) =>
    PLAYERS.map(
      (player): LobbyAction => ({
        type: 'leave',
        slotId,
        playerId: player.playerId,
      }),
    ),
  ),
  ...ALL_SLOTS.flatMap((fromSlotId) =>
    (['Alpha', 'Bravo'] as const).map(
      (toSide): LobbyAction => ({
        type: 'reassign',
        fromSlotId,
        toSide,
        toSeat: 1,
      }),
    ),
  ),
  ...ALL_SLOTS.map((slotId): LobbyAction => ({ type: 'setAi', slotId })),
  ...ALL_SLOTS.map((slotId): LobbyAction => ({ type: 'setHuman', slotId })),
  ...ALL_SLOTS.flatMap((slotId) => [
    { type: 'setReady' as const, slotId, ready: true },
    { type: 'setReady' as const, slotId, ready: false },
  ]),
  ...PLAYERS.map((player): LobbyAction => ({ type: 'addSpectator', player })),
  ...PLAYERS.map(
    (player): LobbyAction => ({
      type: 'removeSpectator',
      playerId: player.playerId,
    }),
  ),
];

function formatAction(a: LobbyAction): string {
  switch (a.type) {
    case 'occupy':
      return `occupy(${a.slotId},${a.player.playerId})`;
    case 'leave':
      return `leave(${a.slotId},${a.playerId})`;
    case 'reassign':
      return `reassign(${a.fromSlotId}->${a.toSide}-${a.toSeat})`;
    case 'setAi':
      return `setAi(${a.slotId})`;
    case 'setHuman':
      return `setHuman(${a.slotId})`;
    case 'setReady':
      return `setReady(${a.slotId},${a.ready})`;
    case 'addSpectator':
      return `addSpectator(${a.player.playerId})`;
    case 'removeSpectator':
      return `removeSpectator(${a.playerId})`;
  }
}

function stepLobby(
  seats: readonly IMatchSeat[],
  action: LobbyAction,
): readonly IMatchSeat[] | null {
  try {
    switch (action.type) {
      case 'occupy':
        return occupySeat(seats, action.slotId, action.player);
      case 'leave':
        return leaveSeat(seats, action.slotId, action.playerId);
      case 'reassign':
        return reassignSeat(
          seats,
          action.fromSlotId,
          action.toSide,
          action.toSeat,
        );
      case 'setAi':
        return setAiSlot(seats, action.slotId);
      case 'setHuman':
        return setHumanSlot(seats, action.slotId);
      case 'setReady':
        return setReady(seats, action.slotId, action.ready);
      case 'addSpectator':
        return addSpectatorSeat(seats, action.player);
      case 'removeSpectator':
        return removeSpectatorSeat(seats, action.playerId);
    }
  } catch (err) {
    if (err instanceof LobbyStateError || err instanceof SpectatorSeatError) {
      return null;
    }
    throw err;
  }
}

function seatsKey(seats: readonly IMatchSeat[]): string {
  return seats
    .map(
      (s) =>
        `${s.slotId}:${s.kind}:${s.occupant?.playerId ?? '_'}:${s.ready ? 'R' : 'U'}:${s.aiProfile ?? ''}`,
    )
    .join(';');
}

describe('lobbyStateMachine + spectatorSeats exhaustive BFS model check', () => {
  it('proves seat uniqueness, readiness, AI/human/spectator integrity across 100% of reachable states', () => {
    const result = verifyStateMachine<readonly IMatchSeat[], LobbyAction>({
      initialState: defaultSeats('1v1'),
      actions: ACTIONS,
      step: stepLobby,
      stateKey: seatsKey,
      invariants: [
        {
          name: 'unique-slot-ids',
          check: (seats) =>
            new Set(seats.map((s) => s.slotId)).size === seats.length,
        },
        {
          name: 'no-double-occupancy-across-all-seats',
          check: (seats) => {
            const occupied = seats
              .map((s) => s.occupant?.playerId)
              .filter((id): id is string => id !== undefined);
            return new Set(occupied).size === occupied.length;
          },
        },
        {
          name: 'ai-seat-unoccupied-ready-with-profile',
          check: (seats) =>
            seats.every(
              (s) =>
                s.kind !== 'ai' ||
                (s.occupant === null &&
                  s.ready &&
                  typeof s.aiProfile === 'string'),
            ),
        },
        {
          name: 'empty-human-seat-never-ready-and-no-aiProfile',
          check: (seats) =>
            seats.every(
              (s) =>
                s.kind !== 'human' ||
                (s.aiProfile === undefined &&
                  (s.occupant !== null || !s.ready)),
            ),
        },
        {
          name: 'spectator-seat-always-occupied-and-ready',
          check: (seats) =>
            seats.every(
              (s) => s.kind !== 'spectator' || (s.occupant !== null && s.ready),
            ),
          describeFailure: (seats) =>
            `corrupt spectator seat in ${seatsKey(seats)}`,
        },
        {
          name: 'playing-slot-budget-preserved',
          check: (seats) =>
            seats.filter(isPlayingSeat).length === PLAYING_SLOTS.length,
        },
        {
          name: 'canLaunch-exact-predicate',
          check: (seats) => {
            const playing = seats.filter(isPlayingSeat);
            const expected =
              playing.some((s) => s.kind === 'human') &&
              playing.every(
                (s) => s.kind === 'ai' || (s.occupant !== null && s.ready),
              );
            return canLaunch(seats) === expected;
          },
        },
      ],
      transitionInvariants: [
        {
          name: 'spectator-never-mutated-by-leave-or-reassign',
          check: (from, action) => {
            if (action.type !== 'leave' && action.type !== 'reassign') {
              return true;
            }
            const slotId =
              action.type === 'leave' ? action.slotId : action.fromSlotId;
            const seat = from.find((s) => s.slotId === slotId);
            return seat?.kind !== 'spectator';
          },
          describeFailure: (_from, action) =>
            `${formatAction(action)} mutated a spectator seat`,
        },
      ],
      checkDeadlocks: true,
      maxStates: 20_000,
    });

    if (!result.proved) {
      throw new Error(formatModelCheckFailure(result, formatAction));
    }
    expect(result.proved).toBe(true);
    expect(result.statesExplored).toBeGreaterThan(50);
  });
});
