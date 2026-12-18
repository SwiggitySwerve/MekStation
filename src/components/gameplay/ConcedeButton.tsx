/**
 * Concede Button
 *
 * The local battle menu asks for an explicit decision before ending the
 * match for the player's whole side. The engine records GameEnded before
 * the victory route reads the result.
 *
 * The button is a no-op (and rendered disabled) when the match has
 * already ended so a player cannot concede twice.
 *
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 * @spec openspec/specs/tactical-map-interface/spec.md (Command Preview Lifecycle)
 */

import { useRouter } from 'next/router';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';

import type {
  IGameplaySessionIntents,
  IGameplaySessionPort,
} from '@/types/gameplay/GameplaySessionPort';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameEventType, GameSide } from '@/types/gameplay';

import { useBattleSurface } from './compactBattle/BattleSurface';
import { InlineOrderConfirmation } from './compactBattle/InlineOrderConfirmation';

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
  /** Optional className for layout overrides. */
  readonly className?: string;
}

/** White flag: marks concede as ending the whole match, not one unit. */
function ConcedeIcon(): React.ReactElement {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="size-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3.5 14V2.5M3.5 3h8l-1.75 2.75L11.5 8.5h-8" />
    </svg>
  );
}

// =============================================================================
// Component
// =============================================================================

/**
 * The match keeps running during confirmation. Watch the event log so we
 * can detect the `GameEnded` event regardless of how it was emitted
 * (concede vs. AI destruction). Polling is cheap (one read per
 * animation frame at most) and avoids coupling to a global pub/sub.
 */
export function ConcedeButton({
  interactiveSession,
  sessionId,
  playerSide,
  onNavigate,
  className = '',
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

  const handleCancel = useCallback(() => {
    setIsConfirmOpen(false);
    trigger.current?.focus();
  }, []);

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
  // than this button (AI turn, destruction). The browser's
  // requestAnimationFrame loop is cheap and avoids a second event
  // bus dependency.
  useEffect(() => {
    if (hasNavigated) return;
    let frameId: number | null = null;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      const session = interactiveSession.getSession();
      const ended = session.events.some(
        (e) => e.type === GameEventType.GameEnded,
      );
      if (ended) {
        setHasNavigated(true);
        navigateToVictory();
        return;
      }
      frameId = requestAnimationFrame(tick);
    };

    // requestAnimationFrame is unavailable in some test environments;
    // gracefully fall back to setTimeout so this component still works
    // under jest/jsdom without explicit polyfills.
    if (typeof requestAnimationFrame === 'function') {
      frameId = requestAnimationFrame(tick);
    } else {
      const id = setTimeout(tick, 50);
      return () => {
        cancelled = true;
        clearTimeout(id);
      };
    }
    return () => {
      cancelled = true;
      if (frameId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(frameId);
      }
    };
  }, [hasNavigated, interactiveSession, navigateToVictory]);

  return (
    <>
      <button
        type="button"
        ref={trigger}
        aria-expanded={isConfirmOpen}
        aria-controls={isConfirmOpen ? confirmId : undefined}
        onClick={handleOpenConfirm}
        disabled={isGameOver}
        className={`border-tactical-danger/70 bg-tactical-danger/15 text-tactical-danger hover:border-tactical-danger hover:bg-tactical-danger/25 focus-visible:ring-tactical-primary/70 inline-flex min-h-11 items-center gap-1.5 rounded-md border px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 lg:pointer-fine:min-h-9 ${className}`}
        data-testid="concede-button"
        aria-label="Concede match"
        title={isGameOver ? 'Match already ended' : 'Concede the match'}
      >
        <ConcedeIcon />
        Concede
      </button>

      {isConfirmOpen && menuVisible && (
        <InlineOrderConfirmation
          id={confirmId}
          title="Concede match?"
          testId="concede"
          confirmLabel="Concede match"
          disabled={isGameOver}
          onDismiss={() => setIsConfirmOpen(false)}
          onCancel={handleCancel}
          onConfirm={handleConfirm}
        >
          <p>Your forces will withdraw. This cannot be undone.</p>
          <p
            className="text-tactical-danger mt-1"
            data-testid="concede-confirm-scope"
          >
            The battle ends as a loss for every unit on your side.
          </p>
        </InlineOrderConfirmation>
      )}
    </>
  );
}

export default ConcedeButton;
