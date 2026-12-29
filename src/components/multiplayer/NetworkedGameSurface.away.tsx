/**
 * What a hosted battle shows about players who are away: who decides who plays
 * for them meanwhile, what each has answered, and the way back for somebody
 * who was marked as away. The rule itself is `awayDeciders`, which the server
 * asks as well.
 */
import React, { useEffect, useId } from 'react';

import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { IAwayState, IIntent } from '@/types/multiplayer/Protocol';

import { useBattleSurface } from '@/components/gameplay/compactBattle/BattleSurface';
import {
  oneSeatPerPlayer,
  playerLabel,
  seatPlayerLabel,
} from '@/lib/multiplayer/playerLabel';
import { isSpectatorPlayer } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { battleSidesOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import {
  awayDeciders,
  standInsFor,
  waitsForPlayer,
} from '@/lib/multiplayer/unitCommand';
import { seatedName } from '@/lib/multiplayer/unitControlNotice';
import { COMPUTER_CONTROLLER } from '@/types/gameplay/GameSessionInterfaces';
import { isPlayingSeat } from '@/types/multiplayer/Lobby';
import {
  AWAY_QUESTION_MS,
  RECONNECTING_MS,
} from '@/types/multiplayer/Protocol';

import {
  BattleAction,
  BattleMessage,
  BattleRow,
  BattleSection,
} from '../gameplay/compactBattle/BattleWindow';
import { MenuOutlet, PauseDecisionHost } from './NetworkedMenuOutlet';
import { SideMark } from './SideMark';

export interface IAwayProps {
  readonly seats: readonly IMatchSeat[];
  readonly playerId: string;
  readonly hostPlayerId: string;
  readonly away?: IAwayState | undefined;
  /** Seats whose player has no connection. */
  readonly disconnectedSlots?: readonly string[] | undefined;
  /** Any one of these can give the next order; nobody during a pause. */
  readonly awaited?: readonly string[] | undefined;
  /** Sends an answer about a player, or that this one is back. */
  readonly onAway?: ((intent: IIntent['intent']) => void) | undefined;
}

const list = new Intl.ListFormat('en', { type: 'conjunction' });

const isMarked = ({ away, playerId }: IAwayProps, id = playerId): boolean =>
  away?.marked.includes(id) === true;

/** Whether the player is being asked if they are there. */
const isAsked = ({ away, playerId }: IAwayProps, id = playerId): boolean =>
  away?.asked?.includes(id) === true;

type IWhoIsHere = Pick<IAwayProps, 'seats' | 'away' | 'disconnectedSlots'>;

/** Whether the player is connected and not marked as away. */
const isAtTheTable =
  ({ seats, away, disconnectedSlots }: IWhoIsHere) =>
  (id: string): boolean =>
    !away?.marked.includes(id) &&
    !seats.some(
      ({ occupant, slotId }) =>
        occupant?.playerId === id && disconnectedSlots?.includes(slotId),
    );

/** Whether the connection was lost so recently that nobody decides yet. */
export const isReconnecting = ({ away }: IWhoIsHere, id?: string): boolean =>
  id !== undefined && away?.reconnecting?.includes(id) === true;

/** Whether the player counts as here, as `countsAsHere` on the server. */
export const isHere =
  (props: IWhoIsHere) =>
  (id: string): boolean =>
    isAtTheTable(props)(id) || isReconnecting(props, id);

const nameOf = ({ seats, playerId }: IAwayProps, id: string): string =>
  id === playerId ? 'you' : (seatedName(seats, id) ?? 'a player');

const sentenceStart = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);

/** One seat for each player and side: an answer counts for all of them. */
function seatsAskedAbout(seats: readonly IMatchSeat[]): readonly IMatchSeat[] {
  return oneSeatPerPlayer(
    seats.filter((seat) => seat.kind === 'human' && seat.occupant),
  );
}

/** Who has to agree about the seat, and what they have said so far. */
function questionAbout(props: IAwayProps, seat: IMatchSeat) {
  const { seats, hostPlayerId, playerId, away } = props;
  const here = isHere(props);
  const deciders = awayDeciders(seats, hostPlayerId, seat.slotId, here);
  const votes = (away?.votes ?? []).filter(
    ({ slotId, by }) => slotId === seat.slotId && deciders.includes(by),
  );
  return {
    deciders,
    votes,
    decides: deciders.includes(playerId),
    own: votes.find(({ by }) => by === playerId),
    unanswered: deciders.filter((id) => votes.every(({ by }) => by !== id)),
  };
}

