import type { NextRouter } from 'next/router';

import { useCallback, useEffect, useRef } from 'react';

import type { MatchLogPrefixVerdict } from '@/lib/p2p/matchLogPrefix';
import type { IGameSession } from '@/types/gameplay';
import type { IGameplaySessionPort } from '@/types/gameplay/GameplaySessionPort';

import { toast } from '@/components/shared/Toast';
import { useP2PPeerPresence } from '@/hooks/useP2PPeerPresence';
import {
  deriveReconnectRoomCode,
  useP2PReconnectSession,
} from '@/hooks/useP2PReconnectSession';
import { useP2PMirrorStore } from '@/lib/p2p/p2pMirrorStore';
import { GameStatus } from '@/types/gameplay';
import { isUnsavedBattle } from '@/utils/gameplay/unsavedBattles';
import { logger } from '@/utils/logger';
import { decodePathSegment, routeParam } from '@/utils/routeSegments';

interface GameSessionLifecycleParams {
  readonly router: NextRouter;
  readonly routeId: string | null;
  readonly matchId: string | null;
  readonly session: IGameSession | null;
  readonly interactiveSession: IGameplaySessionPort | null;
  readonly isSpectatorMode: boolean;
  readonly isCompletedForRedirect: boolean;
  readonly isCampaignBound: boolean;
  readonly loadSession: (id: string) => Promise<void>;
}

export const ACTIVE_INTERACTIVE_BATTLE_UNLOAD_MESSAGE =
  'Leaving now interrupts the active battle. Your match is saved locally when possible, but recovery may be unavailable in this browser state.';

export function shouldWarnBeforeInteractiveBattleUnload(params: {
  readonly routeId: string | null;
  readonly session: IGameSession | null;
  readonly interactiveSession: IGameplaySessionPort | null;
  readonly isSpectatorMode: boolean;
}): boolean {
  return Boolean(
    params.session &&
    params.interactiveSession &&
    typeof params.routeId === 'string' &&
    !isUnsavedBattle(params.routeId) &&
    !params.isSpectatorMode &&
    params.session.currentState.status !== GameStatus.Completed,
  );
}

function gameSessionIdFromPath(asPath: string): string | null {
  const segments = asPath
    .split('?')[0]
    .split('/')
    .filter(Boolean)
    .map(decodePathSegment);
  const gamesIndex = segments.indexOf('games');
  const gameId = gamesIndex >= 0 ? segments[gamesIndex + 1] : null;
  return gameId && segments.length === gamesIndex + 2 ? gameId : null;
}

export function resolveGameSessionRouteId(
  routeId: string | string[] | undefined,
  asPath: string,
): string | null {
  return routeParam(routeId) ?? gameSessionIdFromPath(asPath);
}

export function useInteractiveBattleBeforeUnloadWarning(
  shouldWarn: boolean,
): void {
  useEffect(() => {
    if (!shouldWarn) return;

    const handleBeforeUnload = (event: BeforeUnloadEvent): string => {
      event.preventDefault();
      event.returnValue = ACTIVE_INTERACTIVE_BATTLE_UNLOAD_MESSAGE;
      return ACTIVE_INTERACTIVE_BATTLE_UNLOAD_MESSAGE;
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [shouldWarn]);
}

function persistSessionArtifact(
  session: IGameSession,
  interactiveSession: IGameplaySessionPort | null,
  attempted: Set<string>,
  persist: () => Promise<unknown>,
  failureMessage: string,
): void {
  attempted.add(session.id);
  // Saves belong to the captured session and must settle even after the
  // page has redirected to victory. A rerender must not cancel or repeat them.
  void (async () => {
    try {
      // The battle another tab went on with is not over: posting the end it had
      // here would close its encounter.
      if (await interactiveSession?.isTaken?.()) return;
      await persist();
    } catch (error) {
      logger.warn(failureMessage, { sessionId: session.id, error });
      toast({ message: failureMessage, variant: 'error' });
    }
  })();
}

export function useGameSessionLifecycle({
  router,
  routeId,
  matchId,
  session,
  interactiveSession,
  isSpectatorMode,
  isCompletedForRedirect,
  isCampaignBound,
  loadSession,
}: GameSessionLifecycleParams): void {
  const matchLogAttempts = useRef(new Set<string>());
  const encounterReplayAttempts = useRef(new Set<string>());
  // The route whose completed battle is saved and then shown as a victory. The
  // battle opened before stays in the store until the route's own is loaded.
  const completedRouteId =
    isCompletedForRedirect &&
    session?.id === routeId &&
    !isUnsavedBattle(routeId)
      ? routeId
      : null;

  const redirectReconnectToLobby = useCallback(
    (reconnectMatchId: string, reason: string) => {
      const roomCode = deriveReconnectRoomCode(reconnectMatchId);
      const target = roomCode
        ? `/gameplay/lobby/${encodeURIComponent(roomCode)}`
        : '/gameplay/games';
      void router.replace(`${target}?error=${encodeURIComponent(reason)}`);
    },
    [router],
  );

  // Recording the divergence is what makes the command dock refuse.
  const recordMirrorDivergence = useCallback(
    (verdict: MatchLogPrefixVerdict) => {
      if (!matchId) return;
      useP2PMirrorStore.getState().recordDivergence(matchId, verdict);
    },
    [matchId],
  );

  useP2PReconnectSession(matchId, {
    redirectToLobby: redirectReconnectToLobby,
    onMirrorPrefixDivergence: recordMirrorDivergence,
  });

  // The hook above checks for the host when the page loads; this one checks
  // for the peer now. Both write the same store field.
  useP2PPeerPresence(matchId);

  useInteractiveBattleBeforeUnloadWarning(
    shouldWarnBeforeInteractiveBattleUnload({
      routeId,
      session,
      interactiveSession,
      isSpectatorMode,
    }),
  );

  useEffect(() => {
    if (routeId) void loadSession(routeId);
  }, [routeId, loadSession]);

  useEffect(() => {
    if (
      !session ||
      completedRouteId === null ||
      matchLogAttempts.current.has(session.id)
    ) {
      return;
    }
    persistSessionArtifact(
      session,
      interactiveSession,
      matchLogAttempts.current,
      async () => {
        const { finalize } = await import('@/lib/combat/combatResolution');
        await finalize(session);
      },
      'Failed to save match log. Battle results are still available.',
    );
  }, [session, interactiveSession, completedRouteId]);

  useEffect(() => {
    if (
      !session?.config.encounterId ||
      completedRouteId === null ||
      encounterReplayAttempts.current.has(session.id)
    ) {
      return;
    }
    persistSessionArtifact(
      session,
      interactiveSession,
      encounterReplayAttempts.current,
      async () => {
        const { persistEncounterFromSession } =
          await import('@/pages-modules/gameplay/games/persistEncounterFromSession');
        const result = await persistEncounterFromSession(session);
        if (!result.ok) {
          throw new Error(
            `Replay save failed (${result.status ?? 'network error'})`,
            { cause: result.error },
          );
        }
      },
      'Failed to save encounter replay. Battle results are still available.',
    );
  }, [session, interactiveSession, completedRouteId]);

  useEffect(() => {
    // A watched battle shows its results where it is.
    if (completedRouteId !== null && !isCampaignBound && !isSpectatorMode) {
      void router.replace(`/gameplay/games/${completedRouteId}/victory`);
    }
  }, [completedRouteId, isCampaignBound, isSpectatorMode, router]);
}
