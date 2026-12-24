import {
  RECONNECT_INITIAL_MS,
  RECONNECT_MAX_MS,
  RECONNECT_MULTIPLIER,
} from '@/types/multiplayer/Protocol';

/** The wait before reconnect attempt `attempt` (from 1): doubles, then capped. */
export function reconnectDelayMs(attempt: number): number {
  return Math.min(
    RECONNECT_INITIAL_MS * Math.pow(RECONNECT_MULTIPLIER, attempt - 1),
    RECONNECT_MAX_MS,
  );
}
