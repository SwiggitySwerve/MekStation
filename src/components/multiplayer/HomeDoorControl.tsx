/**
 * The host's control for letting a friend on another computer at home join
 * this battle or co-op campaign: the address and code to read out, who is connected, and Turn
 * Off. It talks to `/api/multiplayer/home-door`, which only answers this
 * computer.
 */
import { useCallback, useEffect, useState } from 'react';

import type { IHomeDoorStatus } from '@/lib/multiplayer/homeDoorStatus';

import { Button, Notice, Select } from '@/components/ui';

const URL_PATH = '/api/multiplayer/home-door';
const REFRESH_MS = 2000;

interface IDoorState {
  readonly addresses: readonly { name: string; address: string }[];
  readonly status: IHomeDoorStatus;
}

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

function useHomeDoor() {
  const [state, setState] = useState<IDoorState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ask = useCallback(async (init?: RequestInit): Promise<void> => {
    try {
      const res = await fetch(URL_PATH, { cache: 'no-store', ...init });
      const data = (await res.json()) as IDoorState & { error?: string };
      if (!res.ok) {
        if (init) setError(data.error ?? 'That did not work.');
        return;
      }
      setState(data);
      if (init) setError(null);
    } catch {
      if (init) setError('The server did not answer.');
    }
  }, []);

  useEffect(() => {
    void ask();
    const timer = setInterval(() => void ask(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [ask]);

  return { state, error, ask };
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
  if (inBattle && !status.open) {
    // Nothing to offer here, but a door that closed itself still says why.
    return status.closedBecause ? (
      <Notice tone="warning" className="shrink-0">
        {status.closedBecause}
      </Notice>
    ) : null;
  }
  const turnOff = () => void ask({ method: 'DELETE' });
  const address =
    addresses.length === 1 ? (addresses[0]?.address ?? '') : picked;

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
      {status.open ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {status.roomCode !== room && <span>Open for another game.</span>}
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
          <Button onClick={turnOff}>Turn Off</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          {addresses.length > 1 && (
            <Select
              label="Network"
              value={picked}
              onChange={(event) => setPicked(event.target.value)}
              placeholder="Choose Your Home Network"
              options={addresses.map((entry) => ({
                value: entry.address,
                label: `${entry.name}: ${entry.address}`,
              }))}
            />
          )}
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
          {addresses.length === 0 && (
            <span>This computer has no home network address.</span>
          )}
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
  const inBattle = lobby.status === 'active';
  return <HomeDoorPanel room={room} auth={auth} inBattle={inBattle} />;
}
