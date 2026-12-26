/**
 * NetworkedGameSurface overlays — the lifecycle + status UI fragments
 * the networked game surface composes over the tactical map.
 *
 * Per `complete-multiplayer-game-surface` D6: the surface renders the
 * connection-lifecycle states the server broadcasts — a blocking pause
 * overlay (`MatchPaused`), a terminal panel (`Close`) — plus the
 * turn-ownership "waiting for opponent" indicator (D4) and the loading
 * state shown until the join replay drains (task 3.3).
 */

import Link from 'next/link';
import React, { useEffect, useRef, useState } from 'react';

import type {
  IMatchClosedInfo,
  IMatchPausedInfo,
} from '@/hooks/useMultiplayerSession';
import type { MatchLoadFailure } from '@/lib/multiplayer/client';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import {
  AppIcon,
  Button,
  IconButton,
  Notice,
  type NoticeTone,
} from '@/components/ui';
import { IntentNoticeKind } from '@/hooks/useMultiplayerSession';
import { SIGN_IN_EXPIRED, SIGN_IN_REFUSED } from '@/lib/multiplayer/client';
import { MATCH_PAUSE_MESSAGES } from '@/lib/multiplayer/matchPauseCopy';
import { playerLabel } from '@/lib/multiplayer/playerLabel';
import { MATCH_LOAD_FAILED_TEXTS } from '@/lib/multiplayer/tacticalLifecycleState';
import {
  fieldCommands,
  mayTakeOverSeat,
  missionTakeOverPlayer,
  type UnitOwners,
} from '@/lib/multiplayer/unitCommand';

// =============================================================================
// Loading state
// =============================================================================

/**
 * Shown until the join replay stream drains (`ReplayEnd`) and the seed
 * `GameCreated` event has rebuilt the mirror. Task 3.3 — the board is
 * committed in one render once the mirror is ready.
 */
export function MatchLoadingState({
  loadFailed = false,
  onReconnect,
}: {
  /** The server answered that it could not load the match. */
  readonly loadFailed?: MatchLoadFailure;
  /** Set while the server does not answer. */
  readonly onReconnect?: (() => void) | null;
}): React.ReactElement {
  return (
    <section
      data-testid="networked-game-loading"
      className="border-border-theme bg-surface-deep/40 flex min-h-[480px] flex-col items-center justify-center rounded-lg border p-8 text-center"
    >
      <AppIcon
        name="loader"
        size="feature"
        className="text-accent animate-spin"
      />
      <h2 className="text-text-theme-primary mt-4 text-lg font-semibold">
        Loading match…
      </h2>
      <p className="text-text-theme-secondary mt-1 text-xs">
        {loadFailed
          ? MATCH_LOAD_FAILED_TEXTS[loadFailed]
          : onReconnect
            ? 'The server does not answer. Trying again...'
            : 'Rebuilding the board from the match event stream.'}
      </p>
      {onReconnect && (
        <Button variant="secondary" className="mt-4" onClick={onReconnect}>
          Reconnect
        </Button>
      )}
    </section>
  );
}

// =============================================================================
// Waiting-for-opponent indicator
// =============================================================================

/**
 * Passive indicator rendered when the turn-ownership gate is closed —
 * it is the opponent's turn or a server-only phase (D4). Non-blocking:
 * the player can still watch the opponent's moves animate on the map.
 */
export function WaitingForOpponentIndicator(): React.ReactElement {
  return (
    <div
      data-testid="waiting-for-opponent"
      role="status"
      className="flex items-center gap-2 rounded border border-amber-700/60 bg-amber-900/20 px-3 py-2 text-sm text-amber-200"
    >
      <span
        className="h-2 w-2 animate-pulse rounded-full bg-amber-400"
        aria-hidden="true"
      />
      Waiting for opponent…
    </div>
  );
}

// =============================================================================
// Spectator indicator
// =============================================================================

/**
 * Persistent badge shown on the spectator surface (M3 task 7.2) so the
 * observer always knows they are watching, not playing. Replaces the
 * action bar entirely — a spectator has no intent controls.
 */
