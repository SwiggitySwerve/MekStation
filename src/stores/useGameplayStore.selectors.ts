/**
 * Pure selector functions for `useGameplayStore`.
 *
 * Pulled out of the main store file so the per-file LOC budget stays
 * under the lint warning threshold. Kept as pure functions (no
 * `useGameplayStore` import) to avoid a circular module dep — the
 * hook wrappers (`useSelectedUnit`, `useIsGameCompleted`) live in the
 * main store file and call into these selectors.
 */

import type { IGameSession } from '@/types/gameplay';

import { GameStatus } from '@/types/gameplay';

/**
 * Per `add-victory-and-post-battle-summary` design D7 + spec
 * `game-session-management` "Game Completed Store Projection": the
 * combat page reads this selector to decide when to redirect to the
 * victory screen. Centralized here so the redirect logic in
 * `/gameplay/games/[id]` is one line and the selector itself is
 * unit-testable in isolation. Returns `true` exactly when the
 * session's `currentState.status === GameStatus.Completed`.
 *
 * Selector form is a function that takes the entire store state and
 * returns the boolean — usable directly via
 * `useGameplayStore(selectIsGameCompleted)` in components.
 */
export const selectIsGameCompleted = (state: {
  session: IGameSession | null;
}): boolean => state.session?.currentState.status === GameStatus.Completed;

export const selectLocalMatchStatus = (state: {
  localMatchStatus: 'live' | 'guestPending' | 'hostPending' | 'aborted';
}): 'live' | 'guestPending' | 'hostPending' | 'aborted' =>
  state.localMatchStatus;

export const selectLocalMatchGraceRemainingMs = (state: {
  localMatchGraceRemainingMs: number | null;
}): number | null => state.localMatchGraceRemainingMs;
