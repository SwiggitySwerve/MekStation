import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
/**
 * MatchBrowser — the match-discovery surface on the multiplayer hub.
 *
 * `add-matchmaking-and-spectator` (M3). Lists joinable lobbies (matches
 * in `status: 'lobby'` with an open human seat) returned by the
 * `GET /api/multiplayer/lobbies` endpoint, each with its layout, host,
 * and seat-occupancy summary. A one-click "Join" per row navigates the
 * player to `/multiplayer/lobby/[roomCode]` — exactly the route a
 * shared invite code opens (design D3): the browser is a *discovery*
 * layer over the unchanged room-code join path.
 *
 * Below the lobbies it lists the running matches, each with a "Watch" link to
 * the spectator page. A running match has no room code, so the link carries
 * the match id.
 *
 * The list is a snapshot at fetch time (design D7): it refreshes on an
 * interval and on an explicit user refresh, so a lobby that fills up or
 * launches drops off the list.
 */

import type {
  IJoinableLobby,
  ISpectatableMatch,
} from '@/lib/multiplayer/server/joinableLobbies';

import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';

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
   * request. When `null` the browser shows an "unlock vault" prompt
   * rather than fetching — discovery is gated like every other
   * multiplayer endpoint.
   */
  readonly wireToken: string | null;
  readonly compactAvailability?: boolean;
  /**
   * Navigate the player into a lobby by room code. Wired to
   * `router.push('/multiplayer/lobby/<code>')` by the hub page; injected
   * so the component is trivially testable without a router.
   */
  readonly onJoinLobby: (roomCode: string) => void;
  /**
   * Test seam: override the fetch implementation. Defaults to the
   * global `fetch`. The auto-refresh interval is also disabled when a
   * test passes `refreshMs: 0`.
   */
  readonly fetchImpl?: typeof fetch;
  /** Override the auto-refresh cadence; `0` disables the interval. */
  readonly refreshMs?: number;
}

type LoadState = 'idle' | 'loading' | 'ready' | 'error';

// =============================================================================
// Helpers
// =============================================================================

/** Human-readable occupancy label, e.g. "1 / 2 seats · 1 open". */
function occupancyLabel({ occupancy }: ISpectatableMatch): string {
  const parts = [
    `${occupancy.occupiedHumanSeats} / ${occupancy.humanSeats} seats`,
    `${occupancy.openHumanSeats} open`,
  ];
  if (occupancy.aiSeats > 0) parts.push(`${occupancy.aiSeats} AI`);
  if (occupancy.spectatorSeats > 0) {
    parts.push(`${occupancy.spectatorSeats} watching`);
  }
  return parts.join(' · ');
}

