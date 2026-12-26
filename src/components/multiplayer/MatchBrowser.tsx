/**
 * The open lobbies, one row each with a Join button that opens the same page
 * as a room code, and the running matches with a Watch link. A running match
 * has no room code, so its link carries the match id.
 *
 * The list is read again on an interval and on request, so a lobby that fills
 * up or launches leaves it.
 */
import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';

import type {
  IJoinableLobby,
  ISpectatableMatch,
} from '@/lib/multiplayer/server/joinableLobbies';

import {
  Button,
  buttonClasses,
  DataTable,
  EmptyState,
  LoadingState,
  Notice,
  type DataColumn,
} from '@/components/ui';
import {
  rememberRunningMatches,
  runningMatchName,
} from '@/lib/multiplayer/client/runningMatches';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { loadJson, requestOk } from '@/utils/loadJson';

import { teamSize } from './teamSize';

// =============================================================================
// Constants
// =============================================================================

/** Auto-refresh cadence for the joinable-lobby list (design D7). */
const MATCH_BROWSER_REFRESH_MS = 15_000;

// =============================================================================
// Types
// =============================================================================

export interface IMatchBrowserProps {
  /**
   * Bearer token for the authenticated `GET /api/multiplayer/lobbies`
   * request. When `null` the browser asks the player to sign in
   * rather than fetching — discovery is gated like every other
   * multiplayer endpoint.
   */
  readonly wireToken: string | null;
  /**
   * Choose a lobby immediately. The hub waits for any home connection
   * before navigating, and only opens the player's latest choice.
   */
  readonly onJoinLobby: (
    roomCode: string,
    prepare?: () => Promise<unknown>,
  ) => void | Promise<void>;
  /** Give the hub the same immediate choice for Return and Watch. */
  readonly onFollowLink?: (path: string) => void;
  /** Override the auto-refresh cadence; `0` disables the interval. */
  readonly refreshMs?: number;
}

type LoadState = 'idle' | 'loading' | 'ready' | 'error';

// =============================================================================
// Columns
// =============================================================================

const NAMES = 'w-full [overflow-wrap:anywhere]';

const HOST: DataColumn<IJoinableLobby> = {
  key: 'host',
  header: 'Host',
  className: NAMES,
  cell: ({ hostDisplayName }) => hostDisplayName,
};

/** Two matches of the same host differ by who plays or by when. */
const PLAYERS: DataColumn<ISpectatableMatch> = {
  key: 'players',
  header: 'Players',
  className: NAMES,
  cell: (match) => {
    const { players, created } = runningMatchName(match);
    return (
      <>
        {players}
        <span className="text-text-theme-secondary block">{created}</span>
        {match.resumeHome && (
          <span className="text-text-theme-secondary block">
            Reopens your home connection.
          </span>
        )}
      </>
    );
  },
};

const SIZE: DataColumn<Pick<IJoinableLobby, 'layout'>> = {
  key: 'size',
  header: 'Size',
  className: 'whitespace-nowrap',
  cell: ({ layout }) => teamSize(defaultSeats(layout)),
};

const FREE_SEATS: DataColumn<IJoinableLobby> = {
  key: 'free',
  header: 'Open Seats',
  numeric: true,
  className: 'whitespace-nowrap',
  cell: ({ occupancy }) => occupancy.openHumanSeats,
};

// =============================================================================
// Component
// =============================================================================

/**
 * The match browser. Fetches joinable lobbies, renders one row per
 * lobby with a Join button, refreshes on an interval + on demand, and
 * shows an empty state (not an error) when no lobbies are open.
 */
