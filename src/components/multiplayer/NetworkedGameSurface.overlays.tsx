import Link from 'next/link';
import React, { useEffect, useRef, useState } from 'react';

import type {
  IMatchClosedInfo,
  IMatchPausedInfo,
} from '@/hooks/useMultiplayerSession';
import type { MatchLoadFailure } from '@/lib/multiplayer/client';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { AppIcon } from '@/components/ui/AppIcon';
import { IntentNoticeKind } from '@/hooks/multiplayerNotices';
import { SIGN_IN_EXPIRED, SIGN_IN_REFUSED } from '@/lib/multiplayer/client';
import { MATCH_PAUSE_MESSAGES } from '@/lib/multiplayer/matchPauseCopy';
import { playerLabel } from '@/lib/multiplayer/playerLabel';
import { MATCH_LOAD_FAILED_TEXTS } from '@/lib/multiplayer/tacticalLifecycleState';
import {
  fieldCommands,
  missionTakeOverPlayer,
  type UnitOwners,
} from '@/lib/multiplayer/unitCommand';

import scrollStyles from '../gameplay/compactBattle/BattleScroll.module.css';
import { BattleScrollRim } from '../gameplay/compactBattle/BattleScrollRim';
import {
  BattleAction,
  BattleBlocker,
  BattleHeading,
  BattleRow,
  BattleSection,
  BattleMessage,
  BattleWindow,
} from '../gameplay/compactBattle/BattleWindow';
import {
  AwaitedPlayers,
  isMarked,
  usePauseQuestion,
  type IAwayProps,
} from './NetworkedGameSurface.away';
import {
  PauseDecisionHost,
  PauseRecoveryHost,
  RevealPauseQuestion,
} from './NetworkedMenuOutlet';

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
    <BattleWindow
      at="round"
      data-testid="networked-game-loading"
      className="mx-auto flex max-w-sm flex-col items-center p-4 text-center"
    >
      <AppIcon
        name="loader"
        size="feature"
        className="text-accent animate-spin"
      />
      <h2 className="text-text-theme-primary text-card mt-4 font-semibold">
        Loading match…
      </h2>
      <p className="text-tactical-text-strong mt-1 text-xs">
        {loadFailed
          ? MATCH_LOAD_FAILED_TEXTS[loadFailed]
          : onReconnect
            ? 'The server does not answer. Trying again...'
            : 'Rebuilding the board from the match event stream.'}
      </p>
      {onReconnect && (
        <BattleAction icon="refresh" label="Reconnect" onClick={onReconnect} />
      )}
    </BattleWindow>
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
    <span
      data-testid="spectator-indicator"
      role="status"
      className="flex items-center gap-1 text-sm"
    >
      <AppIcon name={gameMaster ? 'edit' : 'players'} size="inline" />
      {gameMaster ? 'Game Master' : watching}
    </span>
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

/** The players the seats belong to, each once; the game master by role too. */
function awaitedNames(
  seats: readonly IMatchSeat[],
  pendingSlots: readonly string[],
): readonly string[] {
  const names = new Map<string, string>();
  for (const { kind, occupant, slotId } of seats)
    if (occupant && pendingSlots.includes(slotId))
      names.set(
        occupant.playerId,
        `${playerLabel(occupant)}${kind === 'spectator' ? ' (Game Master)' : ''}`,
      );
  const unnamed = pendingSlots.filter(
    (slot) => !seats.some((seat) => seat.occupant && seat.slotId === slot),
  );
  const labels = Array.from(names.values());
  if (unnamed.length > 0)
    labels.push(
      unnamed.length === 1 ? 'a player' : `${unnamed.length} players`,
    );
  return labels;
}

