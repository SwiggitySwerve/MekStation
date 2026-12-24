/**
 * The hosted lobby: who sits where, what is still missing, one next step.
 * Pure: the page owns the connection, the header and what leaving does.
 */
import { useState } from 'react';

import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { ILobbyUpdated } from '@/types/multiplayer/Protocol';
import type { IIntentPayload } from '@/types/multiplayer/Protocol';

import { Button, ConfirmDialog } from '@/components/ui';
import {
  canLaunch,
  reassignSeat,
} from '@/lib/multiplayer/server/lobby/lobbyStateMachine';

import { SeatRow } from './SeatRow';

export interface ILobbyPanelProps {
  readonly lobbyState: ILobbyUpdated;
  readonly myPlayerId: string;
  readonly onIntent: (intent: IIntentPayload) => void;
  /** A guest leaves: gives up the seat and goes back. */
  readonly onLeave: () => void;
  /** The host ends the lobby for everybody. Rejects with the reason. */
  readonly onCloseLobby: () => Promise<void>;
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

const NAMES = new Intl.ListFormat('en', { type: 'conjunction' });

/** What still keeps the match from starting: the caller first, then others. */
function missingFor(
  sides: ReadonlyMap<string, readonly IMatchSeat[]>,
  myPlayerId: string,
): string {
  const people = Array.from(sides.values())
    .flat()
    .filter((seat) => seat.kind === 'human');
  if (people.length === 0) return 'At least one player must take a seat';

  const missing: string[] = [];
  const unready = people.flatMap(({ occupant, ready }) =>
    occupant && !ready ? [occupant] : [],
  );
  const others = unready.filter((who) => who.playerId !== myPlayerId);
  if (others.length < unready.length) missing.push('You are not ready');
  if (others.length > 0)
    missing.push(
      `${NAMES.format(others.map((who) => who.displayName))} ${others.length > 1 ? 'are' : 'is'} not ready`,
    );
  const [empty, ...moreEmpty] = people.filter((seat) => !seat.occupant);
  if (moreEmpty.length > 0)
    missing.push(`${moreEmpty.length + 1} seats are empty`);
  else if (empty)
    missing.push(
      (sides.get(empty.side)?.length ?? 0) > 1
        ? `${empty.side} seat ${empty.seatNumber} is empty`
        : `${empty.side} is empty`,
    );
  return missing.join(' · ');
}

/** Asks the host before the lobby closes for everybody. */
function CloseLobby({
  onCloseLobby,
}: Pick<ILobbyPanelProps, 'onCloseLobby'>): React.ReactElement {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await onCloseLobby();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not close the lobby');
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        variant="danger"
        className="shrink-0"
        onClick={() => setAsking(true)}
      >
        Close Lobby
      </Button>
      <ConfirmDialog
        isOpen={asking}
        title="Close Lobby?"
        confirmLabel="Close Lobby"
        onConfirm={() => void close()}
        onCancel={() => setAsking(false)}
        busy={busy}
        error={error}
      >
        Everybody leaves and the room code stops working. No battle is recorded.
      </ConfirmDialog>
    </>
  );
}

export function LobbyPanel(props: ILobbyPanelProps): React.ReactElement {
  const { lobbyState, myPlayerId, onIntent } = props;
  const { seats, hostPlayerId } = lobbyState;
  const isHost = hostPlayerId === myPlayerId;
  const hasSeat = seats.some((s) => s.occupant?.playerId === myPlayerId);
  const launchReady = canLaunch(seats);
  const grouped = groupSeatsBySide(seats);
  const missing = missingFor(grouped, myPlayerId);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from(grouped.entries()).map(([side, sideSeats]) => (
          <section
            key={side}
            aria-label={side}
            className="border-border-theme bg-surface-base min-w-0 rounded-lg border"
          >
            <h2 className="border-border-theme-subtle text-text-theme-primary border-b px-4 py-2 text-sm font-semibold">
              {side}
            </h2>
            <div className="divide-border-theme-subtle divide-y">
              {sideSeats.map((seat) => (
                <SeatRow
                  key={seat.slotId}
                  seat={seat}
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
                  onLeave={() =>
                    onIntent({ kind: 'LeaveSeat', slotId: seat.slotId })
                  }
                  onToggleReady={(ready) =>
                    onIntent({ kind: 'SetReady', slotId: seat.slotId, ready })
                  }
                  onSetAi={() =>
                    onIntent({ kind: 'SetAiSlot', slotId: seat.slotId })
                  }
                  onSetHuman={() =>
                    onIntent({ kind: 'SetHumanSlot', slotId: seat.slotId })
                  }
                />
              ))}
            </div>
          </section>
        ))}
      </div>

      <div className="flex flex-col-reverse items-start justify-between gap-3 sm:flex-row sm:items-center">
        {isHost ? (
          <CloseLobby onCloseLobby={props.onCloseLobby} />
        ) : (
          <Button variant="ghost" onClick={props.onLeave}>
            Leave
          </Button>
        )}
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:gap-4">
          <p
            id="lobby-missing"
            role="status"
            className="text-text-theme-secondary text-sm"
          >
            {missing ||
              (isHost
                ? 'Everybody is ready'
                : 'Waiting for the host to launch')}
          </p>
          {isHost && (
            <Button
              variant="primary"
              disabled={!launchReady}
              className="shrink-0"
              aria-describedby="lobby-missing"
              onClick={() => onIntent({ kind: 'LaunchMatch' })}
            >
              Launch Match
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