export function SpectatorIndicator({
  compact = false,
  gameMaster = false,
}: {
  readonly compact?: boolean;
  /** The host who runs the battle without a side. */
  readonly gameMaster?: boolean;
}): React.ReactElement {
  const watching = compact
    ? 'Spectating'
    : 'Spectating — you are watching this match';
  return (
    <div
      data-testid="spectator-indicator"
      role="status"
      className="flex items-center gap-2 rounded border border-sky-700/60 bg-sky-900/20 px-3 py-2 text-sm text-sky-200"
    >
      <span className="h-2 w-2 rounded-full bg-sky-400" aria-hidden="true" />
      {gameMaster ? 'Game Master' : watching}
    </div>
  );
}

// =============================================================================
// Pause overlay
// =============================================================================

/**
 * Format the live grace countdown. The overlay ticks a local 1s timer
 * off `pendingExpiresAtMs` so the number counts down without the server
 * re-broadcasting; falls back to the static `graceRemainingMs` snapshot
 * when no absolute deadline was supplied.
 */
function useGraceCountdown(info: IMatchPausedInfo): number {
  const [seconds, setSeconds] = useState<number>(() =>
    Math.max(0, Math.ceil(info.graceRemainingMs / 1000)),
  );
  useEffect(() => {
    if (info.pendingExpiresAtMs == null) {
      setSeconds(Math.max(0, Math.ceil(info.graceRemainingMs / 1000)));
      return;
    }
    const deadline = info.pendingExpiresAtMs;
    const tick = (): void => {
      setSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    };
    tick();
    const handle = setInterval(tick, 1000);
    return () => clearInterval(handle);
  }, [info.graceRemainingMs, info.pendingExpiresAtMs]);
  return seconds;
}

const isPlayer = (seat: IMatchSeat): boolean =>
  seat.kind === 'human' && seat.occupant !== null;

/** The awaited seats, grouped by the player who holds them. */
function awaitedPlayers(
  seats: readonly IMatchSeat[],
  pendingSlots: readonly string[],
): readonly (readonly IMatchSeat[])[] {
  const held = new Map<string, IMatchSeat[]>();
  for (const seat of seats) {
    if (!isPlayer(seat) || !pendingSlots.includes(seat.slotId)) continue;
    const { playerId } = seat.occupant!;
    held.set(playerId, [...(held.get(playerId) ?? []), seat]);
  }
  return Array.from(held.values());
}

/** What happens to the awaited seats when their reconnect time runs out. */
function graceOutcomes(
  seats: readonly IMatchSeat[],
  pendingSlots: readonly string[],
): readonly string[] {
  const covered = (away: IMatchSeat) =>
    seats.some(
      (seat) =>
        isPlayer(seat) &&
        seat.side === away.side &&
        !pendingSlots.includes(seat.slotId),
    );
  const outcomes = seats
    .filter((seat) => isPlayer(seat) && pendingSlots.includes(seat.slotId))
    .map((seat) =>
      covered(seat)
        ? 'If they are not back by then, a teammate commands their unit until they return.'
        : 'If nobody on their side is back by then, their side loses the battle.',
    );
  return Array.from(new Set(outcomes));
}

export interface IMatchPauseOverlayProps {
  readonly info: IMatchPausedInfo;
  /** Names the awaited players; a co-op mission has no seats. */
  readonly seats?: readonly IMatchSeat[];
  readonly children?: React.ReactNode;
}

/**
 * Blocking overlay rendered on `MatchPaused` (D6). Names why the match
 * is paused, every pending seat and, only while a seat is pending, the
 * grace countdown; covers the surface so intent controls underneath
 * cannot be reached.
 */