export interface IMatchPauseOverlayProps {
  readonly info: IMatchPausedInfo;
  /** A sealed handoff names the missing players but offers no decisions. */
  readonly seats?: readonly IMatchSeat[] | undefined;
  /** Hosted decisions replace the generic wait for each named player. */
  readonly players?: IAwayProps | undefined;
  readonly matchOptions?: React.ReactNode;
  readonly concessionVote?: boolean;
  readonly rejoin?: React.ReactNode;
  readonly footer?: React.ReactNode;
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
  players,
  seats = players?.seats ?? [],
  matchOptions,
  concessionVote,
  rejoin,
  footer,
  children,
}: IMatchPauseOverlayProps): React.ReactElement {
  const seconds = useGraceCountdown(info);
  const [decision, setDecision] = useState<HTMLDivElement | null>(null);
  const [requestPanel, setRequestPanel] = useState<HTMLDivElement | null>(null);
  const [request, setRequest] = useState<HTMLDivElement | null>(null);
  const [recovery, setRecovery] = useState<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<HTMLDivElement | null>(null);
  const [attention, setAttention] = useState<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const optionsId = React.useId();
  const attentionId = React.useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const notice = useRef<HTMLDivElement>(null);
  const showOptions = (open: boolean) => {
    setExpanded(open);
    if (body.current) body.current.scrollTop = 0;
    if (!open && expanded) toggle.current?.focus({ preventScroll: true });
  };
  // The viewport and all its previous focus targets are inert during a pause.
  useEffect(() => {
    notice.current?.focus({ preventScroll: true });
  }, []);
  const seatsPending = info.pendingSlots.length > 0;
  // The pinned decision already names its player. Keep the generic wait
  // for the game master, missing seat data and a sealed handoff.
  const returning = players && isMarked(players);
  const others = info.pendingSlots.filter((slot) => {
    const seat = seats.find(({ slotId }) => slotId === slot);
    if (!players || !seat?.occupant) return true;
    return returning
      ? seat.occupant.playerId !== players.playerId
      : seat.kind !== 'human';
  });
  // A mission has no seats; its slot ids are raw player ids, not names.
  const teammates = info.pendingSlots.filter((slot) =>
    slot.startsWith('coop:'),
  ).length;
  const waiting = !seatsPending
    ? 'Waiting for an opponent'
    : teammates === 0
      ? 'Waiting for ' + awaitedNames(seats, others).join(', ')
      : teammates === 1
        ? 'A teammate is away'
        : `${teammates} teammates are away`;
  const hosted = seatsPending && teammates === 0;
  const counting = seatsPending && info.graceRemainingMs > 0;
  return (
    <BattleBlocker
      at="round"
      ref={notice}
      data-testid="match-pause-overlay"
      aria-label="Match Paused"
      className="absolute top-2 left-1/2 z-20 flex w-[min(22rem,100%-16px)] -translate-x-1/2 flex-col [overflow-wrap:anywhere] focus:outline-none"
      data-pause-window=""
      onKeyDown={(event) => {
        if (
          !expanded ||
          event.key !== 'Escape' ||
          event.nativeEvent.isComposing
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        showOptions(false);
      }}
    >
      <BattleHeading icon="pause" label="Match Paused">
        {counting && (
          <span data-testid="match-pause-countdown">{seconds}s</span>
        )}
        {(matchOptions || rejoin || footer) && (
          <>
            <div
              id={attentionId}
              ref={setAttention}
              role="status"
              aria-atomic="true"
              className="text-tactical-warning flex min-w-0 flex-col text-right text-xs leading-3.5 font-semibold empty:sr-only"
            >
              {!expanded && concessionVote && <span>Concession vote</span>}
            </div>
            <BattleAction
              ref={toggle}
              icon={expanded ? 'close' : 'more'}
              label="Pause Options"
              data-pause-options=""
              aria-expanded={expanded}
              aria-controls={optionsId}
              aria-describedby={attentionId}
              onClick={() => showOptions(!expanded)}
            />
          </>
        )}
      </BattleHeading>
      <div
        className="shrink-0 empty:hidden"
        data-pause-decision=""
        ref={setDecision}
      />
      <div className="@container/pause relative flex min-h-0 flex-col">
        <BattleScrollRim className={scrollStyles.rim} />
        <div ref={body} data-battle-scroll="" className={scrollStyles.recovery}>
          {rejoin && <div ref={setRequest} className="empty:hidden" />}
          <BattleSection
            data-pause-overview={hosted || undefined}
            className={expanded ? 'px-2' : 'px-2 py-1'}
          >
            {info.reason !== 'peer-pending' && (
              <p
                data-testid="match-pause-reason"
                className="text-tactical-text-strong max-w-sm text-sm"
              >
                {MATCH_PAUSE_MESSAGES[info.reason]}
              </p>
            )}
            {(others.length > 0 ||
              (!seatsPending && info.reason === 'peer-pending')) && (
              <p className="font-semibold">{waiting}</p>
            )}
            {counting && teammates > 0 && (
              <p>A teammate takes over until they return</p>
            )}
            <PauseDecisionHost.Provider
              value={requestPanel ? undefined : decision}
            >
              <RevealPauseQuestion.Provider value={() => showOptions(false)}>
                {children}
                {players && (
                  <AwaitedPlayers
                    {...players}
                    pendingSlots={info.pendingSlots}
                  />
                )}
              </RevealPauseQuestion.Provider>
            </PauseDecisionHost.Provider>
            {rejoin && (
              <div ref={setStatus} className="leading-4 empty:hidden" />
            )}
            {hosted && (
              <span className="sr-only">Nobody loses for being away.</span>
            )}
          </BattleSection>
          {/* Keep the host listening for device requests while the menu is folded. */}
          <div
            id={optionsId}
            data-whole-actions={expanded ? '' : undefined}
            data-pause-options=""
            hidden={!expanded}
            className="snap-start"
          >
            {rejoin && !concessionVote && (
              <div className="contents" ref={setRecovery} />
            )}
            <BattleSection className="px-2">{matchOptions}</BattleSection>
            {rejoin && concessionVote && (
              <div className="contents" ref={setRecovery} />
            )}
            <PauseRecoveryHost.Provider
              value={{
                tools: recovery,
                request,
                setRequestPanel,
                status: expanded ? undefined : status,
                attention: expanded ? null : attention,
              }}
            >
              {rejoin}
            </PauseRecoveryHost.Provider>
            {footer && (
              <BattleSection className="w-full max-w-sm snap-end px-2">
                {footer}
              </BattleSection>
            )}
          </div>
        </div>
      </div>
    </BattleBlocker>
  );
}

export interface IMissionTakeOverProps {
  readonly pendingSlots: readonly string[];
  readonly hostPlayerId: string;
  readonly onTakeOver: (slotId: string) => void;
  readonly owners: UnitOwners;
  readonly units: Parameters<typeof fieldCommands>[1];
  readonly unitName: (unitId: string) => string;
}

/**
 * The host of a co-op mission may command the units of a missing teammate at
 * once. A mission has no seats, so each is named by the units.
 */
export function MissionTakeOver({
  pendingSlots,
  hostPlayerId,
  onTakeOver,
  owners,
  units,
  unitName,
}: IMissionTakeOverProps): React.ReactElement | null {
  const awaited = pendingSlots.flatMap((slotId) => {
    const player = missionTakeOverPlayer(
      owners,
      pendingSlots,
      slotId,
      hostPlayerId,
    );
    if (player === undefined) return [];
    const names = fieldCommands(owners, units)
      .filter(({ commander }) => commander === player)
      .map(({ unitId }) => unitName(unitId));
    return [{ slotId, units: names.join(', ') }];
  });
  if (awaited.length === 0) return null;
  return (
    <BattleSection>
      {awaited.map(({ slotId, units }) => (
        <MissionTakeOverRow
          key={slotId}
          units={units}
          onTakeOver={() => onTakeOver(slotId)}
        />
      ))}
      <p className="text-tactical-text-strong text-xs">
        Take over until they return
      </p>
    </BattleSection>
  );
}

/** Mount once per missing player, regardless of updates to the other slots. */
function MissionTakeOverRow({
  units,
  onTakeOver,
}: {
  readonly units: string;
  readonly onTakeOver: () => void;
}) {
  usePauseQuestion(true);
  return (
    <BattleRow>
      <span>{units}</span>
      <BattleAction
        icon="pilot"
        label={`Take Over ${units}`}
        onClick={onTakeOver}
      />
    </BattleRow>
  );
}

// =============================================================================
// Terminal panel
// =============================================================================

export interface IMatchClosedPanelProps {
  readonly info: IMatchClosedInfo;
  /** A room header already provides the appropriate exit for this device. */
  readonly showHubLink?: boolean;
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
  showHubLink = true,
}: IMatchClosedPanelProps): React.ReactElement {
  const { title, text } = closedText(info);
  return (
    <BattleWindow
      at="round"
      data-testid="match-closed-panel"
      className="mx-auto flex max-w-sm flex-col items-center p-4 text-center"
    >
      <h2 className="text-text-theme-primary text-section font-semibold">
        {title}
      </h2>
      <p className="text-tactical-text-strong max-w-sm text-sm">{text}</p>
      {showHubLink && (
        <Link
          href="/multiplayer"
          data-testid="match-closed-hub-link"
          className="flex size-11 items-center justify-center"
          aria-label="Back to Multiplayer"
          title="Back to Multiplayer"
        >
          <AppIcon name="players" size="control" />
        </Link>
      )}
    </BattleWindow>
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
  /** The vote's proposal has closed, independently of its receipt. */
  readonly pastVote?: boolean;
  /** Recovered receipts stay in the queue alongside the final result. */
  readonly completed?: boolean;
  /** The game master can open the tools on this board. */
  readonly gmTools?: boolean;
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
/** What became of the last order; without a kind it was refused. */
function lastOrderSentence(
  kind: IntentNoticeKind | undefined,
  order: string,
  gmTools: boolean,
  completed: boolean,
): React.ReactNode {
  switch (kind) {
    case IntentNoticeKind.LastOrderUnconfirmed:
      return `Could not verify your order: ${order}. Check the battle before trying again.`;
    case IntentNoticeKind.LastOrderAccepted:
      if (!completed && order === 'Pass')
        return <strong>Pass accepted.</strong>;
      return (
        <>
          <strong className="block sm:inline">
            {completed ? 'Earlier order accepted.' : 'Order accepted.'}
          </strong>{' '}
          {order}
        </>
      );
    case IntentNoticeKind.LastOrderMissed:
      return (
        <>
          <strong className="block sm:inline">{order} failed.</strong>{' '}
          {gmTools ? 'Retry in GM Tools if needed.' : 'Retry if still needed.'}
        </>
      );
    case IntentNoticeKind.LastOrderUndone:
      return `Your order no longer counts: ${order}. The battle went back to an earlier point.`;
    default:
      return `Your order was refused: ${order}. `;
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
  pastVote = false,
  completed = false,
  gmTools = false,
  onDismiss,
}: IIntentErrorToastProps): React.ReactElement {
  // A missing delivery triggers automatic catch-up. The connection row
  // shows its progress, and this record can outlive a successful catch-up.
  // A sequence collision still requires the visible reload warning.
  if (
    kind === undefined &&
    !order &&
    code === 'PROTOCOL_VIOLATION' &&
    reason === 'delivery-gap'
  ) {
    return (
      <BattleMessage
        priority="news"
        onDismiss={onDismiss}
        dismissLabel="Dismiss notice"
      >
        <AppIcon name="warning" size="inline" />
        <span data-code={code}>A battle update was missed.</span>
      </BattleMessage>
    );
  }
  const informational =
    kind !== undefined && kind !== IntentNoticeKind.Rejection;
  return (
    <BattleMessage
      data-intent-message
      priority={
        !informational
          ? 'refusal'
          : pastVote ||
              (completed && kind === IntentNoticeKind.WentBack) ||
              kind === IntentNoticeKind.LastOrderAccepted ||
              kind === IntentNoticeKind.HostChanged
            ? 'news'
            : kind === IntentNoticeKind.LastOrderMissed ||
                kind === IntentNoticeKind.LastOrderUnconfirmed
              ? 'recovery'
              : 'waiting'
      }
      data-testid={informational ? 'intent-notice-toast' : 'intent-error-toast'}
      onDismiss={onDismiss}
      dismissLabel={
        informational ? 'Dismiss notice' : 'Dismiss rejected action'
      }
    >
      <AppIcon
        name={
          !informational
            ? 'warning'
            : kind === IntentNoticeKind.LastOrderAccepted
              ? 'check-circle'
              : kind === IntentNoticeKind.HostChanged
                ? 'network'
                : 'info'
        }
        className={
          kind === IntentNoticeKind.HostChanged ? 'text-sky-200' : undefined
        }
        size="control"
      />
      <span data-code={code}>
        {pastVote
          ? `The proposal has closed. Your vote was not verified: ${order}.`
          : order && lastOrderSentence(kind, order, gmTools, completed)}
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
    </BattleMessage>
  );
}
