/**
 * What a match screen knows about its connection, and the only place that
 * changes it. `useMultiplayerSession` holds the state, its helpers turn client
 * events into the events below, and `matchConnectionView` gives the screens
 * the fields they read.
 *
 *   idle -connect-> connecting -ready|resumed-> ready -paused-> paused
 *   connecting, ready, paused, error -closed-> closed
 *   closed -reconnecting-> connecting
 *   any but idle -failed-> error or reload-required
 *   any -connect-> connecting (another match or player)
 *
 * ACCEPTED is the full list. An event that a state does not accept is dropped
 * and leaves the state as it is.
 */

import { MATCH_PAUSE_MESSAGES } from '@/lib/multiplayer/matchPauseCopy';

import type {
  IMatchClosedInfo,
  IMatchPausedInfo,
  IMultiplayerError,
  MultiplayerStatus,
} from './useMultiplayerSession';

/** `offersReconnect`: the quick tries failed, so the player gets a button. */
export type MatchConnection =
  | { readonly status: 'idle'; readonly offersReconnect: false }
  | {
      readonly status: 'connecting' | 'ready';
      readonly offersReconnect: boolean;
    }
  | {
      readonly status: 'paused';
      readonly offersReconnect: boolean;
      readonly pause: IMatchPausedInfo;
    }
  | {
      readonly status: 'closed';
      readonly offersReconnect: false;
      readonly closed: IMatchClosedInfo;
    }
  | {
      readonly status: 'error' | 'reload-required';
      readonly offersReconnect: boolean;
      readonly error: IMultiplayerError;
      /** The pause or the close that the failure came on top of. */
      readonly pause: IMatchPausedInfo | null;
      readonly closed: IMatchClosedInfo | null;
    };

export type MatchConnectionEvent =
  /** The page opens a client, for its first match or for another one. */
  | { readonly type: 'connect' }
  /** A replay ended. After an abort here it only ends the reconnect offer. */
  | { readonly type: 'ready'; readonly aborted: boolean }
  | { readonly type: 'resumed' }
  | { readonly type: 'paused'; readonly pause: IMatchPausedInfo }
  /** The line dropped or the match ended; `reconnecting` follows a drop. */
  | { readonly type: 'closed'; readonly closed: IMatchClosedInfo }
  | { readonly type: 'reconnecting'; readonly offersReconnect: boolean }
  | {
      readonly type: 'failed';
      readonly status: 'error' | 'reload-required';
      readonly error: IMultiplayerError;
    };

type EventType = MatchConnectionEvent['type'];

const OPEN: readonly EventType[] = [
  'connect',
  'ready',
  'resumed',
  'paused',
  'closed',
  'failed',
];

/** Which events each state accepts. */
export const ACCEPTED: Readonly<
  Record<MultiplayerStatus, readonly EventType[]>
> = {
  idle: ['connect'],
  connecting: OPEN,
  ready: OPEN,
  paused: OPEN,
  error: OPEN,
  // A second close names the reason: a drop, then the sign-in that ended.
  closed: ['connect', 'closed', 'reconnecting', 'failed'],
  'reload-required': ['connect', 'failed'],
};

export const NOT_CONNECTED: MatchConnection = {
  status: 'idle',
  offersReconnect: false,
};

/** The state after `event`; the same object when nothing changes. */
export function nextMatchConnection(
  state: MatchConnection,
  event: MatchConnectionEvent,
): MatchConnection {
  if (!ACCEPTED[state.status].includes(event.type)) return state;
  const { offersReconnect } = state;
  switch (event.type) {
    case 'connect':
      return { status: 'connecting', offersReconnect: false };
    case 'ready':
      if (event.aborted)
        return offersReconnect ? { ...state, offersReconnect: false } : state;
      return state.status === 'ready' && !offersReconnect
        ? state
        : { status: 'ready', offersReconnect: false };
    case 'resumed':
      return state.status === 'ready'
        ? state
        : { status: 'ready', offersReconnect };
    case 'paused':
      return { status: 'paused', offersReconnect, pause: event.pause };
    case 'closed':
      return { status: 'closed', offersReconnect: false, closed: event.closed };
    case 'reconnecting':
      return { status: 'connecting', offersReconnect: event.offersReconnect };
    case 'failed':
      return {
        status: event.status,
        offersReconnect,
        error: event.error,
        pause: 'pause' in state ? state.pause : null,
        closed: 'closed' in state ? state.closed : null,
      };
    default: {
      const unhandled: never = event;
      return unhandled;
    }
  }
}

function connectionError(state: MatchConnection): IMultiplayerError | null {
  if ('error' in state) return state.error;
  if (state.status !== 'paused') return null;
  const { reason } = state.pause;
  return {
    code: 'MATCH_PAUSED',
    reason:
      reason === 'peer-pending'
        ? 'Waiting for a player to come back.'
        : MATCH_PAUSE_MESSAGES[reason],
  };
}

/** The fields the screens read; each is null when it does not apply. */
export function matchConnectionView(state: MatchConnection): {
  readonly status: MultiplayerStatus;
  readonly offersReconnect: boolean;
  readonly error: IMultiplayerError | null;
  readonly pausedInfo: IMatchPausedInfo | null;
  readonly closedInfo: IMatchClosedInfo | null;
} {
  return {
    status: state.status,
    offersReconnect: state.offersReconnect,
    error: connectionError(state),
    pausedInfo: 'pause' in state ? state.pause : null,
    closedInfo: 'closed' in state ? state.closed : null,
  };
}
