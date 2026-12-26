/**
 * The open lobbies, one row each with a Join button that opens the same page
 * as a room code, and the running matches with a Watch link. A running match
 * has no room code, so its link carries the match id.
 *
 * The list is read again on an interval and on request, so a lobby that fills
 * up or launches leaves it.
 */
import Link from 'next/link';
import React, { useCallback, useEffect, useId, useState } from 'react';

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
import { KindSign } from '@/components/ui/LogKind';
import {
  rememberRunningMatches,
  runningMatchName,
} from '@/lib/multiplayer/client/runningMatches';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { loadJson, refusalText, sendRequest } from '@/utils/loadJson';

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
  /** The hub puts a saved home battle ahead of the new match forms. */
  readonly onHasResume?: (available: boolean) => void;
  readonly secondary?: boolean;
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

/** @spec docs/OPEN-WORK.md R4 — choose another network inside the battle. */
function HomeBattle({
  match,
  wireToken,
  onJoinLobby,
  secondary,
}: Pick<IMatchBrowserProps, 'onJoinLobby' | 'secondary'> & {
  readonly match: ISpectatableMatch;
  readonly wireToken: string;
}): React.ReactElement {
  const details = useId();
  const { players, created } = runningMatchName(match);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{
    readonly local: boolean;
    readonly reason: string;
  } | null>(null);
  const local = failure?.local;

  async function open() {
    if (busy) return;
    setBusy(true);
    // The hub ignores failures from a superseded choice. Change the action
    // only if it passes the refusal back to this battle.
    let openLocally = !!local;
    try {
      if (local) {
        await onJoinLobby(match.matchId);
        return;
      }
      await onJoinLobby(match.matchId, async () => {
        const failed = 'The home connection could not be reopened';
        const response = await sendRequest(
          failed,
          '/api/multiplayer/home-door',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${wireToken}`,
            },
            body: JSON.stringify({ matchId: match.matchId, resume: true }),
          },
        );
        if (!response.ok) {
          openLocally = response.status === 409;
          throw new Error(await refusalText(response, failed));
        }
      });
    } catch (error) {
      setFailure({
        local: openLocally,
        reason:
          error instanceof Error
            ? error.message
            : 'The battle could not be opened.',
      });
    } finally {
      setBusy(false);
    }
  }

  const action = local ? 'Open on This Computer' : 'Resume Battle';
  return (
    <div
      data-testid="match-browser-running-row"
      className="border-border-theme-subtle mb-3 flex flex-col gap-3 border-b pb-4 md:flex-row md:items-center md:justify-between md:gap-6"
    >
      <div id={details} className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
        <h2 className="text-text-theme-primary text-xl font-semibold">
          <KindSign kind="battle" /> {players}
        </h2>
        <p className="text-text-theme-secondary text-sm tabular-nums">
          {created} · {teamSize(defaultSeats(match.layout))}
        </p>
        <div id={`${details}-network`}>
          {failure ? (
            <Notice tone="warning" className="mt-3">
              {failure.reason}
            </Notice>
          ) : (
            <p className="text-text-theme-primary text-sm">
              MekStation will try to let friends back in on your saved home
              network.
            </p>
          )}
        </div>
      </div>
      <Button
        variant={secondary ? 'secondary' : 'primary'}
        className="w-full shrink-0 md:w-auto"
        aria-label={local ? undefined : `${action} ${players}, ${created}`}
        aria-describedby={local ? details : `${details}-network`}
        onClick={() => void open()}
        disabled={busy}
      >
        {busy ? (local ? 'Opening…' : 'Resuming…') : action}
      </Button>
    </div>
  );
}

/**
 * The match browser. Fetches joinable lobbies, renders one row per
 * lobby with a Join button, refreshes on an interval + on demand, and
 * shows an empty state (not an error) when no lobbies are open.
 */
export function MatchBrowser({
  wireToken,
  onJoinLobby,
  onFollowLink,
  onHasResume,
  secondary,
  refreshMs = MATCH_BROWSER_REFRESH_MS,
}: IMatchBrowserProps): React.ReactElement {
  const [lobbies, setLobbies] = useState<readonly IJoinableLobby[]>([]);
  const [running, setRunning] = useState<readonly ISpectatableMatch[]>([]);
  const [state, setState] = useState<LoadState>('idle');
  const [error, setError] = useState<string | null>(null);
  // The host can have only one saved home connection.
  const home = running.find((match) => match.resumeHome);
  const otherMatches = running.filter((match) => !match.resumeHome);
  const hasResume = !!wireToken && !!home;
  useEffect(() => {
    onHasResume?.(hasResume);
  }, [hasResume, onHasResume]);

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
      {home && (
        <HomeBattle
          key={home.matchId}
          match={home}
          wireToken={wireToken}
          onJoinLobby={onJoinLobby}
          secondary={secondary}
        />
      )}
      <div className="mb-2 flex items-center justify-between gap-2 last:mb-0">
        {home && state === 'ready' && !lobbies.length ? (
          <p
            data-testid="match-browser-empty"
            className="text-text-theme-secondary text-sm"
          >
            No open lobbies.
          </p>
        ) : (
          <h2 className="text-text-theme-primary text-lg font-semibold">
            Open Lobbies
          </h2>
        )}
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

      {!home && state === 'ready' && lobbies.length === 0 && (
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

      {otherMatches.length > 0 && (
        <>
          <h2 className="text-text-theme-primary mt-6 mb-2 text-lg font-semibold">
            Running Matches
          </h2>
          <DataTable
            label="Running Matches"
            rows={otherMatches}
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
