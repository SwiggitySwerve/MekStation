/**
 * What a hosted battle shows about players who are away: who decides who plays
 * for them meanwhile, what each has answered, and the way back for somebody
 * who was marked as away. The rule itself is `awayDeciders`, which the server
 * asks as well.
 */
import React, { useEffect, useId } from 'react';

import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { IAwayState, IIntent } from '@/types/multiplayer/Protocol';

import { Button, Notice } from '@/components/ui';
import { playerLabel, seatPlayerLabel } from '@/lib/multiplayer/playerLabel';
import {
  awayDeciders,
  standInsFor,
  waitsForPlayer,
} from '@/lib/multiplayer/unitCommand';
import { seatedName } from '@/lib/multiplayer/unitControlNotice';
import { COMPUTER_CONTROLLER } from '@/types/gameplay/GameSessionInterfaces';
import {
  AWAY_QUESTION_MS,
  RECONNECTING_MS,
} from '@/types/multiplayer/Protocol';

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
const isReconnecting = ({ away }: IWhoIsHere, id?: string): boolean =>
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
  const asked = new Map<string, IMatchSeat>();
  for (const seat of seats) {
    const key = `${seat.side}|${seat.occupant?.playerId}`;
    if (seat.kind === 'human' && seat.occupant && !asked.has(key))
      asked.set(key, seat);
  }
  return Array.from(asked.values());
}

