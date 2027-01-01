/**
 * The hosted lobby: who sits where, what is still missing, one next step.
 * With hidden information each player also chooses their unit here.
 * The page owns the connection, the header and what leaving does.
 */

import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { ILobbyUpdated } from '@/types/multiplayer/Protocol';
import type { IIntentPayload, IOwnPicks } from '@/types/multiplayer/Protocol';

import { BattleViewer } from '@/components/gameplay/battleSidesContext';
import { DeploymentZonePreview } from '@/components/gameplay/DeploymentZonePreview';
import { Button } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import { playerLabel } from '@/lib/multiplayer/playerLabel';
import {
  canLaunch,
  occupySeat,
  reassignSeat,
} from '@/lib/multiplayer/server/lobby/lobbyStateMachine';
import { battleSidesOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { localSidesFromSeats } from '@/lib/multiplayer/turnOwnership';
import { TerrainPreset } from '@/types/encounter';
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { isPlayingSeat } from '@/types/multiplayer/Lobby';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import { LobbyNetwork } from './LobbyMenu';
import { MatchActionBar } from './MatchActionBar';
import { MatchRoles, MatchSummary, resultAuthority } from './MatchRoles';
import { SeatRow } from './SeatRow';
import { SidePanel } from './SidePanel';
import { useUnitPicks } from './useUnitPicks';

export interface ILobbyPanelProps {
  readonly lobbyState: ILobbyUpdated;
  readonly myPlayerId: string;
  /** The units this player chose here, when the players choose their own. */
  readonly ownPicks?: IOwnPicks | null;
  readonly onIntent: (intent: IIntentPayload) => void;
  /** A guest leaves: gives up the seat and goes back. */
  readonly onLeave: () => void;
  /** The connection is down: every control is off, so no step is named. */
  readonly offline?: boolean;
  readonly sharing?: React.ReactNode;
  readonly pendingRequest?: boolean;
}

/**
 * Group seats by side, each side sorted by seat number whatever order the
 * server sent.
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
  map.forEach((list: IMatchSeat[]) => {
    list.sort((a, b) => a.seatNumber - b.seatNumber);
  });
  return map;
}

/** Whether the lobby state machine takes this change. */
function isAllowed(change: () => unknown): boolean {
  try {
    change();
    return true;
  } catch {
    return false;
  }
}

/**
 * The other seats the lobby state machine would move this seat's player
 * into; none when the seat holds no player.
 */
const moveTargetsFor = (
  seats: readonly IMatchSeat[],
  from: IMatchSeat,
  unitsPerPlayer: number | undefined,
): IMatchSeat[] =>
  seats.filter(
    (to) =>
      to.slotId !== from.slotId &&
      isAllowed(() =>
        reassignSeat(
          seats,
          from.slotId,
          to.side,
          to.seatNumber,
          unitsPerPlayer,
        ),
      ),
  );

/** The caller's seats for which they have to choose a unit first. */
const seatsWithoutUnit = (
  match: ILobbyUpdated['match'],
  own: readonly IMatchSeat[],
  picks: IOwnPicks | null | undefined,
): readonly IMatchSeat[] =>
  match?.choosesUnits ? own.filter(({ slotId }) => !picks?.units[slotId]) : [];

const NAMES = new Intl.ListFormat('en', { type: 'conjunction' });
const EITHER = new Intl.ListFormat('en', { type: 'disjunction' });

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
  { seats, hostPlayerId, match, disconnectedSlots = [] }: ILobbyUpdated,
  sides: ReadonlyMap<string, readonly IMatchSeat[]>,
  myPlayerId: string,
  picks: IOwnPicks | null | undefined,
): string {
  const isHost = hostPlayerId === myPlayerId;
  if (isHost && match?.roles?.launchRefusal) return match.roles.launchRefusal;
  const people = seats.filter((seat) => seat.kind === 'human');
  const open = people.filter((seat) => !seat.occupant);
  const own = people.filter((seat) => seat.occupant?.playerId === myPlayerId);
  const mine = own.find((seat) => !seat.ready) ?? own[0];
  if (people.length === 0)
    return isHost
      ? 'Remove one AI. At least one player must take part.'
      : 'Every seat is taken.';

  const todo: string[] = [];
  const missing = seatsWithoutUnit(match, own, picks).length;
  const promptReady = missing === 0 && mine && !mine.ready;
  if (missing > 0)
    todo.push(
      own.length === 1
        ? 'choose your unit'
        : missing === own.length
          ? `choose your ${missing} units`
          : `choose ${missing} more ${missing === 1 ? 'unit' : 'units'}`,
    );
  else if (promptReady) todo.push('press Ready');
  if (isHost && open.length > 0)
    todo.push(`fill ${openSeatsText(open, sides)}`);
  if (!isHost && !mine)
    return open.length > 0
      ? `Take an open seat on ${EITHER.format(new Set(open.map((seat) => seat.side)))}.`
      : 'Every seat is taken.';

  const text: string[] = [];
  if (todo.length > 0) {
    const sentence = todo.join(' and ');
    text.push(`${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`);
  }
  // One entry for each player, however many seats they hold.
  const others = Array.from(
    new Set(people.flatMap(({ occupant }) => occupant?.playerId ?? [])),
  ).flatMap((playerId) => {
    const held = people.filter((seat) => seat.occupant?.playerId === playerId);
    return playerId === myPlayerId
      ? []
      : [
          {
            name: playerLabel(held[0]?.occupant),
            ready: held.every(({ ready }) => ready),
            lost: held.some(({ slotId }) => disconnectedSlots.includes(slotId)),
          },
        ];
  });
  const names = (list: typeof others) => list.map(({ name }) => name);
  const lost = names(others.filter((other) => other.lost));
  const unready = names(others.filter((other) => !other.lost && !other.ready));
  // Do not promise a return: a player whose device was forgotten or who lost
  // the sign-in comes back as somebody new, and this seat stays taken.
  if (lost.length > 0) {
    text.push(
      `${NAMES.format(lost)} ${lost.length === 1 ? 'is' : 'are'} disconnected.`,
    );
    if (isHost)
      text.push(`Wait or free the ${lost.length === 1 ? 'seat' : 'seats'}.`);
  }
  if (!isHost && open.length > 0)
    text.push(
      `Waiting for ${NAMES.format([...unready, open.length === 1 ? '1 open seat' : `${open.length} open seats`])}.`,
    );
  else if (unready.length > 0)
    text.push(
      promptReady && lost.length === 0
        ? `Waiting for ${NAMES.format(unready)}.`
        : `Waiting for ${NAMES.format(unready)} to get ready.`,
    );
  if (text.length > 0) return text.join(' ');
  if (isHost && !mine && !match?.roles)
    return 'Everybody is ready. You run the battle as game master.';
  if (isHost) return 'Everybody is ready.';
  const host = people.find((seat) => seat.occupant?.playerId === hostPlayerId);
  const launcher = host?.occupant ? playerLabel(host.occupant) : 'the host';
  return `Waiting for ${launcher} to launch.`;
}

