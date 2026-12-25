import {
  RECONNECT_INITIAL_MS,
  RECONNECT_MAX_MS,
  RECONNECT_MULTIPLIER,
} from '@/types/multiplayer/Protocol';

/** Failed tries after which the player is offered a Reconnect button. */
const TRIES_BEFORE_BUTTON = 2;
/** A try this young is left to finish instead of being started over. */
const FRESH_TRY_MS = 1_000;
/** A connection lost sooner than this did not work: the waits go on growing. */
const WORKING_CONNECTION_MS = RECONNECT_MAX_MS;
/**
 * How many times longer a hidden tab waits once the quick tries are over. The
 * longest wait is then half of RECONNECT_GRACE_MS, so a tab in the background
 * still tries before the match gives its seat up.
 */
const HIDDEN_WAIT_FACTOR = 3;

/**
 * The wait before reconnect attempt `attempt` (from 1). The longest wait
 * doubles up to RECONNECT_MAX_MS and stays there; the wait itself is a random
 * point in its upper half, so the players of a restarted server spread out.
 * At the steady pace a hidden tab waits longer; it tries at once when shown.
 */
export function reconnectDelayMs(attempt: number): number {
  const longest = Math.min(
    RECONNECT_INITIAL_MS * Math.pow(RECONNECT_MULTIPLIER, attempt - 1),
    RECONNECT_MAX_MS,
  );
  const slowed =
    longest === RECONNECT_MAX_MS &&
    typeof document !== 'undefined' &&
    document.visibilityState === 'hidden';
  return (
    longest * (0.5 + Math.random() / 2) * (slowed ? HIDDEN_WAIT_FACTOR : 1)
  );
}

/**
 * Call `onReturn` each time the browser comes back online or the tab becomes
 * visible, until the returned function runs.
 */
export function onBrowserReturn(onReturn: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const onVisible = (): void => {
    if (document.visibilityState === 'visible') onReturn();
  };
  window.addEventListener('online', onReturn);
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    window.removeEventListener('online', onReturn);
    document.removeEventListener('visibilitychange', onVisible);
  };
}

export interface IReconnector {
  /** Tries since the connection was lost; 0 while there is one. */
  attempt(): number;
  /** Whether the quick tries failed, so a player may want to press a button. */
  offersButton(): boolean;
  /** The connection was lost or a try failed: wait, then try. Returns the wait. */
  lost(): number;
  /** Try now instead of waiting. Does nothing while there is a connection. */
  now(): void;
  /** Connected again, or closed for good: no more tries. */
  stop(): void;
}

/**
 * When the match and campaign clients open a new socket after losing one:
 * after `reconnectDelayMs`, for as long as it takes, and at once when the
 * browser returns or the player asks. `open` must replace a socket that is
 * still connecting. Which answers end the tries is each client's decision.
 */
export function createReconnector(open: () => void): IReconnector {
  let away = false;
  let tries = 0;
  let connectedAt = 0;
  let triedAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopListening: (() => void) | null = null;
  const clearTimer = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const tryNow = (): void => {
    clearTimer();
    triedAt = Date.now();
    open();
  };
  const now = (): void => {
    if (!away) return;
    if (timer === null && Date.now() - triedAt < FRESH_TRY_MS) return;
    tryNow();
  };
  return {
    attempt: () => (away ? tries : 0),
    offersButton: () => away && tries > TRIES_BEFORE_BUTTON,
    lost: () => {
      if (!away && Date.now() - connectedAt >= WORKING_CONNECTION_MS) tries = 0;
      away = true;
      tries += 1;
      clearTimer();
      stopListening ??= onBrowserReturn(now);
      const delay = reconnectDelayMs(tries);
      timer = setTimeout(tryNow, delay);
      return delay;
    },
    now,
    stop: () => {
      if (away) connectedAt = Date.now();
      away = false;
      clearTimer();
      stopListening?.();
      stopListening = null;
    },
  };
}