/** One listed match: its layout, host and seats, and what a player can do. */
function MatchRow({
  match,
  testId,
  children,
}: {
  readonly match: ISpectatableMatch;
  readonly testId: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <li
      data-testid={testId}
      className="border-border-theme bg-surface-deep/50 flex items-center justify-between gap-3 rounded border p-3"
    >
      <div className="min-w-0">
        <p className="text-text-theme-primary flex items-center gap-2 text-sm font-medium">
          <span className="bg-surface-base rounded px-1.5 py-0.5 font-mono text-xs text-sky-300 uppercase">
            {match.layout}
          </span>
          <span className="truncate">{match.hostDisplayName}</span>
          {match.fogOfWar && (
            <span className="rounded bg-indigo-900/50 px-1.5 py-0.5 text-[10px] text-indigo-300 uppercase">
              fog
            </span>
          )}
        </p>
        <p className="text-text-theme-secondary mt-0.5 text-xs">
          {occupancyLabel(match)}
        </p>
      </div>
      {children}
    </li>
  );
}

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
  compactAvailability,
  fetchImpl,
  refreshMs = MATCH_BROWSER_REFRESH_MS,
}: IMatchBrowserProps): React.ReactElement {
  const [lobbies, setLobbies] = useState<readonly IJoinableLobby[]>([]);
  const [running, setRunning] = useState<readonly ISpectatableMatch[]>([]);
  const [state, setState] = useState<LoadState>('idle');
  const [error, setError] = useState<string | null>(null);

  const doFetch = fetchImpl ?? fetch;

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
      const res = await doFetch(
        '/api/multiplayer/lobbies?include=spectatable',
        { headers: { Authorization: `Bearer ${wireToken}` } },
      );
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        lobbies: readonly IJoinableLobby[];
        spectatable: readonly ISpectatableMatch[];
      };
      setLobbies(data.lobbies);
      setRunning(data.spectatable);
      setState('ready');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load lobbies');
      setState('error');
    }
  }, [doFetch, wireToken]);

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
      <section
        data-testid="match-browser"
        className="border-border-theme bg-surface-deep rounded-lg border p-6"
      >
        <h2 className="mb-2 text-lg font-semibold text-sky-300">
          Browse Matches
        </h2>
        <ModeAvailabilityNotice mode="hosted" compact={compactAvailability} />
        <p className="text-text-theme-secondary text-sm">
          Unlock your vault to browse open lobbies.
        </p>
      </section>
    );
  }

  return (
    <section
      data-testid="match-browser"
      className="border-border-theme bg-surface-deep rounded-lg border p-6"
    >
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-sky-300">Browse Matches</h2>
        <button
          type="button"
          data-testid="match-browser-refresh"
          onClick={() => {
            void refresh();
          }}
          disabled={state === 'loading'}
          className="border-border-theme text-text-theme-secondary hover:bg-surface-base disabled:text-text-theme-muted rounded border px-2 py-1 text-xs font-medium disabled:cursor-not-allowed"
        >
          {state === 'loading' ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <ModeAvailabilityNotice mode="hosted" compact={compactAvailability} />
      {state === 'error' && error && (
        <div
          role="alert"
          data-testid="match-browser-error"
          className="mb-3 rounded border border-rose-700 bg-rose-900/30 p-3 text-sm text-rose-200"
        >
          {error}
        </div>
      )}

      {state === 'ready' && lobbies.length === 0 && (
        <p
          data-testid="match-browser-empty"
          className="border-border-theme-subtle bg-surface-deep/40 text-text-theme-secondary rounded border p-4 text-sm"
        >
          No open lobbies right now. Create a match or refresh.
        </p>
      )}

      {state === 'loading' && lobbies.length === 0 && (
        <p
          data-testid="match-browser-loading"
          className="text-text-theme-secondary text-sm"
        >
          Loading open lobbies…
        </p>
      )}

      {lobbies.length > 0 && (
        <ul data-testid="match-browser-list" className="flex flex-col gap-2">
          {lobbies.map((lobby) => (
            <MatchRow
              key={lobby.matchId}
              match={lobby}
              testId="match-browser-row"
            >
              <button
                type="button"
                data-testid="match-browser-join"
                onClick={() => onJoinLobby(lobby.roomCode)}
                className="shrink-0 rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-500"
              >
                Join
              </button>
            </MatchRow>
          ))}
        </ul>
      )}

      {running.length > 0 && (
        <>
          <h3 className="text-text-theme-primary mt-4 mb-2 text-sm font-semibold">
            Running Matches
          </h3>
          <ul className="flex flex-col gap-2">
            {running.map((match) => (
              <MatchRow
                key={match.matchId}
                match={match}
                testId="match-browser-running-row"
              >
                <Link
                  href={`/multiplayer/spectate/${encodeURIComponent(match.matchId)}`}
                  aria-label={`Watch ${match.hostDisplayName}'s match`}
                  className="border-border-theme text-text-theme-primary hover:bg-surface-base shrink-0 rounded border px-3 py-1.5 text-sm font-medium"
                >
                  Watch
                </Link>
              </MatchRow>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