/** Who has to agree about the seat, and what they have said so far. */
function questionAbout(props: IAwayProps, seat: IMatchSeat) {
  const { seats, hostPlayerId, playerId, away } = props;
  const deciders = awayDeciders(
    seats,
    hostPlayerId,
    seat.slotId,
    isHere(props),
  );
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

/** Marks a connected player as away, if this player may answer that. */
function MarkAwayButton({
  seat,
  describedBy,
  ...props
}: IAwayProps & {
  readonly seat: IMatchSeat;
  readonly describedBy?: string;
}): React.ReactElement | null {
  if (!mayAskAbout(props, seat)) return null;
  return (
    <Button
      type="button"
      variant="secondary"
      data-match-action
      aria-describedby={describedBy}
      className="max-w-full [overflow-wrap:anywhere]"
      onClick={() => props.onAway?.({ kind: 'MarkAway', slotId: seat.slotId })}
    >
      Check on {playerLabel(seat.occupant)}
    </Button>
  );
}

/** One awaited player: who decides, their answers, and this player's choice. */
function AwaitedPlayer({
  seat,
  leading,
  ...props
}: IAwayProps & {
  readonly seat: IMatchSeat;
  /** Whether its first button is the one yellow button of the screen. */
  readonly leading: boolean;
}): React.ReactElement {
  const { seats, playerId, onAway } = props;
  const { deciders, votes, decides, own, unanswered } = questionAbout(
    props,
    seat,
  );
  const name = seatPlayerLabel(seat, seats);
  const others = unanswered.filter((id) => id !== playerId);
  const reconnecting = isReconnecting(props, seat.occupant?.playerId);
  const canChoose = decides && onAway && !reconnecting;
  const whoDecides = list.format(deciders.map((id) => nameOf(props, id)));
  const choices = [
    ...standInsFor(seats, seat.slotId, isAtTheTable(props)),
    COMPUTER_CONTROLLER,
  ].sort((a, b) => Number(b === playerId) - Number(a === playerId));
  const label = (standIn: string) =>
    standIn === playerId
      ? `Take Over For ${name}`
      : standIn === COMPUTER_CONTROLLER
        ? `Let The Computer Play For ${name}`
        : `Let ${nameOf(props, standIn)} Play For ${name}`;
  return (
    <section
      aria-label={name}
      className="mt-3 flex w-full max-w-sm flex-col items-center gap-2"
    >
      <p className="text-text-theme-primary text-sm font-medium text-balance">
        {reconnecting && `${name} lost the connection. `}
        {deciders.length === 0
          ? `Nobody here can decide who plays for ${name}.`
          : reconnecting
            ? `After ${RECONNECTING_MS / 1000} seconds, ${whoDecides} can choose a substitute or keep waiting.`
            : deciders.length === 1
              ? decides
                ? `You can wait or choose who plays for ${name}.`
                : `${sentenceStart(whoDecides)} decides who plays for ${name}.`
              : `${sentenceStart(whoDecides)} must agree on who plays for ${name}.`}
      </p>
      {votes.map(({ by, standIn }) => (
        <p key={by} className="text-text-theme-secondary text-sm">
          {sentenceStart(nameOf(props, by))}{' '}
          {standIn === null
            ? `marked ${name} as away.`
            : `chose ${standIn === COMPUTER_CONTROLLER ? 'the computer' : standIn === by ? 'to take over' : nameOf(props, standIn)}.`}
        </p>
      ))}
      {canChoose &&
        !own &&
        votes.some(({ standIn }) => standIn === COMPUTER_CONTROLLER) && (
          <p className="text-sm font-medium text-amber-200">
            Do you agree to let the computer play for {name}?
          </p>
        )}
      {canChoose &&
        choices
          // With nobody left to answer, it was not carried out: offer it again.
          .filter(
            (standIn) => standIn !== own?.standIn || unanswered.length === 0,
          )
          .map((standIn, index) => (
            <Button
              key={standIn}
              className="w-full max-w-xs"
              type="button"
              variant={
                leading &&
                index === 0 &&
                (standIn === playerId || choices.length === 1)
                  ? 'primary'
                  : 'secondary'
              }
              onClick={() =>
                onAway(
                  standIn === COMPUTER_CONTROLLER
                    ? { kind: 'MarkSeatAi', slotId: seat.slotId }
                    : {
                        kind: 'TakeOver',
                        slotId: seat.slotId,
                        playerId: standIn,
                      },
                )
              }
            >
              {label(standIn)}
            </Button>
          ))}
      {own && others.length > 0 && (
        <p className="text-sm font-medium text-amber-200">
          Waiting for {list.format(others.map((id) => nameOf(props, id)))} to
          agree.
        </p>
      )}
      {own &&
        seatsAskedAbout(seats)
          .filter(({ occupant }) => others.includes(occupant!.playerId))
          .map((each) => (
            <MarkAwayButton key={each.slotId} {...props} seat={each} />
          ))}
    </section>
  );
}

/** The choices under a pause of a hosted battle. */
export function AwaitedPlayers({
  pendingSlots,
  ...props
}: IAwayProps & {
  readonly pendingSlots: readonly string[];
}): React.ReactElement {
  if (isMarked(props))
    return (
      <BackButton onAway={props.onAway} className="my-3" label="I Am Back" />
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
      <AwayNotices {...props} />
      {asked.map((seat, index) => (
        <AwaitedPlayer
          key={seat.slotId}
          {...props}
          seat={seat}
          leading={index === 0 && !isAsked(props)}
        />
      ))}
      {asked.length > 0 && (
        <p className="text-text-theme-secondary my-3 max-w-sm text-sm text-balance">
          {asked.length === 1
            ? `${seatPlayerLabel(asked[0], props.seats)} regains`
            : 'Players regain'}{' '}
          command at the start of the next phase after returning.
        </p>
      )}
    </>
  );
}

function BackButton({
  onAway,
  label,
  className,
}: Pick<IAwayProps, 'onAway'> & {
  readonly label: 'I Am Back' | 'I Am Here';
  readonly className?: string;
}): React.ReactElement | null {
  return onAway ? (
    <Button
      type="button"
      variant="primary"
      className={className}
      onClick={() => onAway({ kind: 'EndAway' })}
    >
      {label}
    </Button>
  ) : null;
}

/** Anything a player does on the page says that they are there. */
export function useBackByAnyAction(props: IAwayProps): void {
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
    <div className="bg-tactical-surface rounded-lg text-left">
      <Notice tone="warning" className="text-balance" action={action}>
        {children}
      </Notice>
    </div>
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
                ? `Are you there? Respond within ${AWAY_QUESTION_MS / 1000} seconds or you’ll be marked as away.`
                : `Waiting for ${name} to respond. After ${AWAY_QUESTION_MS / 1000} seconds without a reply, they’ll be marked as away.`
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
    <section className="flex flex-col items-start gap-2">
      <h3 className="text-text-theme-primary text-sm font-semibold">
        If a Player Stops Responding
      </h3>
      <p id={description} className="text-text-theme-secondary text-sm">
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