export function MatchPauseOverlay({
  info,
  seats = [],
  children,
}: IMatchPauseOverlayProps): React.ReactElement {
  const seconds = useGraceCountdown(info);
  const notice = useRef<HTMLDivElement>(null);
  // The viewport and all its previous focus targets are inert during a pause.
  useEffect(() => {
    notice.current?.focus({ preventScroll: true });
  }, []);
  const seatsPending = info.pendingSlots.length > 0;
  // A mission has no seats; its slot ids are raw player ids, not names.
  const teammates = info.pendingSlots.filter((slot) =>
    slot.startsWith('coop:'),
  ).length;
  const slotLabel = !seatsPending
    ? 'an opponent'
    : teammates === 0
      ? [
          ...awaitedPlayers(seats, info.pendingSlots).map(([seat]) =>
            playerLabel(seat.occupant),
          ),
          ...info.pendingSlots.filter(
            (slot) =>
              !seats.some((seat) => isPlayer(seat) && seat.slotId === slot),
          ),
        ].join(', ')
      : teammates === 1
        ? 'a teammate'
        : `${teammates} teammates`;
  const counting = seatsPending && info.graceRemainingMs > 0;
  return (
    <div
      ref={notice}
      tabIndex={-1}
      data-testid="match-pause-overlay"
      role="alertdialog"
      aria-modal="true"
      aria-label="Match Paused"
      className="bg-surface-deep/80 absolute inset-0 z-20 flex flex-col items-center justify-center-safe overflow-y-auto p-3 text-center backdrop-blur-sm"
    >
      <h2 className="text-xl font-semibold text-amber-200">Match Paused</h2>
      {info.reason !== 'peer-pending' && (
        <p
          data-testid="match-pause-reason"
          className="text-text-theme-secondary mt-2 max-w-sm text-sm"
        >
          {MATCH_PAUSE_MESSAGES[info.reason]}
        </p>
      )}
      {(seatsPending || info.reason === 'peer-pending') && (
        <p className="text-text-theme-secondary mt-2 max-w-sm text-sm">
          Waiting for{' '}
          <span className="font-semibold text-amber-300">{slotLabel}</span> to
          reconnect.
        </p>
      )}
      {counting && (
        <p
          data-testid="match-pause-countdown"
          className="mt-3 font-mono text-2xl text-amber-100"
        >
          {seconds}s
        </p>
      )}
      {counting && teammates > 0 && (
        <p className="text-text-theme-secondary mt-2 max-w-sm text-sm">
          If they are not back by then, a connected teammate commands their
          units until they return.
        </p>
      )}
      {counting &&
        graceOutcomes(seats, info.pendingSlots).map((outcome) => (
          <p
            key={outcome}
            className="text-text-theme-secondary mt-2 max-w-sm text-sm"
          >
            {outcome}
          </p>
        ))}
      <p className="text-text-theme-muted mt-2 text-xs">
        Controls are disabled until the match resumes.
      </p>
      {children}
    </div>
  );
}

export interface IAwaitedSeatActionsProps {
  readonly seats: readonly IMatchSeat[];
  readonly pendingSlots: readonly string[];
  readonly hostPlayerId: string;
  readonly onTakeOver?: (slotId: string) => void;
  readonly onMarkSeatAi?: (slotId: string) => void;
  /** A co-op mission has no seats; its owners and units stand in for them. */
  readonly mission?: {
    readonly owners: UnitOwners;
    readonly units: Parameters<typeof fieldCommands>[1];
    readonly unitName: (unitId: string) => string;
  };
}

/**
 * The host's ways out of a pause, for each awaited player: command the unit
 * of a teammate until they return, or hand any seat to the computer. A co-op
 * mission offers only the take-over, and names it by the units.
 */
