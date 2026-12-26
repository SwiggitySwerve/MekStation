/**
 * The host's control for letting a friend on another computer at home join
 * this battle or co-op campaign: the address and code to read out or scan, who
 * is connected, and Turn Off. It talks to `/api/multiplayer/home-door`, which
 * only answers this computer.
 */
import { useId, useRef, useState } from 'react';

import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { Button, Notice } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import {
  scanLink,
  type IHomeDoorGuestStatus,
} from '@/lib/multiplayer/homeDoorStatus';
import { isAtHomeDoor } from '@/utils/browserPage';

import { HomeNetworkSelect, homeAddress } from './HomeNetworkSelect';
import { PictureCode } from './PictureCode';
import { useHomeDoor } from './useHomeDoor';

export interface IHomeDoorControlProps {
  readonly matchId: string;
  /**
   * The viewer's own sign-in. Only the host's is shown the control, and in a
   * battle also the first host's.
   */
  readonly auth: {
    readonly wireToken: string;
    readonly token: { readonly playerId: string };
  };
  /** Only a running battle can reopen its home network. */
  readonly session: {
    readonly lobbyState: {
      readonly hostPlayerId: string;
      readonly firstHostPlayerId?: string;
      readonly status: string;
      readonly seats: readonly Pick<IMatchSeat, 'occupant' | 'kind'>[];
    } | null;
  };
  /** A player of the running battle is not connected. */
  readonly friendAway?: boolean;
  /** The board is paused for a player, rather than running with a substitute. */
  readonly waiting?: boolean;
}

/** Somebody can use the code and still get no seat; nobody waits for them. */
const guestState = (
  { connected, playerId }: IHomeDoorGuestStatus,
  playerIds: readonly string[] | undefined,
): string =>
  playerIds && !playerIds.includes(playerId)
    ? 'not in this battle'
    : connected
      ? 'connected'
      : 'away';

