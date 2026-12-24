/**
 * The hosted lobby: who sits where, what is still missing, one next step.
 * Pure: the page owns the connection, the header and what leaving does.
 */
import { Fragment } from 'react';

import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { ILobbyUpdated } from '@/types/multiplayer/Protocol';
import type { IIntentPayload } from '@/types/multiplayer/Protocol';

import { Button } from '@/components/ui';
import {
  canLaunch,
  reassignSeat,
} from '@/lib/multiplayer/server/lobby/lobbyStateMachine';
import { battleSidesOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { isPlayingSeat } from '@/types/multiplayer/Lobby';

import { SeatRow } from './SeatRow';
import { teamSize } from './teamSize';

export interface ILobbyPanelProps {
  readonly lobbyState: ILobbyUpdated;
  readonly myPlayerId: string;
  readonly onIntent: (intent: IIntentPayload) => void;
  /** A guest leaves: gives up the seat and goes back. */
  readonly onLeave: () => void;
  /** The connection is down: every control is off, so no step is named. */
  readonly offline?: boolean;
}

/**
 * Group seats by side (`Alpha`, `Bravo`, ...). Stable order — relies on
 * the array order returned by the server which itself comes from
 * `defaultSeats` / mutations through the lobby state machine. Keeps the
 * UI deterministic across renders.
 */
function groupSeatsBySide(
  seats: readonly IMatchSeat[],
): Map<string, IMatchSeat[]> {
  const map = new Map<string, IMatchSeat[]>();
  for (const seat of seats) {
    const list = map.get(seat.side);
    if (list) {
      list.push(seat);
    } else {
      map.set(seat.side, [seat]);
    }
  }
  // Sort each side's seats by seatNumber so the UI is predictable even
  // if the server reordered them. Using `forEach` here instead of a
  // `for-of map.values()` keeps the build target compatible without
  // requiring downlevelIteration.
  map.forEach((list: IMatchSeat[]) => {
    list.sort((a, b) => a.seatNumber - b.seatNumber);
  });
  return map;
}

/**
 * The other seats the lobby state machine would move this seat's player
 * into; none when the seat holds no player.
 */
function moveTargetsFor(
  seats: readonly IMatchSeat[],
  from: IMatchSeat,
): IMatchSeat[] {
  return seats.filter((to) => {
    if (to.slotId === from.slotId) return false;
    try {
      reassignSeat(seats, from.slotId, to.side, to.seatNumber);
      return true;
    } catch {
      return false;
    }
  });
}

/** The colours and shapes the two sides have on the battle map. */
const SIDE_LOOK = {
  player: {
    edge: 'border-t-tactical-allied',
    mark: 'bg-tactical-allied rounded-full',
  },
  opponent: {
    edge: 'border-t-tactical-opposing',
    mark: 'bg-tactical-opposing rotate-45',
  },
} as const;

const NAMES = new Intl.ListFormat('en', { type: 'conjunction' });

/** "Bravo", "Bravo 2" or "the open seats": the seats nobody has taken. */
function openSeatsText(
  open: readonly IMatchSeat[],
  sides: ReadonlyMap<string, readonly IMatchSeat[]>,
): string {
  const [seat] = open;
  if (open.length !== 1 || !seat) return 'the open seats';
  return (sides.get(seat.side)?.length ?? 0) > 1
    ? `${seat.side} ${seat.seatNumber}`
    : seat.side;
}

/**
 * The one line beside the buttons: what the caller has to do first, else whom
 * everybody waits for.
 */
function nextStep(
  { seats, hostPlayerId }: ILobbyUpdated,
  sides: ReadonlyMap<string, readonly IMatchSeat[]>,
  myPlayerId: string,
): string {
  const isHost = hostPlayerId === myPlayerId;
  const people = seats.filter((seat) => seat.kind === 'human');
  const open = people.filter((seat) => !seat.occupant);
  const mine = people.find((seat) => seat.occupant?.playerId === myPlayerId);
  if (people.length === 0)
    return isHost
      ? 'Remove one AI. At least one player must take part.'
      : 'Every seat is taken.';

  const todo: string[] = [];
  if (mine && !mine.ready) todo.push('press Ready');
  if (isHost && open.length > 0)
    todo.push(`fill ${openSeatsText(open, sides)}`);
  if (!isHost && !mine)
    return open.length > 0 ? 'Take an open seat.' : 'Every seat is taken.';

  const text: string[] = [];
  if (todo.length > 0) {
    const sentence = todo.join(' and ');
    text.push(`${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`);
  }
  const unready = people.flatMap(({ occupant, ready }) =>
    occupant && !ready && occupant.playerId !== myPlayerId
      ? [occupant.displayName]
      : [],
  );
  if (unready.length > 0)
    text.push(`Waiting for ${NAMES.format(unready)} to get ready.`);
  if (!isHost && open.length > 0)
    text.push(`Waiting for somebody to fill ${openSeatsText(open, sides)}.`);
  if (text.length > 0) return text.join(' ');
  if (isHost) return 'Everybody is ready.';
  const host = people.find((seat) => seat.occupant?.playerId === hostPlayerId);
  return `Waiting for ${host?.occupant?.displayName ?? 'the host'} to launch.`;
}

/**
 * The bar with the next step, the same for host and guest: the quiet way out,
 * what is missing, then Ready and, for the host, Launch Match last. On a phone
 * it stands on the app's navigation from edge to edge; its own colour goes on
 * below it, so no seat shows in between. On a wide screen it is a card that
 * sticks to the bottom when a full lobby scrolls.
 */
function ActionBar({
  lobbyState,
  myPlayerId,
  onIntent,
  onLeave,
  message,
}: ILobbyPanelProps & { readonly message: string }): React.ReactElement {
  const { seats, hostPlayerId } = lobbyState;
  const isHost = hostPlayerId === myPlayerId;
  const mine = seats.find((seat) => seat.occupant?.playerId === myPlayerId);
  const wide = 'flex-1 sm:flex-none';
  return (
    <div
      data-testid="lobby-actions"
      data-menu-avoid
      className="border-border-theme bg-surface-base sticky bottom-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 border-t p-2 after:absolute after:inset-x-0 after:top-full after:h-6 after:bg-inherit max-md:-mx-4 max-md:mt-auto max-md:px-4 sm:flex-nowrap md:bottom-4 md:rounded-lg md:border md:shadow-lg md:after:hidden"
    >
      {/* The host only frees the seat; the lobby menu ends the lobby. */}
      {isHost ? (
        mine && (
          <Button
            variant="ghost"
            className="shrink-0"
            onClick={() => onIntent({ kind: 'LeaveSeat', slotId: mine.slotId })}
          >
            Leave Seat
          </Button>
        )
      ) : (
        <Button variant="ghost" className="shrink-0" onClick={onLeave}>
          Leave Lobby
        </Button>
      )}
      <p
        id="lobby-next-step"
        role="status"
        className="text-text-theme-primary min-w-0 flex-1 basis-0 text-sm [overflow-wrap:anywhere] sm:text-right"
      >
        {message}
      </p>
      {(mine || isHost) && (
        <div className="flex w-full gap-2 sm:w-auto sm:shrink-0">
          {mine && (
            <Button
              variant={mine.ready ? 'secondary' : 'primary'}
              className={wide}
              onClick={() =>
                onIntent({
                  kind: 'SetReady',
                  slotId: mine.slotId,
                  ready: !mine.ready,
                })
              }
            >
              {mine.ready ? 'Cancel Ready' : 'Ready'}
            </Button>
          )}
          {isHost && (
            <Button
              variant="primary"
              disabled={!canLaunch(seats)}
              className={wide}
              aria-describedby="lobby-next-step"
              onClick={() => onIntent({ kind: 'LaunchMatch' })}
            >
              Launch Match
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** The match everybody is about to play, in one line above the seats. */
function MatchSummary({ seats, match }: ILobbyUpdated): React.ReactElement {
  const playing = seats.filter(isPlayingSeat);
  const filled = playing.filter((seat) => seat.kind === 'ai' || seat.occupant);
  const facts = [
    teamSize(seats),
    `${filled.length} of ${playing.length} Seats Filled`,
    ...(match
      ? [
          `Map Radius ${match.mapRadius} Hexes`,
          match.goal,
          `Quirks ${match.quirks ? 'On' : 'Off'}`,
        ]
      : []),
  ];
  return (
    // Balanced lines: a narrow screen must not leave one fact on its own.
    <p
      data-testid="match-setup"
      className="text-text-theme-primary text-sm text-balance"
    >
      {facts.map((fact, index) => (
        <Fragment key={fact}>
          {index > 0 && ' '}
          <span className="whitespace-nowrap">
            {fact}
            {index < facts.length - 1 && ' ·'}
          </span>
        </Fragment>
      ))}
    </p>
  );
}

export function LobbyPanel(props: ILobbyPanelProps): React.ReactElement {
  const { lobbyState, myPlayerId, onIntent } = props;
  const { hostPlayerId, match } = lobbyState;
  // Spectators watch; they hold no seat of the battle.
  const seats = lobbyState.seats.filter(isPlayingSeat);
  const isHost = hostPlayerId === myPlayerId;
  const hasSeat = lobbyState.seats.some(
    (seat) => seat.occupant?.playerId === myPlayerId,
  );
  const grouped = groupSeatsBySide(seats);
  const battleSides = battleSidesOfSeats(seats);

  return (
    <div className="flex flex-1 flex-col gap-4">
      <MatchSummary {...lobbyState} />
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from(grouped.entries()).map(([side, sideSeats]) => {
          const look = SIDE_LOOK[battleSides.get(side) ?? 'player'];
          return (
            <section
              key={side}
              aria-label={side}
              className={`border-border-theme bg-surface-base min-w-0 rounded-lg border border-t-2 ${look.edge}`}
            >
              <h2 className="border-border-theme-subtle text-text-theme-primary flex items-center gap-2 border-b px-4 py-2 text-base font-semibold">
                <span aria-hidden="true" className={`size-2.5 ${look.mark}`} />
                {side}
              </h2>
              <ul className="divide-border-theme-subtle divide-y">
                {sideSeats.map((seat) => (
                  <SeatRow
                    key={seat.slotId}
                    seat={seat}
                    units={match?.units[seat.slotId] ?? []}
                    numbered={sideSeats.length > 1}
                    isOwn={seat.occupant?.playerId === myPlayerId}
                    isHostSeat={seat.occupant?.playerId === hostPlayerId}
                    canOccupy={!hasSeat}
                    canHostManage={isHost}
                    moveTargets={isHost ? moveTargetsFor(seats, seat) : []}
                    onMove={(target) =>
                      onIntent({
                        kind: 'ReassignSeat',
                        slotId: seat.slotId,
                        toSide: target.side,
                        toSeat: target.seatNumber,
                      })
                    }
                    onOccupy={() =>
                      onIntent({ kind: 'OccupySeat', slotId: seat.slotId })
                    }
                    onSetAi={() =>
                      onIntent({ kind: 'SetAiSlot', slotId: seat.slotId })
                    }
                    onSetHuman={() =>
                      onIntent({ kind: 'SetHumanSlot', slotId: seat.slotId })
                    }
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <ActionBar
        {...props}
        message={props.offline ? '' : nextStep(lobbyState, grouped, myPlayerId)}
      />
    </div>
  );
}