/** Whether this player may have the player of the seat asked, as things are. */
function mayAskAbout(props: IAwayProps, seat: IMatchSeat): boolean {
  const { seats, playerId, hostPlayerId, away, awaited = [], onAway } = props;
  const { decides, own } = questionAbout(props, seat);
  const id = seat.occupant?.playerId;
  return (
    id !== undefined &&
    decides &&
    onAway !== undefined &&
    own?.standIn !== null &&
    isAtTheTable(props)(id) &&
    !isAsked(props, id) &&
    !away?.answered?.includes(id) &&
    waitsForPlayer(id, playerId, {
      awaited,
      votes: away?.votes ?? [],
      seats,
      hostPlayerId,
      isHere: isHere(props),
    })
  );
}

/** A new answer after grace should open on the player, even if the host
 * was reading the network or concession options. Keep later scrolling. */
function showPauseQuestion(row: HTMLDivElement | null) {
  const body = row
    ?.closest('[data-pause-window]')
    ?.querySelector('[data-battle-scroll]');
  if (body) body.scrollTop = 0;
}

/** Ask a connected player to respond before marking them away. */
function MarkAwayButton({
  seat,
  describedBy,
  pin,
  ...props
}: IAwayProps & {
  readonly seat: IMatchSeat;
  readonly describedBy?: string;
  readonly pin?: boolean;
}): React.ReactElement | null {
  const surface = useBattleSurface();
  const decision = React.useContext(PauseDecisionHost);
  const checkId = useId();
  if (!mayAskAbout(props, seat)) return null;
  const name = playerLabel(seat.occupant);
  const action = (
    <BattleAction
      icon="check"
      label={'Check on ' + name}
      data-match-action
      aria-describedby={describedBy ?? checkId}
      className="max-w-full [overflow-wrap:anywhere]"
      onClick={() => {
        props.onAway?.({ kind: 'MarkAway', slotId: seat.slotId });
        surface?.dismissDetails?.();
      }}
    />
  );
  return (
    <MenuOutlet host={pin ? decision : undefined}>
      <BattleRow ref={pin ? showPauseQuestion : undefined}>
        {describedBy ? (
          <span>{name}</span>
        ) : (
          <span id={checkId} className="leading-4">
            <strong className="block font-semibold">
              Ask if {name} is here?
            </strong>{' '}
            After {AWAY_QUESTION_MS / 1000} seconds without a reply, they’re
            marked away.
          </span>
        )}
        {action}
      </BattleRow>
    </MenuOutlet>
  );
}