export function AwaitedSeatActions({
  seats,
  pendingSlots,
  hostPlayerId,
  onTakeOver,
  onMarkSeatAi: markSeatAi,
  mission,
}: IAwaitedSeatActionsProps): React.ReactElement | null {
  const onMarkSeatAi = mission ? undefined : markSeatAi;
  const awaited = mission
    ? pendingSlots.flatMap((slotId) => {
        const player = missionTakeOverPlayer(
          mission.owners,
          pendingSlots,
          slotId,
          hostPlayerId,
        );
        if (player === undefined) return [];
        const names = fieldCommands(mission.owners, mission.units)
          .filter(({ commander }) => commander === player)
          .map(({ unitId }) => mission.unitName(unitId));
        return [
          {
            slotId,
            name: undefined,
            label: `Take Over ${names.join(', ')}`,
            takeOver: onTakeOver,
          },
        ];
      })
    : awaitedPlayers(seats, pendingSlots).map((held) => {
        const [{ slotId, occupant }] = held;
        const mine = held.find((seat) =>
          mayTakeOverSeat(seats, pendingSlots, seat.slotId, hostPlayerId),
        );
        return {
          slotId,
          name: playerLabel(occupant),
          label: `Take Over For ${playerLabel(occupant)}`,
          takeOver:
            onTakeOver && mine ? () => onTakeOver(mine.slotId) : undefined,
        };
      });
  if (awaited.length === 0 || !(onTakeOver || onMarkSeatAi)) return null;
  return (
    <div className="my-3 flex max-w-sm flex-col items-center gap-2">
      {awaited.map(({ slotId, name, label, takeOver }) => (
        <React.Fragment key={slotId}>
          {takeOver && (
            <Button
              type="button"
              variant="primary"
              onClick={() => takeOver(slotId)}
            >
              {label}
            </Button>
          )}
          {onMarkSeatAi && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => onMarkSeatAi(slotId)}
            >
              Let The Computer Play For {name}
            </Button>
          )}
        </React.Fragment>
      ))}
      <p className="text-text-theme-secondary text-xs">
        {awaited.some(({ takeOver }) => takeOver) &&
          'Take over, and they get their unit back when they return. '}
        {onMarkSeatAi &&
          'The computer keeps a seat for the rest of the battle.'}
      </p>
    </div>
  );
}

// =============================================================================
// Terminal panel
// =============================================================================

export interface IMatchClosedPanelProps {
  readonly info: IMatchClosedInfo;
  /** How the battle ended, in place of the server's plain word. */
  readonly result?: React.ReactNode;
}

/** The end of a connection in the player's words, by the code it ended with. */
function closedText(info: IMatchClosedInfo): {
  readonly title: string;
  readonly text: string;
} {
  switch (info.code) {
    case SIGN_IN_EXPIRED:
      return {
        title: 'Signed Out',
        text: 'Your sign-in has expired. Sign in again to return to the match.',
      };
    case SIGN_IN_REFUSED:
      return {
        title: 'Signed Out',
        text: 'The server did not accept your sign-in. Sign in again to return to the match.',
      };
    case 'AUTH_REJECTED':
      return {
        title: 'No Seat in This Match',
        text: 'The server refused the connection, because you have no seat in this match.',
      };
    case 'UNKNOWN_MATCH':
      // The server says the same of a battle that ended while this page was
      // cut off and of one that was deleted.
      return {
        title: 'Match Closed',
        text: 'The server no longer runs this match. If the battle ended while you were disconnected, Match History shows the result.',
      };
    default:
      return {
        title: 'Match ended',
        text: info.reason ?? 'The match has been closed by the server.',
      };
  }
}

/**
 * Terminal panel rendered on `Close` (D6). Offers a route back to the
 * multiplayer hub — the surface is no longer playable once the server
 * has dropped the match.
 */
export function MatchClosedPanel({
  info,
  result,
}: IMatchClosedPanelProps): React.ReactElement {
  const { title, text } = closedText(info);
  return (
    <section
      data-testid="match-closed-panel"
      className="border-border-theme bg-surface-deep/60 flex min-h-[480px] flex-col items-center justify-center rounded-lg border p-8 text-center"
    >
      {result ?? (
        <>
          <h2 className="text-text-theme-primary text-xl font-semibold">
            {title}
          </h2>
          <p className="text-text-theme-secondary mt-2 max-w-sm text-sm">
            {text}
          </p>
        </>
      )}
      <Link
        href="/multiplayer"
        data-testid="match-closed-hub-link"
        className="mt-5 inline-block rounded bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
      >
        Back to Multiplayer
      </Link>
    </section>
  );
}

// =============================================================================
// Intent-error toast
// =============================================================================

