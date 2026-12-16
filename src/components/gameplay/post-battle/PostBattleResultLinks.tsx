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
 *
 * @spec openspec/specs/combat-analytics/spec.md
 * @spec openspec/specs/quick-session/spec.md
 */

import Link from 'next/link';

import { useQuickGameStore } from '@/stores/useQuickGameStore';

export const QUICK_GAME_RESULTS_HREF = '/gameplay/quick';

/** Canonical durable replay route for a match id. */
export function matchReplayHref(matchId: string): string {
  return `/gameplay/games/${encodeURIComponent(matchId)}/replay`;
}

/**
 * True only when the persisted Quick Game's active tactical session id
 * equals `matchId`. An empty id never matches.
 */
export function useIsActiveQuickGameMatch(matchId: string): boolean {
  const activeId = useQuickGameStore(
    (state) => state.game?.activeTacticalSession?.id ?? null,
  );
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

const LINK_CLASS =
  'text-text-theme-secondary inline-flex min-h-[44px] items-center px-3 py-2 text-sm hover:underline';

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
          href={QUICK_GAME_RESULTS_HREF}
          className={LINK_CLASS}
          data-testid={`${testIdPrefix}-quick-game-results`}
        >
          Quick Game Results
        </Link>
      ) : null}
      <Link
        href={matchReplayHref(matchId)}
        className={LINK_CLASS}
        data-testid={`${testIdPrefix}-watch-replay`}
      >
        Watch Replay
      </Link>
    </div>
  );
}
