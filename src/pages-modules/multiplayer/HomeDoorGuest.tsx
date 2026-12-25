/**
 * What a friend who came through the home door sees: the battle's lobby, or
 * the co-op campaign and its battles, with an identity of their own, and
 * nothing else. Everyone else gets the page as it is. The door's server
 * refuses the rest by itself; this only says so.
 */
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import { useBattleViewport } from '@/components/common/BattleViewport';
import { Button, LoadingState, Notice } from '@/components/ui';
import {
  clearCoopCampaignToken,
  readCoopCampaignToken,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { getCoopMatchId } from '@/types/campaign/CoopSession';
import {
  decodeTokenFromWire,
  type IPlayerToken,
} from '@/types/multiplayer/Player';

import { joinCoopCampaign } from '../gameplay/campaigns/joinCoopCampaign';
import { storeMultiplayerToken } from './multiplayerAuthTokenStore';

/** A guest's token lives six hours; a new one is taken well before that. */
const RENEW_MS = 60 * 60 * 1000;

/** Who this guest is, and the game the door is open for. */
interface IGuestSeat {
  readonly wireToken: string;
  readonly token: IPlayerToken;
  readonly displayName: string;
  readonly matchId: string;
  readonly roomCode: string;
  readonly campaignId?: string;
}

/** Ask the door for this guest's player and keep it where the pages read. */
async function takeSeat(): Promise<IGuestSeat> {
  const res = await fetch('/api/door/identity', { method: 'POST' });
  if (!res.ok) throw new Error('refused');
  const { token: wireToken, ...data } = (await res.json()) as Omit<
    IGuestSeat,
    'token' | 'wireToken'
  > & { readonly token: string };
  const token = decodeTokenFromWire(wireToken);
  if (!token) throw new Error('malformed');
  const seat = { ...data, wireToken, token };
  const { matchId, roomCode, displayName } = seat;
  if (!seat.campaignId) {
    storeMultiplayerToken(roomCode, { wireToken, token, displayName }, matchId);
    return seat;
  }
  const { playerId } = token;
  const earlier = readCoopCampaignToken(matchId);
  // Somebody else joined from this browser before; the door knows them no more.
  if (earlier && earlier.playerId !== playerId) clearCoopCampaignToken(matchId);
  storeCoopCampaignToken({ matchId, playerId, wireToken, displayName });
  return seat;
}

/** Whether this page belongs to the game the guest was let in for. */
function isGamePage(
  { roomCode, campaignId }: IGuestSeat,
  { pathname, query }: ReturnType<typeof useRouter>,
): boolean {
  if (!campaignId)
    return (
      pathname === '/multiplayer/lobby/[roomCode]' &&
      query.roomCode === roomCode
    );
  return (
    pathname.startsWith('/gameplay/encounters/[id]') ||
    (pathname.startsWith('/gameplay/campaigns/[id]') && query.id === campaignId)
  );
}

/** Leave this app screen: the door sends a guest on to their game. */
function BackToGame(): React.ReactElement {
  return (
    <Button onClick={() => window.location.assign('/')}>
      Back to the Game
    </Button>
  );
}

export function HomeDoorGuest({
  children,
}: {
  readonly children: React.ReactNode;
}): React.ReactElement {
  // No application navigation: a guest has nowhere else to go.
  useBattleViewport();
  const router = useRouter();
  const store = useCampaignStore();
  const [seat, setSeat] = useState<IGuestSeat | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const attempt = new AbortController();
    const { signal } = attempt;
    const enter = async (): Promise<void> => {
      const taken = await takeSeat();
      const held = store.getState().campaign;
      const joined =
        held?.id === taken.campaignId &&
        held?.coopSession?.mode === 'guest' &&
        getCoopMatchId(held.coopSession) === taken.matchId;
      if (taken.campaignId && !joined)
        await joinCoopCampaign({
          store,
          roomCode: taken.roomCode,
          auth: taken,
          signal,
        });
      if (!signal.aborted) setSeat(taken);
    };
    enter().catch(() => !signal.aborted && setFailed(true));
    const renewal = setInterval(
      () => void takeSeat().catch(() => undefined),
      RENEW_MS,
    );
    return () => {
      attempt.abort();
      clearInterval(renewal);
    };
  }, [store]);

  if (failed) {
    return (
      <Notice tone="warning" className="m-4" action={<BackToGame />}>
        This computer could not get back into the game. Ask the host for the
        address and a new code.
      </Notice>
    );
  }
  if (!seat || !router.isReady) {
    return <LoadingState message="Joining the game..." />;
  }
  if (!isGamePage(seat, router)) {
    return (
      <Notice tone="info" className="m-4" action={<BackToGame />}>
        From another computer you can only play the game you were invited to.
      </Notice>
    );
  }
  return <>{children}</>;
}
