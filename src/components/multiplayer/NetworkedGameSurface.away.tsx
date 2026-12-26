/**
 * What a hosted battle shows about players who are away: who decides who plays
 * for them meanwhile, what each has answered, and the way back for somebody
 * who was marked as away. The rule itself is `awayDeciders`, which the server
 * asks as well.
 */
import React, { useEffect } from 'react';

import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { IAwayState, IIntent } from '@/types/multiplayer/Protocol';

import { Button, Notice } from '@/components/ui';
import { playerLabel, seatPlayerLabel } from '@/lib/multiplayer/playerLabel';
import { awayDeciders, standInsFor } from '@/lib/multiplayer/unitCommand';
import { seatedName } from '@/lib/multiplayer/unitControlNotice';
import { COMPUTER_CONTROLLER } from '@/types/gameplay/GameSessionInterfaces';
import { AWAY_QUESTION_MS } from '@/types/multiplayer/Protocol';

export interface IAwayProps {
  readonly seats: readonly IMatchSeat[];
  readonly playerId: string;
  readonly hostPlayerId: string;
  readonly away?: IAwayState | undefined;
  /** Seats whose player has no connection. */
  readonly disconnectedSlots?: readonly string[] | undefined;
  /** Sends an answer about a player, or that this one is back. */
  readonly onAway?: ((intent: IIntent['intent']) => void) | undefined;
}

const list = new Intl.ListFormat('en', { type: 'conjunction' });

const isMarked = ({ away, playerId }: IAwayProps, id = playerId): boolean =>
  away?.marked.includes(id) === true;

/** Whether the player is being asked if they are there. */
const isAsked = ({ away, playerId }: IAwayProps, id = playerId): boolean =>
  away?.asked?.includes(id) === true;

/** Whether the player is connected and not marked as away. */
export const isHere =
  ({
    seats,
    away,
    disconnectedSlots,
  }: Pick<IAwayProps, 'seats' | 'away' | 'disconnectedSlots'>) =>
  (id: string): boolean =>
    !away?.marked.includes(id) &&
    !seats.some(
      ({ occupant, slotId }) =>
        occupant?.playerId === id && disconnectedSlots?.includes(slotId),
    );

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

/** Marks a connected player as away, if this player may answer that. */
function MarkAwayButton({
  seat,
  ...props
}: IAwayProps & { readonly seat: IMatchSeat }): React.ReactElement | null {
  const { decides, own } = questionAbout(props, seat);
  if (
    !decides ||
    !props.onAway ||
    own?.standIn === null ||
    isAsked(props, seat.occupant?.playerId)
  )
    return null;
  return (
    <Button
      type="button"
      variant="secondary"
      onClick={() => props.onAway?.({ kind: 'MarkAway', slotId: seat.slotId })}
    >
      Mark {playerLabel(seat.occupant)} as Away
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
  const choices = [
    ...standInsFor(seats, seat.slotId, isHere(props)),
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
      className="mt-3 flex max-w-sm flex-col items-center gap-2"
    >
      <p className="text-text-theme-secondary text-sm">
        {deciders.length === 0
          ? `Nobody here can decide who plays for ${name}.`
          : deciders.length === 1
            ? `${sentenceStart(nameOf(props, deciders[0]))} ${decides ? 'decide' : 'decides'} who plays for ${name} meanwhile.`
            : `${sentenceStart(list.format(deciders.map((id) => nameOf(props, id))))} decide together who plays for ${name} meanwhile.`}
      </p>
      {votes.map(({ by, standIn }) => (
        <p key={by} className="text-sm text-amber-200">
          {sentenceStart(nameOf(props, by))}{' '}
          {standIn === null
            ? `marked ${name} as away.`
            : `chose ${standIn === COMPUTER_CONTROLLER ? 'the computer' : standIn === by ? 'to take over' : nameOf(props, standIn)}.`}
        </p>
      ))}
      {decides &&
        onAway &&
        choices
          // With nobody left to answer, it was not carried out: offer it again.
          .filter(
            (standIn) => standIn !== own?.standIn || unanswered.length === 0,
          )
          .map((standIn, index) => (
            <Button
              key={standIn}
              type="button"
              variant={
                leading && index === 0 && standIn === playerId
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
        <p className="text-text-theme-secondary text-sm">
          Waiting for the answer of{' '}
          {list.format(others.map((id) => nameOf(props, id)))}.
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
          leading={index === 0}
        />
      ))}
      {asked.length > 0 && (
        <p className="text-text-theme-muted my-3 max-w-sm text-xs">
          They get their units back at the start of the next phase after they
          return.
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
    const back = () => onAway({ kind: 'EndAway' });
    const once = { once: true, capture: true };
    window.addEventListener('pointerdown', back, once);
    window.addEventListener('keydown', back, once);
    return () => {
      window.removeEventListener('pointerdown', back, once);
      window.removeEventListener('keydown', back, once);
    };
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
      <Notice tone="warning" action={action}>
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
                ? `Are you there? Without an answer you are marked as away in ${AWAY_QUESTION_MS / 1000} seconds.`
                : `${name} is asked whether they are there. Without an answer they are marked as away.`
              : `${sentenceStart(list.format(by))} asked to mark ${self ? 'you' : name} as away.`}
          </BoardNotice>,
        ];
      })}
    </>
  );
}

/** In Match Details: players who are connected and may still be away. */
export function MarkAwayList(props: IAwayProps): React.ReactElement | null {
  const asked = props.onAway
    ? seatsAskedAbout(props.seats).filter(
        (seat) =>
          isHere(props)(seat.occupant!.playerId) &&
          questionAbout(props, seat).decides,
      )
    : [];
  if (asked.length === 0) return null;
  return (
    <section className="flex flex-col items-start gap-2">
      <h3 className="text-text-theme-primary text-sm font-semibold">
        Player Not Answering
      </h3>
      <p className="text-text-theme-secondary text-xs">
        They are asked first. The battle waits for a player who does not answer,
        until somebody else plays for them or they are back.
      </p>
      {asked.map((seat) => (
        <MarkAwayButton key={seat.slotId} {...props} seat={seat} />
      ))}
    </section>
  );
}
