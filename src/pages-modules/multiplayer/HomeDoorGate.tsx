/**
 * What a friend who came through the home door sees: the battle's lobby, with
 * an identity of their own, and nothing else. Everyone else gets the page as
 * it is. The door's server refuses the rest by itself; this only says so.
 */
import { useRouter } from 'next/router';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { useBattleViewport } from '@/components/common/BattleViewport';
import { Button, LoadingState, Notice } from '@/components/ui';
import { decodeTokenFromWire } from '@/types/multiplayer/Player';

import { storeMultiplayerToken } from './multiplayerAuthTokenStore';

/** The door sets this cookie when it admits someone. It grants nothing. */
function isAtHomeDoor(): boolean {
  return /(^|; )mekstation_door=1(;|$)/.test(document.cookie);
}

const noSubscription = (): (() => void) => () => undefined;

/** Ask the door for this guest's player and keep it where the lobby reads. */
async function takeIdentity(roomCode: string): Promise<void> {
  const res = await fetch('/api/door/identity', { method: 'POST' });
  if (!res.ok) throw new Error('refused');
  const data = (await res.json()) as {
    token: string;
    displayName: string;
    matchId: string;
  };
  const token = decodeTokenFromWire(data.token);
  if (!token) throw new Error('malformed');
  storeMultiplayerToken(
    roomCode,
    { wireToken: data.token, token, displayName: data.displayName },
    data.matchId,
  );
}

/** Leave this app screen: the door sends a guest on to their battle. */
function BackToBattle(): React.ReactElement {
  return (
    <Button onClick={() => window.location.assign('/')}>
      Back to the Battle
    </Button>
  );
}

function HomeDoorGuest({
  children,
}: {
  readonly children: React.ReactNode;
}): React.ReactElement {
  // No application navigation: a guest has nowhere else to go.
  useBattleViewport();
  const router = useRouter();
  const roomCode =
    router.pathname === '/multiplayer/lobby/[roomCode]' &&
    typeof router.query.roomCode === 'string'
      ? router.query.roomCode
      : null;
  const [ready, setReady] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!roomCode) return;
    let cancelled = false;
    setFailed(false);
    takeIdentity(roomCode).then(
      () => !cancelled && setReady(roomCode),
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [roomCode]);

  if (router.pathname !== '/multiplayer/lobby/[roomCode]') {
    return (
      <Notice tone="info" className="m-4" action={<BackToBattle />}>
        From another computer you can only play the battle you were invited to.
        Joining a co-op campaign from another computer is not possible yet.
      </Notice>
    );
  }
  if (failed) {
    return (
      <Notice tone="warning" className="m-4" action={<BackToBattle />}>
        This computer could not get back into the battle. Ask the host for the
        address and a new code.
      </Notice>
    );
  }
  if (!roomCode || ready !== roomCode) {
    return <LoadingState message="Joining the battle..." />;
  }
  return <>{children}</>;
}

export function HomeDoorGate({
  children,
}: {
  readonly children: React.ReactNode;
}): React.ReactElement {
  const atDoor = useSyncExternalStore(
    noSubscription,
    isAtHomeDoor,
    () => false,
  );
  return atDoor ? <HomeDoorGuest>{children}</HomeDoorGuest> : <>{children}</>;
}