/** One awaited player: who decides, their answers, and this player's choice. */
function AwaitedPlayer({
  seat,
  single,
  ...props
}: IAwayProps & {
  readonly seat: IMatchSeat;
  readonly single: boolean;
}): React.ReactElement {
  const decision = React.useContext(PauseDecisionHost);
  const proposalId = useId();
  const { seats, playerId, onAway } = props;
  const { deciders, votes, decides, own, unanswered } = questionAbout(
    props,
    seat,
  );
  const { slotId } = seat;
  const name = seatPlayerLabel(seat, seats);
  const side = battleSidesOfSeats(seats.filter(isPlayingSeat)).get(seat.side);
  const others = unanswered.filter((id) => id !== playerId);
  const reconnecting = isReconnecting(props, seat.occupant?.playerId);
  const canChoose = decides && onAway && !reconnecting;
  const proposal =
    canChoose && !own
      ? votes.find(({ standIn }) => standIn === COMPUTER_CONTROLLER)
      : undefined;
  const whoDecides = list.format(deciders.map((id) => nameOf(props, id)));
  const choices = [
    ...standInsFor(seats, slotId, isAtTheTable(props)),
    COMPUTER_CONTROLLER,
    // With nobody left to answer, it was not carried out: offer it again.
  ].filter((standIn) => standIn !== own?.standIn || unanswered.length === 0);
  const immediate = choices.filter(
    (id) => id === playerId || id === COMPUTER_CONTROLLER,
  );
  const named = choices.filter(
    (id) => id !== playerId && id !== COMPUTER_CONTROLLER,
  );
  const action = (standIn: string) => {
    const computer = standIn === COMPUTER_CONTROLLER;
    const agree = computer && proposal;
    return (
      <BattleAction
        key={standIn}
        icon={computer ? (agree ? 'check' : 'computer') : 'pilot'}
        tone={agree ? 'primary' : undefined}
        aria-describedby={agree ? proposalId : undefined}
        label={
          computer
            ? agree
              ? `Agree to Computer Control for ${name}`
              : `Let The Computer Play For ${name}`
            : standIn === playerId
              ? `Take Over For ${name}`
              : `Let ${nameOf(props, standIn)} Play For ${name}`
        }
        onClick={() =>
          onAway?.(
            computer
              ? { kind: 'MarkSeatAi', slotId }
              : { kind: 'TakeOver', slotId, playerId: standIn },
          )
        }
      />
    );
  };
  return (
    <BattleSection
      role="region"
      aria-label={name}
      className="flex w-full max-w-sm flex-col text-sm"
    >
      {proposal && (
        <p id={proposalId} className="font-semibold">
          {sentenceStart(nameOf(props, proposal.by))} chose the computer.
        </p>
      )}
      {own && others.length > 0 && (
        <p className="text-tactical-text-strong text-sm font-normal">
          Waiting for {list.format(others.map((id) => nameOf(props, id)))} to
          agree.
        </p>
      )}
      <p className="text-tactical-text-strong text-sm font-normal text-balance">
        {reconnecting && `${name} lost the connection. `}
        {deciders.length === 0 ? (
          `Nobody here can decide who plays for ${name}.`
        ) : reconnecting ? (
          `After ${RECONNECTING_MS / 1000} seconds, ${whoDecides} can pick a substitute or wait.`
        ) : deciders.length === 1 ? (
          decides ? (
            `You can wait or choose who plays for ${name}.`
          ) : (
            <strong className="text-tactical-text-strong">
              {sentenceStart(whoDecides)} decides who plays for {name}.
            </strong>
          )
        ) : (
          `${sentenceStart(whoDecides)} must agree on who plays for ${name}.`
        )}
      </p>
      {canChoose && immediate.length > 0 && (
        <MenuOutlet host={single ? decision : undefined}>
          <BattleRow ref={single ? showPauseQuestion : undefined}>
            {side && (
              <div className="flex">
                <SideMark side={side} />
              </div>
            )}
            <span className="min-w-0 leading-4 font-semibold">
              {immediate.length > 1
                ? `${name} is away. Take over or let the computer play?`
                : immediate[0] === playerId
                  ? `Take over for ${name}?`
                  : `Let the computer play for ${name}?`}
            </span>
            {immediate.map(action)}
          </BattleRow>
        </MenuOutlet>
      )}
      {canChoose &&
        named.map((id) => (
          <BattleRow key={id}>
            <span>{nameOf(props, id)}</span>
            {action(id)}
          </BattleRow>
        ))}
      {votes
        .filter((vote) => vote !== proposal)
        .map(({ by, standIn }) => (
          <p key={by} className="text-tactical-text-strong text-sm">
            {sentenceStart(nameOf(props, by))}{' '}
            {standIn === null
              ? `marked ${name} as away.`
              : `chose ${standIn === COMPUTER_CONTROLLER ? 'the computer' : standIn === by ? 'to take over' : nameOf(props, standIn)}.`}
          </p>
        ))}
      {proposal && (
        <p className="text-tactical-text-strong text-sm font-normal">
          To keep waiting, do nothing.
        </p>
      )}
      {own &&
        seatsAskedAbout(seats)
          .filter(({ occupant }) => others.includes(occupant!.playerId))
          .map((each) => (
            <MarkAwayButton
              key={each.slotId}
              {...props}
              seat={each}
              pin={single && immediate.length === 0 && others.length === 1}
            />
          ))}
    </BattleSection>
  );
}

/** The choices under a pause of a hosted battle. */
export function AwaitedPlayers({
  pendingSlots,
  ...props
}: IAwayProps & {
  readonly pendingSlots: readonly string[];
}): React.ReactElement {
  const decision = React.useContext(PauseDecisionHost);
  if (isMarked(props))
    return (
      <MenuOutlet host={decision}>
        {props.onAway && (
          <BattleRow ref={showPauseQuestion}>
            <span className="font-semibold">Ready to return?</span>
            <BackButton onAway={props.onAway} label="I Am Back" />
          </BattleRow>
        )}
      </MenuOutlet>
    );
  const asked = seatsAskedAbout(props.seats).filter((seat) =>
    props.seats.some(
      ({ occupant, side, slotId }) =>
        side === seat.side &&
        occupant?.playerId === seat.occupant?.playerId &&
        pendingSlots.includes(slotId),
    ),
  );
  return (
    <>
      {props.playerId !== props.hostPlayerId &&
        isSpectatorPlayer(props.seats, props.playerId) && (
          <p className="text-tactical-text-strong mt-2 text-sm font-normal">
            Spectating
          </p>
        )}
      <AwayNotices {...props} />
      {asked.map((seat) => (
        <AwaitedPlayer
          key={seat.slotId}
          {...props}
          seat={seat}
          single={asked.length === 1}
        />
      ))}
      {asked.length > 0 && (
        <p className="text-tactical-text-strong max-w-sm text-sm [overflow-wrap:anywhere]">
          {asked.length === 1
            ? seatPlayerLabel(asked[0], props.seats)
            : 'Each player'}{' '}
          resumes next phase after returning.
        </p>
      )}
    </>
  );
}