export function MatchBrowser({
  wireToken,
  onJoinLobby,
  onFollowLink,
  refreshMs = MATCH_BROWSER_REFRESH_MS,
}: IMatchBrowserProps): React.ReactElement {
  const [lobbies, setLobbies] = useState<readonly IJoinableLobby[]>([]);
  const [running, setRunning] = useState<readonly ISpectatableMatch[]>([]);
  const [state, setState] = useState<LoadState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [resuming, setResuming] = useState(false);
  const [unavailable, setUnavailable] = useState<{
    matchId: string;
    reason: string;
  } | null>(null);

  async function resume(matchId: string) {
    if (!wireToken || resuming) return;
    setResuming(true);
    setUnavailable(null);
    const failed = 'The home connection could not be reopened';
    try {
      await onJoinLobby(matchId, () =>
        requestOk(failed, '/api/multiplayer/home-door', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${wireToken}`,
          },
          body: JSON.stringify({ matchId, resume: true }),
        }),
      );
    } catch (error) {
      setUnavailable({
        matchId,
        reason: error instanceof Error ? error.message : failed,
      });
    } finally {
      setResuming(false);
    }
  }

  /**
   * Fetch the joinable-lobby list. A failure surfaces as an error
   * state; an empty list is a normal `ready` state with zero rows (the
   * empty-state branch, not an error — per the spec scenario).
   */
  const refresh = useCallback(async () => {
    if (!wireToken) return;
    setState((prev) => (prev === 'ready' ? 'ready' : 'loading'));
    setError(null);
    try {
      const data = await loadJson<{
        lobbies: readonly IJoinableLobby[];
        spectatable: readonly ISpectatableMatch[];
      }>(
        'The open matches could not be loaded',
        '/api/multiplayer/lobbies?include=spectatable',
        { headers: { Authorization: `Bearer ${wireToken}` } },
      );
      setLobbies(data.lobbies);
      setRunning(data.spectatable);
      rememberRunningMatches(data.spectatable);
      setState('ready');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load lobbies');
      setState('error');
    }
  }, [wireToken]);

  // Initial fetch + auto-refresh interval (design D7). The interval is
  // cleared on unmount and re-armed if `refreshMs` / token changes.
  useEffect(() => {
    if (!wireToken) return;
    void refresh();
    if (refreshMs <= 0) return;
    const timer = setInterval(() => {
      void refresh();
    }, refreshMs);
    return () => clearInterval(timer);
  }, [refresh, refreshMs, wireToken]);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  if (!wireToken) {
    return (
      <section data-testid="match-browser">
        <h2 className="text-text-theme-primary text-lg font-semibold">
          Open Lobbies
        </h2>
        <p className="text-text-theme-secondary mt-1 text-sm">
          Sign in to see them.
        </p>
      </section>
    );
  }

  return (
    <section data-testid="match-browser">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-text-theme-primary text-lg font-semibold">
          Open Lobbies
        </h2>
        <Button
          variant="ghost"
          // The word, not its frame, ends at the edge of the list.
          className="-mr-3"
          data-testid="match-browser-refresh"
          onClick={() => {
            void refresh();
          }}
          disabled={state === 'loading'}
        >
          Refresh
        </Button>
      </div>

      {state === 'error' && (
        <Notice data-testid="match-browser-error" className="mb-3">
          {error}
        </Notice>
      )}

      {state === 'ready' && lobbies.length === 0 && (
        <EmptyState
          data-testid="match-browser-empty"
          title="No Open Lobbies"
          message="Create a match and send your friends its room code."
        />
      )}

      {state === 'loading' && lobbies.length === 0 && (
        <LoadingState
          data-testid="match-browser-loading"
          message="Loading open lobbies…"
        />
      )}

      {lobbies.length > 0 && (
        <div data-testid="match-browser-list">
          <DataTable
            label="Open Lobbies"
            rows={lobbies}
            rowKey={({ matchId }) => matchId}
            rowProps={() => ({ 'data-testid': 'match-browser-row' })}
            columns={[
              HOST,
              SIZE,
              FREE_SEATS,
              {
                key: 'join',
                header: 'Action',
                hideHeader: true,
                className: '!py-1 text-right',
                cell: (lobby) => (
                  <Button
                    data-testid="match-browser-join"
                    aria-label={`Join ${lobby.hostDisplayName}'s Lobby`}
                    onClick={() => onJoinLobby(lobby.roomCode)}
                  >
                    Join
                  </Button>
                ),
              },
            ]}
          />
        </div>
      )}

      {running.length > 0 && (
        <>
          <h2 className="text-text-theme-primary mt-6 mb-2 text-lg font-semibold">
            Running Matches
          </h2>
          {unavailable && (
            <Notice
              tone="warning"
              className="mb-2"
              action={
                <Button onClick={() => onJoinLobby(unavailable.matchId)}>
                  Open on This Computer
                </Button>
              }
            >
              {unavailable.reason}
            </Notice>
          )}
          <DataTable
            label="Running Matches"
            rows={running}
            rowKey={({ matchId }) => matchId}
            rowProps={() => ({ 'data-testid': 'match-browser-running-row' })}
            columns={[
              PLAYERS,
              SIZE,
              {
                key: 'watch',
                header: 'Action',
                hideHeader: true,
                className: '!py-1 text-right',
                cell: (match) => {
                  const { players, created } = runningMatchName(match);
                  if (match.resumeHome)
                    return (
                      <Button
                        aria-label={`Resume Battle ${players}, ${created}, on your home network`}
                        onClick={() => void resume(match.matchId)}
                        disabled={resuming}
                      >
                        {resuming ? 'Resuming…' : 'Resume Battle'}
                      </Button>
                    );
                  const [page, word, label] = match.own
                    ? ['lobby', 'Return', 'Return to']
                    : ['spectate', 'Watch', 'Watch'];
                  const path = `/multiplayer/${page}/${encodeURIComponent(match.matchId)}`;
                  return (
                    <Link
                      href={path}
                      onNavigate={() => onFollowLink?.(path)}
                      aria-label={`${label} ${players}, ${created}`}
                      className={buttonClasses('secondary')}
                    >
                      {word}
                    </Link>
                  );
                },
              },
            ]}
          />
        </>
      )}
    </section>
  );
}
