/**
 * The host's control for letting a friend on another computer at home join
 * this battle or co-op campaign: the address and code to read out or scan, who
 * is connected, and Turn Off. It talks to `/api/multiplayer/home-door`, which
 * only answers this computer.
 */
import { useState } from 'react';

import { Button, Notice } from '@/components/ui';
import { scanLink } from '@/lib/multiplayer/homeDoorStatus';
import { normalizeRoomCode } from '@/lib/p2p/roomCodes';

import { HomeNetworkSelect, homeAddress } from './HomeNetworkSelect';
import { PictureCode } from './PictureCode';
import { useHomeDoor } from './useHomeDoor';

export interface IHomeDoorControlProps {
  /** The lobby's room code. */
  readonly room: string;
  /** The viewer's own sign-in; only the host's is shown the control. */
  readonly auth: {
    readonly wireToken: string;
    readonly token: { readonly playerId: string };
  };
  /** Once the battle runs: one row, and nothing while the door is shut. */
  readonly session: {
    readonly lobbyState: {
      readonly hostPlayerId: string;
      readonly status: string;
    } | null;
  };
}

export function HomeDoorPanel({
  room,
  auth,
  inBattle = false,
}: {
  readonly room: string;
  readonly auth: Pick<IHomeDoorControlProps['auth'], 'wireToken'>;
  /** One row, and nothing while the door is shut. */
  readonly inBattle?: boolean;
}): React.ReactElement | null {
  const { state, error, ask } = useHomeDoor();
  const [picked, setPicked] = useState('');
  if (!state) return null;
  const { addresses, status } = state;
  // Open for designs only is shut as far as a game goes, and the address and
  // code of another game are of no use here.
  const isOpen = status.open && status.roomCode === normalizeRoomCode(room);
  const elsewhere = status.open && !isOpen && status.roomCode !== '';
  const designs = status.open ? status.designs.length : 0;
  if (inBattle && !isOpen && !elsewhere) {
    // Nothing to offer here, but a door that closed itself still says why.
    return !status.open && status.closedBecause ? (
      <Notice tone="warning" className="shrink-0">
        {status.closedBecause}
      </Notice>
    ) : null;
  }
  const turnOff = () => void ask({ method: 'DELETE' });
  const address = homeAddress(addresses, picked);
  const designsEnd = designs > 0 && (
    <span>
      {`Turning off also ends ${designs === 1 ? 'the link' : 'the links'} to ${designs} shared ${designs === 1 ? 'design' : 'designs'}.`}
    </span>
  );

  return (
    <section
      data-testid="home-door-control"
      aria-label="Home Network"
      className={`border-border-theme bg-surface-deep text-text-theme-secondary shrink-0 border text-sm ${inBattle ? 'px-2 py-1' : 'mb-4 rounded-lg p-3'}`}
    >
      {!inBattle && (
        <>
          <h2 className="text-text-theme-primary font-semibold">
            Home Network
          </h2>
          <p className="mb-2">
            Only people on your home network who have the code can join.
          </p>
        </>
      )}
      {isOpen ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            Address{' '}
            <span className="text-text-theme-primary font-mono select-all">
              {status.url}
            </span>
          </span>
          <span>
            Code{' '}
            <span className="text-text-theme-primary font-mono text-base select-all">
              {`${status.code.slice(0, 4)} ${status.code.slice(4)}`}
            </span>
          </span>
          <span>
            {status.guests.length === 0
              ? 'Nobody has joined yet.'
              : status.guests
                  .map(
                    (guest) =>
                      `${guest.displayName} (${guest.connected ? 'connected' : 'away'})`,
                  )
                  .join(', ')}
          </span>
          {designsEnd}
          {!inBattle && status.guests.length === 0 && (
            <span>
              {`If the address does not open on the other device, let MekStation (port ${status.port}) through this computer’s firewall.`}
            </span>
          )}
          <Button onClick={turnOff}>Turn Off</Button>
          {!inBattle && (
            <figure className="mt-2 basis-full">
              <PictureCode
                text={scanLink(status.url, status.code)}
                label="Picture code with the address and the code"
              />
              <figcaption className="mt-1">
                Or scan this with a phone&rsquo;s camera.
              </figcaption>
            </figure>
          )}
        </div>
      ) : inBattle ? (
        // Perhaps for this very battle: a host who came back by the match
        // itself has no room code to compare.
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>Your home network connection is open.</span>
          {designsEnd}
          <Button onClick={turnOff}>Turn Off</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          {elsewhere && (
            <span className="basis-full">
              Your home network connection is still open for another game.
              Letting a friend join here closes it there.
            </span>
          )}
          <HomeNetworkSelect
            addresses={addresses}
            picked={picked}
            onPick={setPicked}
          />
          <Button
            disabled={address === ''}
            onClick={() =>
              void ask({
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${auth.wireToken}`,
                },
                body: JSON.stringify({ address, roomCode: room }),
              })
            }
          >
            Let a Friend Join
          </Button>
        </div>
      )}
      <Notice className="mt-2">
        {error ?? (status.open ? undefined : status.closedBecause)}
      </Notice>
    </section>
  );
}

export function HomeDoorControl({
  room,
  auth,
  session,
}: IHomeDoorControlProps): React.ReactElement | null {
  const lobby = session.lobbyState;
  if (lobby?.hostPlayerId !== auth.token.playerId) return null;
  const inBattle = lobby.status !== 'lobby';
  return <HomeDoorPanel room={room} auth={auth} inBattle={inBattle} />;
}