/**
 * The bar with the next step, the same for host and guest: the quiet way out,
 * what is missing, then Ready and, for the host, Launch Match last.
 */
function ActionBar({
  lobbyState,
  myPlayerId,
  ownPicks,
  onIntent,
  onLeave,
  message,
  hasAuthority,
  pendingRequest,
}: ILobbyPanelProps & {
  readonly message: string;
  readonly hasAuthority: boolean;
}): React.ReactElement {
  const { seats, hostPlayerId, match, disconnectedSlots = [] } = lobbyState;
  const isHost = hostPlayerId === myPlayerId;
  // Several for a player with several units, and for a host whose friends
  // play at the same computer.
  const own = seats.filter((seat) => seat.occupant?.playerId === myPlayerId);
  const mine = own.find((seat) => !seat.ready) ?? own[0];
  // A game master has no Ready button. Keep Launch beside the status on
  // phones so the sticky bar clears the first seat and its menu.
  const launchOnly = isHost && !mine;
  const wide = 'flex-1 sm:flex-none';
  const blocked = isHost && !!match?.roles?.launchRefusal;
  const opponent =
    blocked &&
    mine &&
    seats.find((seat) => seat.kind === 'ai' && seat.side !== mine.side);
  const missing = seatsWithoutUnit(match, own, ownPicks).length > 0;
  const launchable = canLaunch(seats) && !disconnectedSlots.length && !blocked;
  const guestSeat = !isHost && mine;
  // Keep the result rule in each button's description without repeating it in the bar.
  const description = !hasAuthority
    ? 'lobby-next-step'
    : guestSeat
      ? 'lobby-next-step lobby-result-authority'
      : 'lobby-result-authority lobby-next-step';
  return (
    <MatchActionBar data-testid="lobby-actions">
      {/* The host only frees the seat; the lobby menu ends the lobby. */}
      {isHost ? (
        mine && (
          <Button
            variant="ghost"
            className={blocked ? 'order-2 shrink-0' : 'shrink-0'}
            onClick={() => {
              for (const { slotId } of own)
                onIntent({ kind: 'LeaveSeat', slotId });
            }}
          >
            {own.length > 1 ? 'Leave Seats' : 'Leave Seat'}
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
        className={`text-text-theme-primary min-w-0 text-sm [overflow-wrap:anywhere] ${guestSeat ? 'order-first basis-full font-semibold sm:order-none sm:flex-1 sm:text-right' : blocked ? 'basis-full sm:flex-1' : 'flex-1 basis-0 sm:text-right'}`}
      >
        {message}
      </p>
      {(mine || isHost) && (
        <div
          className={`flex gap-2 sm:w-auto sm:shrink-0 ${blocked ? 'order-3 flex-1 sm:flex-none' : launchOnly ? 'shrink-0' : guestSeat ? wide : 'w-full'}`}
        >
          {mine && !blocked && (
            <Button
              variant={
                pendingRequest || mine.ready || missing
                  ? 'secondary'
                  : 'primary'
              }
              className={wide}
              disabled={missing}
              aria-describedby={description}
              onClick={() => {
                for (const { slotId } of own)
                  onIntent({ kind: 'SetReady', slotId, ready: !mine.ready });
              }}
            >
              {mine.ready ? 'Cancel Ready' : 'Ready'}
            </Button>
          )}
          {isHost && (
            <Button
              variant={launchable && !pendingRequest ? 'primary' : 'secondary'}
              disabled={!launchable}
              className={wide}
              aria-describedby={description}
              onClick={() => onIntent({ kind: 'LaunchMatch' })}
            >
              Launch Match
            </Button>
          )}
          {opponent && (
            <Button
              variant={pendingRequest ? 'secondary' : 'primary'}
              className={wide}
              aria-describedby={description}
              onClick={() =>
                onIntent({ kind: 'SetHumanSlot', slotId: opponent.slotId })
              }
            >
              Remove AI
            </Button>
          )}
        </div>
      )}
    </MatchActionBar>
  );
}

export function LobbyPanel(props: ILobbyPanelProps): React.ReactElement {
  const { lobbyState, myPlayerId, ownPicks = null, onIntent } = props;
  const { hostPlayerId, match } = lobbyState;
  // Spectators watch; they hold no seat of the battle.
  const seats = lobbyState.seats.filter(isPlayingSeat);
  const isHost = hostPlayerId === myPlayerId;
  const ownSeats = seats.filter(
    (seat) => seat.occupant?.playerId === myPlayerId,
  );
  const local = localSidesFromSeats(seats, myPlayerId);
  const grouped = groupSeatsBySide(seats);
  const battleSides = battleSidesOfSeats(seats);
  // A host who plays may not choose for the computer: that is the enemy.
  const chosenByMe =
    ownSeats.length > 0
      ? ownSeats
      : seats.filter((seat) => isHost && seat.kind === 'ai');
  const hostPlays = seats.some(
    (seat) => seat.occupant?.playerId === hostPlayerId,
  );
  const unitPicks = useUnitPicks({
    seats: match?.choosesUnits ? chosenByMe : [],
    battleSideOf: ({ side }) => battleSides.get(side),
    picks: ownPicks,
    blocked: isHost && !!match?.roles?.launchRefusal,
    onIntent,
  });

  // Keep the network control mounted when its pending request moves first.
  const network = <LobbyNetwork key="network">{props.sharing}</LobbyNetwork>;
  const authority = props.offline ? undefined : resultAuthority(match, isHost);
  const setup = (
    <section key="setup" className="flex flex-col gap-2 md:gap-3">
      <h2 className="text-card">
        {match?.roles ? 'Battle Setup and Roles' : 'Battle Setup'}
      </h2>
      <MatchSummary {...lobbyState} authority={authority} />
      <MatchRoles {...lobbyState} myPlayerId={myPlayerId} />
    </section>
  );
  return (
    <BattleViewer.Provider value={local.length === 1 ? local[0] : null}>
      <div className="flex flex-1 flex-col gap-2 md:gap-4">
        {props.pendingRequest ? [network, setup] : [setup, network]}
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from(grouped.entries()).map(([side, sideSeats]) => (
            <SidePanel
              key={side}
              name={side}
              battleSide={battleSides.get(side) ?? GameSide.Player}
            >
              {sideSeats.map((seat) => (
                <SeatRow
                  key={seat.slotId}
                  seat={seat}
                  units={
                    match?.units[seat.slotId] ??
                    (match?.choosesUnits && seat.kind === 'ai' && hostPlays
                      ? ['Unit Drawn at Launch']
                      : [])
                  }
                  controls={unitPicks.controls(seat)}
                  numbered={sideSeats.length > 1}
                  isOwn={seat.occupant?.playerId === myPlayerId}
                  disconnected={lobbyState.disconnectedSlots?.includes(
                    seat.slotId,
                  )}
                  isHostSeat={seat.occupant?.playerId === hostPlayerId}
                  canOccupy={isAllowed(() =>
                    occupySeat(
                      lobbyState.seats,
                      seat.slotId,
                      { playerId: myPlayerId, displayName: '' },
                      match?.unitsPerPlayer,
                    ),
                  )}
                  canHostManage={isHost}
                  moveTargets={
                    isHost
                      ? moveTargetsFor(seats, seat, match?.unitsPerPlayer)
                      : []
                  }
                  onLeave={
                    ownSeats.length > 1 && ownSeats.includes(seat)
                      ? () =>
                          onIntent({ kind: 'LeaveSeat', slotId: seat.slotId })
                      : undefined
                  }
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
            </SidePanel>
          ))}
        </div>
        {match && (match.terrain ?? match.mission) && (
          <Disclosure title="Map" frame="box" className="max-w-xl">
            <DeploymentZonePreview
              size={hexagonOf(match.mapRadius)}
              preset={match.terrain ?? TerrainPreset.Clear}
              mapNumber={match.mapNumber}
              mission={match.mission}
              // The lobby says only that something is hidden; every level of
              // it starts the sides on the same row.
              hiddenInformation={match.hiddenInformation ? 'exact' : null}
              serverStarts={grouped.size > 2 ? 'none' : 'compass'}
            />
          </Disclosure>
        )}
        {isHost &&
          match?.hiddenInformation &&
          !match.roles?.launchRefusal &&
          (ownSeats.length > 0 || !match.roles) && (
            <p className="text-text-theme-secondary text-sm">
              {ownSeats.length > 0
                ? 'To run the battle as game master, leave your seat. You then see everything and can reveal units to any side.'
                : 'You have no seat, so you run the battle as game master: you see everything and can reveal units to any side.'}
            </p>
          )}
        {unitPicks.dialog}
        <ActionBar
          {...props}
          hasAuthority={!!authority}
          message={
            props.offline
              ? ''
              : nextStep(lobbyState, grouped, myPlayerId, ownPicks)
          }
        />
      </div>
    </BattleViewer.Provider>
  );
}
