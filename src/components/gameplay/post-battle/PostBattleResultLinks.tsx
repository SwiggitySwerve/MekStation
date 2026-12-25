/**
 * Post-Battle Result Links
 *
 * Shared secondary navigation for the post-battle screens
 * (`/gameplay/games/[id]/victory` and `/gameplay/matches/[id]`):
 * - "Watch Replay" opens the durable replay route for the match.
 * - "Quick Game Results" returns to `/gameplay/quick` only when the
 *   persisted Quick Game's active tactical session is this match, so the
 *   quick-game page reconciles exactly this result.
 *
 * The links component is presentational; the store read lives in
 * `useIsActiveQuickGameMatch` so callers decide where state is read.
 */

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { buttonClasses } from '@/components/ui';

const QUICK_GAME_RESULTS_HREF = '/gameplay/quick';

/** Canonical durable replay route for a match id. */
export function matchReplayHref(matchId: string): string {
  return `/gameplay/games/${encodeURIComponent(matchId)}/replay`;
}

/**
 * True only when the persisted Quick Game's active tactical session id
 * equals `matchId`. An empty id never matches. The store brings the battle
 * engine with it, so it is fetched after the page is drawn.
 */
export function useIsActiveQuickGameMatch(matchId: string): boolean {
  const [activeId, setActiveId] = useState<string | null>(null);
  useEffect(() => {
    let isOpen = true;
    let unsubscribe: (() => void) | undefined;
    void import('@/stores/useQuickGameStore').then(({ useQuickGameStore }) => {
      if (!isOpen) return;
      const read = (): void =>
        setActiveId(
          useQuickGameStore.getState().game?.activeTacticalSession?.id ?? null,
        );
      read();
      unsubscribe = useQuickGameStore.subscribe(read);
    });
    return () => {
      isOpen = false;
      unsubscribe?.();
    };
  }, []);
  return Boolean(matchId) && activeId === matchId;
}

export interface PostBattleResultLinksProps {
  /** Match / session id from the route. */
  readonly matchId: string;
  /** Show the "Quick Game Results" link (see `useIsActiveQuickGameMatch`). */
  readonly showQuickGameResults?: boolean;
  /** Test id prefix, e.g. `victory` or `match-report`. */
  readonly testIdPrefix: string;
}

const LINK_CLASS = buttonClasses('ghost');

export function PostBattleResultLinks({
  matchId,
  showQuickGameResults = false,
  testIdPrefix,
}: PostBattleResultLinksProps): React.ReactElement | null {
  if (!matchId) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {showQuickGameResults ? (
        <Link
          prefetch={false}
          href={QUICK_GAME_RESULTS_HREF}
          className={LINK_CLASS}
          data-testid={`${testIdPrefix}-quick-game-results`}
        >
          Quick Game Results
        </Link>
      ) : null}
      <Link
        prefetch={false}
        href={matchReplayHref(matchId)}
        className={LINK_CLASS}
        data-testid={`${testIdPrefix}-watch-replay`}
      >
        Watch Replay
      </Link>
    </div>
  );
}
