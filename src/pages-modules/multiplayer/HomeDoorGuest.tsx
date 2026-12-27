/**
 * What a friend who came through the home door sees: the battle's lobby, or
 * the co-op campaign and its battles, with an identity of their own, and
 * nothing else. Everyone else gets the page as it is. The door's server
 * refuses the rest by itself; this only says so.
 */
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import { useBattleViewport } from '@/components/common/BattleViewport';
import { onOpenGame } from '@/components/multiplayer/gameTab';
import { LoadingState, Notice } from '@/components/ui';
import {
  clearCoopCampaignToken,
  readCoopCampaignToken,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { homeEntry } from '@/lib/multiplayer/homeDoorStatus';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { getCoopMatchId } from '@/types/campaign/CoopSession';
import { RECONNECT_MAX_MS } from '@/types/multiplayer/Protocol';
import { isValidUUID } from '@/utils/uuid';

import { joinCoopCampaign } from '../gameplay/campaigns/joinCoopCampaign';
import { BackToGame } from './BackToGame';
import { guestSeat, type IGuestSeat } from './homeDoorIdentity';
import { HomeDoorReturn, navigateHomeEntry } from './HomeDoorReturn';
import { storeMultiplayerToken } from './multiplayerAuthTokenStore';

/** A guest's token lives six hours; a new one is taken well before that. */
const RENEW_MS = 60 * 60 * 1000;

async function takeSeat(
  signal: AbortSignal,
  expectedMatch?: string,
  expectedPlayer?: string,
): Promise<IGuestSeat | null> {
  const seat = await guestSeat(signal);
  if (
    !seat ||
    signal.aborted ||
    (expectedMatch && seat.matchId !== expectedMatch) ||
    (expectedPlayer && seat.token.playerId !== expectedPlayer)
  )
    return null;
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
  const [problem, setProblem] = useState<'waiting' | 'refused' | null>(null);
  const { game, roomCode } = router.query;
  // Running battles replace the reusable room code with the match id.
  const confirmed =
    typeof game === 'string'
      ? game
      : typeof roomCode === 'string' && isValidUUID(roomCode)
        ? roomCode
        : undefined;

  const bareCode = router.pathname === '/multiplayer/lobby/[roomCode]';

  // The friend's own MekStation reuses this tab, whatever it shows now.
  useEffect(() => onOpenGame((url) => navigateHomeEntry(url, 'replace')), []);

  useEffect(() => {
    if (!router.isReady) return;
    const attempt = new AbortController();
    const { signal } = attempt;
    let renewal: ReturnType<typeof setInterval> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const enter = async (): Promise<void> => {
      const taken = await takeSeat(signal, confirmed);
      if (signal.aborted) return;
      if (!taken) {
        setProblem('refused');
        return;
      }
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
      setProblem(null);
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
    const check = () => {
      void enter().catch(() => {
        if (signal.aborted) return;
        // Retry only a known destination. A bare room code can be reassigned.
        if (!confirmed && bareCode) return setProblem('refused');
        setProblem('waiting');
        retry = setTimeout(check, RECONNECT_MAX_MS);
      });
    };
    check();
    return () => {
      attempt.abort();
      clearTimeout(retry);
      clearInterval(renewal);
    };
  }, [store, router.isReady, confirmed, bareCode]);

  // A restart can promote a lobby to a battle URL while the first read is in flight.
  // Resolve the new page through the door. The old room's storage is unrelated.
  const moved =
    router.isReady &&
    !problem &&
    seat &&
    !seat.campaignId &&
    router.pathname === '/multiplayer/lobby/[roomCode]' &&
    seat.matchId === confirmed &&
    seat.roomCode !== roomCode;
  useEffect(() => {
    if (moved && confirmed) navigateHomeEntry(homeEntry(confirmed), 'replace');
  }, [moved, confirmed]);

  if (problem)
    return (
      <HomeDoorReturn
        reason={problem}
        matchId={confirmed}
        roomCode={typeof roomCode === 'string' ? roomCode : undefined}
      />
    );
  if (!seat || !router.isReady || (confirmed && seat.matchId !== confirmed)) {
    return <LoadingState message="Joining the game..." />;
  }
  if (!isGamePage(seat, router)) {
    return (
      <Notice
        tone="info"
        className="m-4"
        action={<BackToGame matchId={confirmed ?? seat.matchId} />}
      >
        {moved
          ? 'Opening your battle…'
          : 'From another computer you can only play the game you were invited to.'}
      </Notice>
    );
  }
  return <>{children}</>;
}