function BackButton({
  onAway,
  label,
}: Pick<IAwayProps, 'onAway'> & {
  readonly label: 'I Am Back' | 'I Am Here';
}): React.ReactElement | null {
  return onAway ? (
    <BattleAction
      icon={label === 'I Am Back' ? 'sign-in' : 'check'}
      tone="primary"
      label={label}
      onClick={() => onAway({ kind: 'EndAway' })}
    />
  ) : null;
}

/** Anything a player does on the page says that they are there. */
export function useBackByAnyAction(props: IAwayProps): boolean {
  const { onAway } = props;
  const inDoubt = isMarked(props) || isAsked(props);
  useEffect(() => {
    if (!inDoubt || !onAway) return;
    const signs = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    const listen = { capture: true, passive: true };
    const stop = () => {
      for (const sign of signs) window.removeEventListener(sign, back, listen);
      window.removeEventListener('pointermove', moved, listen);
    };
    const back = () => {
      stop();
      onAway({ kind: 'EndAway' });
    };
    // The browser also reports a pointer at rest when the page under it
    // changes, as it does for the question itself.
    let rest: PointerEvent | undefined;
    const moved = (event: PointerEvent) => {
      rest ??= event;
      if (event.screenX !== rest.screenX || event.screenY !== rest.screenY)
        back();
    };
    for (const sign of signs) window.addEventListener(sign, back, listen);
    window.addEventListener('pointermove', moved, listen);
    return stop;
  }, [inDoubt, onAway]);
  return inDoubt && !!onAway;
}

/** A warning that stays readable with the board under it. */
function BoardNotice({
  action,
  children,
}: {
  readonly action: React.ReactNode;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <BattleMessage data-away-notice priority="blocked">
      <span>{children}</span>
      {action}
    </BattleMessage>
  );
}

/** Who is marked as away, is asked whether they are there, or may be next. */
export function AwayNotices(props: IAwayProps): React.ReactElement | null {
  const { seats, playerId, away, onAway } = props;
  if (!away) return null;
  if (isMarked(props))
    return (
      <BoardNotice action={<BackButton onAway={onAway} label="I Am Back" />}>
        You are marked as away.
      </BoardNotice>
    );
  return (
    <>
      {seatsAskedAbout(seats).flatMap((seat) => {
        const { votes } = questionAbout(props, seat);
        const by = votes.flatMap((vote) =>
          vote.standIn === null ? [nameOf(props, vote.by)] : [],
        );
        const asked = isAsked(props, seat.occupant?.playerId);
        if (by.length === 0 && !asked) return [];
        // The question is one for the player, whatever sides they hold.
        const first = seats.find(
          ({ occupant }) => occupant?.playerId === seat.occupant?.playerId,
        );
        if (asked && first?.slotId !== seat.slotId) return [];
        const self = seat.occupant?.playerId === playerId;
        const name = seatPlayerLabel(seat, seats);
        return [
          <BoardNotice
            key={seat.slotId}
            action={
              self ? (
                <BackButton onAway={onAway} label="I Am Here" />
              ) : (
                <MarkAwayButton {...props} seat={seat} />
              )
            }
          >
            {asked
              ? self
                ? `Are you there? Respond within ${AWAY_QUESTION_MS / 1000}\u00a0seconds or you’ll be marked as away.`
                : `Waiting for ${name} to respond. They’ll be marked away after ${AWAY_QUESTION_MS / 1000}\u00a0seconds of silence.`
              : `${sentenceStart(list.format(by))} asked to mark ${self ? 'you' : name} as away.`}
          </BoardNotice>,
        ];
      })}
    </>
  );
}

/** In Match Details: a connected player for whom the battle waits. */
export function MarkAwayList(props: IAwayProps): React.ReactElement | null {
  const description = useId();
  const asked = seatsAskedAbout(props.seats).filter((seat) =>
    mayAskAbout(props, seat),
  );
  if (asked.length === 0) return null;
  return (
    <section className="border-edge-box flex flex-col items-start gap-2 border-b pb-2">
      <h3 className="text-tactical-text-strong text-sm font-semibold">
        If a Player Stops Responding
      </h3>
      <p id={description} className="text-tactical-text-strong text-sm">
        We’ll ask if they’re here. If they don’t answer within{' '}
        {AWAY_QUESTION_MS / 1000} seconds, the battle pauses.
      </p>
      {asked.map((seat) => (
        <MarkAwayButton
          key={seat.slotId}
          {...props}
          seat={seat}
          describedBy={description}
        />
      ))}
    </section>
  );
}
