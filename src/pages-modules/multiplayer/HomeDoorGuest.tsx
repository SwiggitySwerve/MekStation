/**
 * What a friend who came through the home door sees: the battle's lobby, or
 * the co-op campaign and its battles, with an identity of their own, and
 * nothing else. Everyone else gets the page as it is. The door's server
 * refuses the rest by itself; this only says so.
 */
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import { useBattleViewport } from '@/components/common/BattleViewport';
import { LoadingState, Notice } from '@/components/ui';
import {
  clearCoopCampaignToken,
  readCoopCampaignToken,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

import { joinCoopCampaign } from '../gameplay/campaigns/joinCoopCampaign';
import { BackToGame } from './BackToGame';
import { guestSeat, type IGuestSeat } from './homeDoorIdentity';
import { HomeDoorReturn } from './HomeDoorReturn';
import { storeMultiplayerToken } from './multiplayerAuthTokenStore';

/** A guest's token lives six hours; a new one is taken well before that. */
const RENEW_MS = 60 * 60 * 1000;

async function takeSeat(
  signal: AbortSignal,
  expectedMatch?: string,
  expectedPlayer?: string,
): Promise<IGuestSeat> {
  const seat = await guestSeat(signal);
  if (
    !seat ||
    signal.aborted ||
    (expectedMatch && seat.matchId !== expectedMatch) ||
    (expectedPlayer && seat.token.playerId !== expectedPlayer)
  )
    throw new Error('refused');
  const { matchId, roomCode, displayName, wireToken, token } = seat;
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
  const confirmed =
    typeof router.query.game === 'string' ? router.query.game : undefined;

  useEffect(() => {
    if (!router.isReady) return;
    const attempt = new AbortController();
    const { signal } = attempt;
    let renewal: ReturnType<typeof setInterval> | undefined;
    const enter = async (): Promise<void> => {
      const taken = await takeSeat(signal, confirmed);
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
      if (signal.aborted) return;
      setSeat(taken);
      // The host may later open a different battle on this address.
      renewal = setInterval(
        () =>
          void takeSeat(signal, taken.matchId, taken.token.playerId).catch(
            () => undefined,
          ),
        RENEW_MS,
      );
    };
    enter().catch(() => !signal.aborted && setFailed(true));
    return () => {
      attempt.abort();
      clearInterval(renewal);
    };
  }, [store, router.isReady, confirmed]);

  if (failed) return <HomeDoorReturn matchId={confirmed} />;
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
