/**
 * Concede Button
 *
 * The local battle menu asks for an explicit decision before ending the
 * match for the player's whole side. The engine records GameEnded before
 * the victory route reads the result.
 *
 * The button is a no-op (and rendered disabled) when the match has
 * already ended so a player cannot concede twice.
 */

import { useRouter } from 'next/router';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';

import type {
  IGameplaySessionIntents,
  IGameplaySessionPort,
} from '@/types/gameplay/GameplaySessionPort';

import { AppIcon } from '@/components/ui/AppIcon';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameEventType, GameSide } from '@/types/gameplay';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

import { useBattleSurface } from './compactBattle/BattleSurface';
import { InlineOrderConfirmation } from './compactBattle/InlineOrderConfirmation';
import { CONCEDE_SIDE_WARNING } from './concessionCopy';

// =============================================================================
// Types
// =============================================================================

export interface ConcedeButtonProps {
  /** Live interactive session — provides `concede(side)` + event log. */
  readonly interactiveSession: IGameplaySessionPort & IGameplaySessionIntents;
  /** Session id used to build the post-battle / victory route. */
  readonly sessionId: string;
  /** Side this UI player controls. Concede ends the match for this side. */
  readonly playerSide: GameSide;
  /**
   * Optional override for navigation. Defaults to Next router.push().
   * Exposed for tests so the smoke test does not need to mock router.
   */
  readonly onNavigate?: (path: string) => void;
}

/** How often the event log is read for the end of the match. */
const GAME_END_POLL_MS = 50;

// =============================================================================
// Component
// =============================================================================

/**
 * The match keeps running during confirmation. Watch the event log so we
 * can detect the `GameEnded` event regardless of how it was emitted
 * (concede vs. AI destruction). Polling is cheap and avoids coupling to a
 * global pub/sub.
 */
export function ConcedeButton({
  interactiveSession,
  sessionId,
  playerSide,
  onNavigate,
}: ConcedeButtonProps): React.ReactElement {
  const router = useRouter();
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const confirmId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const surface = useBattleSurface();
  const menuVisible = !surface || surface.panel === 'menu';
  useEffect(() => {
    setIsConfirmOpen(false);
  }, [interactiveSession, sessionId, playerSide, menuVisible]);
  const [hasNavigated, setHasNavigated] = useState(false);

  // Determine whether the match is already over so we can disable
  // the control instead of letting the player click into a no-op.
  const isGameOver = interactiveSession.isGameOver();

  const ownsCurrentSession = useCallback(() => {
    const current = useGameplayStore.getState();
    // Standalone callers can supply their own navigation without a store.
    if (!current.session && !current.interactiveSession) return true;
    return (
      current.interactiveSession === interactiveSession &&
      current.session?.id === sessionId &&
      interactiveSession.getSession().id === sessionId
    );
  }, [interactiveSession, sessionId]);

  // Centralized navigation helper — uses the override if provided so
  // tests can assert without a real router.
  const navigateToVictory = useCallback(() => {
    if (!ownsCurrentSession()) return;
    const current = useGameplayStore.getState();
    if (current.interactiveSession === interactiveSession) {
      if (!current.checkGameOver()) return;
    }
    setHasNavigated(true);
    // The sandbox battle is saved nowhere: its page shows how it ended.
    if (sessionId === SANDBOX_BATTLE_ID) return;
    const path = `/gameplay/games/${sessionId}/victory`;
    if (onNavigate) {
      onNavigate(path);
    } else {
      void router.push(path);
    }
  }, [interactiveSession, onNavigate, ownsCurrentSession, router, sessionId]);

  const handleOpenConfirm = useCallback(() => {
    if (isGameOver) return;
    setIsConfirmOpen((open) => !open);
  }, [isGameOver]);

  // The question hides the trigger: it takes focus back once it shows again.
  const cancelled = useRef(false);
  const handleCancel = useCallback(() => {
    cancelled.current = true;
    setIsConfirmOpen(false);
  }, []);
  useEffect(() => {
    if (isConfirmOpen || !cancelled.current) return;
    cancelled.current = false;
    trigger.current?.focus();
  }, [isConfirmOpen]);

  const handleConfirm = useCallback(() => {
    // Defensive: re-check before mutating in case the game ended
    // between opening the review and clicking confirm.
    if (!ownsCurrentSession() || interactiveSession.isGameOver()) {
      setIsConfirmOpen(false);
      return;
    }
    interactiveSession.concede(playerSide);
    setIsConfirmOpen(false);
    // The session is now Completed; navigate immediately. We also
    // run the GameEnded effect below as a safety net for any other
    // game-end source (e.g. opponent destruction during AI turn).
    navigateToVictory();
  }, [interactiveSession, playerSide, navigateToVictory, ownsCurrentSession]);

  // Watch for `GameEnded` events that originate from sources OTHER
  // than this button (AI turn, destruction). A timer, not an animation
  // frame: an idle battle must not make the browser produce frames
  // (effects/boardMotion.module.css).
  useEffect(() => {
    if (hasNavigated) return;
    const id = setInterval(() => {
      const ended = interactiveSession
        .getSession()
        .events.some((e) => e.type === GameEventType.GameEnded);
      if (!ended) return;
      clearInterval(id);
      setHasNavigated(true);
      navigateToVictory();
    }, GAME_END_POLL_MS);
    return () => clearInterval(id);
  }, [hasNavigated, interactiveSession, navigateToVictory]);

  // The sandbox battle stays on its page when it ends: nothing to concede.
  if (isGameOver && sessionId === SANDBOX_BATTLE_ID) return <></>;

  return (
    <>
      <button
        type="button"
        ref={trigger}
        aria-expanded={isConfirmOpen}
        aria-controls={isConfirmOpen ? confirmId : undefined}
        onClick={handleOpenConfirm}
        disabled={isGameOver}
        className="border-tactical-danger/70 bg-tactical-danger/15 text-tactical-danger hover:border-tactical-danger hover:bg-tactical-danger/25 focus-visible:ring-tactical-text-strong rounded-control inline-flex min-h-11 items-center gap-1 border px-2 text-sm font-normal whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 lg:pointer-fine:min-h-9"
        data-testid="concede-button"
        aria-label="Concede Match"
        title={isGameOver ? 'Match already ended' : 'Concede the match'}
      >
        <AppIcon name="concede" size="inline" />
        Concede
      </button>

      {isConfirmOpen && menuVisible && (
        <InlineOrderConfirmation
          id={confirmId}
          takesOver
          title="Concede match?"
          testId="concede"
          confirmLabel="Concede Match"
          dangerConfirm
          disabled={isGameOver}
          onDismiss={() => setIsConfirmOpen(false)}
          onCancel={handleCancel}
          onConfirm={handleConfirm}
        >
          <p
            className="text-tactical-danger"
            data-testid="concede-confirm-scope"
          >
            {CONCEDE_SIDE_WARNING}
          </p>
        </InlineOrderConfirmation>
      )}
    </>
  );
}