export function HomeDoorPanel({
  matchId,
  auth,
  inBattle = false,
  completed = false,
  seatsFull = false,
  friendAway = false,
  waiting = false,
  playerIds,
}: {
  readonly matchId: string;
  readonly auth: Pick<IHomeDoorControlProps['auth'], 'wireToken'>;
  /** Low, and nothing while the door is shut and nobody is away. */
  readonly inBattle?: boolean;
  readonly completed?: boolean;
  readonly seatsFull?: boolean;
  readonly friendAway?: boolean;
  readonly waiting?: boolean;
  /** Who has a seat in the running battle. */
  readonly playerIds?: readonly string[];
}): React.ReactElement | null {
  const { state, error, ask } = useHomeDoor();
  const reasonId = useId();
  const choiceId = useId();
  const panel = useRef<HTMLElement>(null);
  const [picked, setPicked] = useState('');
  if (!state) return null;
  const { addresses, status } = state;
  // Open for designs only is shut as far as a game goes, and the address and
  // code of another game are of no use here.
  const isOpen = status.open && status.matchId === matchId;
  const elsewhere = status.open && !isOpen && status.matchId !== '';
  const designs = status.open ? status.designs.length : 0;
  if (inBattle && !isOpen && !friendAway) {
    // Nothing to offer here, but a door that closed itself still says why.
    return !status.open && status.closedBecause ? (
      <Notice tone="warning" className="shrink-0">
        {status.closedBecause}
      </Notice>
    ) : null;
  }
  // While a substitute plays the control stays compact above the board.
  const showGuidance = inBattle && !completed && (!friendAway || waiting);
  const turnOff = () => void ask({ method: 'DELETE' });
  const address = homeAddress(addresses, picked);
  const pictured = isOpen && !inBattle;

  const folded = inBattle
    ? friendAway && !isOpen && !waiting
    : seatsFull && !status.open && !status.closedBecause && !error;
  const title = inBattle && !isOpen ? 'Help Friends Rejoin' : 'Home Network';
  const layout = waiting
    ? 'mt-3 w-full max-w-sm rounded-lg p-2 text-left [overflow-wrap:anywhere]'
    : inBattle
      ? 'px-2 py-1'
      : folded
        ? 'max-w-full rounded-lg'
        : 'w-full rounded-lg p-3';
  const content = (
    <>
      {!inBattle && (
        <p className="mb-2">
          Only people on your home network who have the code can join.
        </p>
      )}
      {isOpen ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {showGuidance && (
            <p className="basis-full">
              Friends rejoin in the same browser. Share the address and
              invitation code only if asked.
            </p>
          )}
          <span className="min-w-0 [overflow-wrap:anywhere]">
            Address{' '}
            <span className="text-text-theme-primary font-mono select-all">
              {status.url}
            </span>
          </span>
          <span>
            {inBattle ? 'Invitation Code' : 'Code'}{' '}
            <span className="text-text-theme-primary font-mono text-base select-all">
              {`${status.code.slice(0, 4)} ${status.code.slice(4)}`}
            </span>
          </span>
          <span
            className={
              inBattle
                ? `[overflow-wrap:anywhere] ${showGuidance ? 'basis-full' : 'max-sm:basis-full'}`
                : undefined
            }
          >
            {status.guests.length === 0
              ? 'Nobody has joined yet.'
              : status.guests
                  .map(
                    (guest) =>
                      `${guest.displayName} (${guestState(guest, playerIds)})`,
                  )
                  .join(', ')}
          </span>
          {designs > 0 && (
            <span>
              {`Turning off also ends ${designs === 1 ? 'the link' : 'the links'} to ${designs} shared ${designs === 1 ? 'design' : 'designs'}.`}
            </span>
          )}
          {!inBattle && status.guests.length === 0 && (
            <span>
              {`If the address does not open on the other device, let MekStation (port ${status.port}) through this computer’s firewall.`}
            </span>
          )}
          {inBattle && (
            <span id={reasonId} className="flex-1">
              Turning off disconnects guests using this address.
            </span>
          )}
          <Button
            variant={inBattle ? 'danger' : 'secondary'}
            aria-describedby={inBattle ? reasonId : undefined}
            onClick={turnOff}
          >
            Turn Off
          </Button>
        </div>
      ) : (
        <div
          className={
            waiting
              ? 'grid grid-cols-1 gap-2 [&>div]:w-full'
              : 'flex flex-wrap items-center gap-2'
          }
        >
          {elsewhere && (
            <span className="basis-full">
              Your home network connection is still open for another game.
              Letting a friend join here closes it there.
            </span>
          )}
          {waiting && (
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="font-medium text-amber-200">
                {elsewhere ? 'Closed for This Game' : 'Home Network Closed'}
              </span>
              {addresses.length === 1 && (
                <span className="font-mono">{address}</span>
              )}
            </div>
          )}
          <HomeNetworkSelect
            addresses={addresses}
            picked={picked}
            onPick={setPicked}
            inRow
            unavailableId={reasonId}
          />
          {waiting && addresses.length > 1 && !address && (
            <p id={choiceId}>Choose the network your friends use.</p>
          )}
          {waiting && addresses.length > 0 ? (
            <Disclosure title={title} className="rounded-lg">
              <p id={reasonId}>
                {address && 'Check that your friends use this network. '}
                You’ll get a new code if they need one.
              </p>
              <p>
                Friends rejoin in the same browser. The local room code works
                only on this computer.
              </p>
            </Disclosure>
          ) : (
            addresses.length > 1 &&
            !address && (
              <span id={reasonId}>
                Choose a home network to get a new code.
              </span>
            )
          )}
          <Button
            variant="secondary"
            disabled={address === ''}
            aria-describedby={
              waiting && addresses.length > 1 && !address
                ? `${choiceId} ${reasonId}`
                : waiting || !address
                  ? reasonId
                  : undefined
            }
            onClick={() =>
              void ask({
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${auth.wireToken}`,
                },
                body: JSON.stringify({ address, matchId }),
              })
            }
          >
            {inBattle ? 'Let Friends Back In' : 'Let a Friend Join'}
          </Button>
        </div>
      )}
    </>
  );

  return (
    <section
      ref={panel}
      data-testid="home-door-control"
      data-match-actions={inBattle || undefined}
      aria-label={title}
      className={`border-border-theme bg-surface-deep text-text-theme-secondary shrink-0 border text-sm ${layout} ${pictured ? 'sm:flex sm:items-start sm:justify-between sm:gap-4' : ''}`}
    >
      <div className={inBattle && folded ? 'mx-auto max-w-3xl' : 'min-w-0'}>
        {!folded && (waiting ? isOpen : !(inBattle && friendAway)) && (
          <h2 className="text-text-theme-primary font-semibold">{title}</h2>
        )}
        {folded ? (
          <Disclosure
            title={title}
            className="rounded-lg"
            onOpenChange={(open) => {
              // Keep the invitation above the lobby's sticky launch bar.
              if (open && !inBattle)
                panel.current?.scrollIntoView?.({ block: 'center' });
            }}
          >
            {content}
          </Disclosure>
        ) : (
          content
        )}
        <Notice className="mt-2">
          {error ?? (status.open ? undefined : status.closedBecause)}
        </Notice>
      </div>
      {/* Beside the text on a wide screen, so the seats stay in view. */}
      {pictured && (
        <figure className="flex shrink-0 flex-col gap-1 max-sm:mt-2 sm:w-32 sm:items-center">
          <PictureCode
            text={scanLink(status.url, status.code)}
            label="Picture code with the address and the code"
          />
          <figcaption className="text-xs sm:text-center">
            Or scan this with a phone&rsquo;s camera.
          </figcaption>
        </figure>
      )}
    </section>
  );
}

export function HomeDoorControl({
  matchId,
  auth,
  session,
  friendAway,
  waiting,
}: IHomeDoorControlProps): React.ReactElement | null {
  const lobby = session.lobbyState;
  if (!lobby) return null;
  const inBattle = lobby.status !== 'lobby';
  // In a battle the host role can move to a friend, but not this computer's
  // home network: it stays with whoever hosted first.
  const { playerId } = auth.token;
  const mayOpen =
    lobby.hostPlayerId === playerId ||
    (inBattle && lobby.firstHostPlayerId === playerId);
  if (!mayOpen || isAtHomeDoor()) return null;
  return (
    <HomeDoorPanel
      matchId={matchId}
      auth={auth}
      inBattle={inBattle}
      completed={lobby.status === 'completed'}
      seatsFull={
        !lobby.seats.some((seat) => seat.kind === 'human' && !seat.occupant)
      }
      friendAway={friendAway && lobby.status === 'active'}
      waiting={waiting && friendAway && lobby.status === 'active'}
      playerIds={
        inBattle
          ? lobby.seats.flatMap(({ occupant }) => occupant?.playerId ?? [])
          : undefined
      }
    />
  );
}