export interface IIntentErrorToastProps {
  /** Unset or `Rejection` renders a refusal; other kinds are notices. */
  readonly kind?: IntentNoticeKind;
  readonly code?: string;
  readonly reason?: string;
  /** The last order in words, when the notice says what became of it. */
  readonly order?: string;
  readonly onDismiss: () => void;
}

const OUT_OF_DATE = 'The battle has moved on. Look again, then give the order.';

/** Refusals whose reason is a word for the program, not for the player. */
const REFUSAL_WORDS: Readonly<Record<string, string>> = {
  AUTH_REJECTED: 'That order is not yours to give.',
  UNKNOWN_INTENT: 'The server does not know that order. Reload the page.',
  BAD_ENVELOPE: 'The server could not read that order. Reload the page.',
  PROTOCOL_VIOLATION:
    'The battle shown here no longer matches the server. Reload the page.',
  RATE_LIMITED: 'Too many orders at once. Wait a moment, then try again.',
  DUPLICATE_INTENT: 'That order was already given.',
  STALE_BRANCH: OUT_OF_DATE,
  CAMPAIGN_STALE_HEAD: OUT_OF_DATE,
  PROJECTION_REBUILDING:
    'The server is loading the battle again. Try again in a moment.',
  GM_ONLY: 'Only the game master can do that.',
  MATCH_QUARANTINED:
    'The record of this battle is damaged, so it takes no more orders.',
};

/** A refusal has no kind of its own. */
const NOTICE_TONES: Partial<Record<IntentNoticeKind, NoticeTone>> = {
  [IntentNoticeKind.HostChanged]: 'info',
  [IntentNoticeKind.PendingOrdersCleared]: 'warning',
  [IntentNoticeKind.LastOrderAccepted]: 'success',
  [IntentNoticeKind.LastOrderMissed]: 'warning',
  [IntentNoticeKind.LastOrderUndone]: 'warning',
};

/** What became of the last order; without a kind it was refused. */
function lastOrderSentence(
  kind: IntentNoticeKind | undefined,
  order: string,
): string {
  switch (kind) {
    case IntentNoticeKind.LastOrderAccepted:
      return `Your last order was accepted: ${order}.`;
    case IntentNoticeKind.LastOrderMissed:
      return `Your last order was not carried out: ${order}. ${OUT_OF_DATE}`;
    case IntentNoticeKind.LastOrderUndone:
      return `Your last order no longer counts: ${order}. The battle went back to an earlier point.`;
    default:
      return `Your last order was refused: ${order}. `;
  }
}

/**
 * Non-fatal notification for a rejected intent (D3). The connection
 * stays open and the mirror is unchanged — this only tells the player
 * the server declined the action (wrong phase, unauthorized unit, ...).
 * A rewind that cleared pending orders and a host change are not
 * refusals, so they render as a polite status notice.
 */
export function IntentErrorToast({
  kind,
  code,
  reason,
  order,
  onDismiss,
}: IIntentErrorToastProps): React.ReactElement {
  const informational =
    kind !== undefined && kind !== IntentNoticeKind.Rejection;
  return (
    // The board lies under this notice.
    <div className="bg-tactical-surface rounded-lg">
      <Notice
        tone={(kind && NOTICE_TONES[kind]) ?? 'error'}
        data-testid={
          informational ? 'intent-notice-toast' : 'intent-error-toast'
        }
        className="!py-1"
        action={
          <IconButton
            icon="close"
            iconSize="inline"
            label={informational ? 'Dismiss notice' : 'Dismiss rejected action'}
            onClick={onDismiss}
            // 44px touch target (WCAG 2.5.5) with any pointer.
            className="-my-1 -mr-2 min-h-11 min-w-11"
          />
        }
      >
        <span data-code={code}>
          {order && lastOrderSentence(kind, order)}
          {informational ? (
            reason
          ) : (
            <>
              {(code && REFUSAL_WORDS[code]) ??
                reason ??
                'The server refused that order.'}
            </>
          )}
        </span>
      </Notice>
    </div>
  );
}
