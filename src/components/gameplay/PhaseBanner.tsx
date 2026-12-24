/**
 * Phase Banner Component
 * Displays the current game phase and turn information.
 */

import React from 'react';

import { getPhaseDisplayName } from '@/components/gameplay/EventLogDisplay.helpers';
import { turnSideLabel } from '@/components/gameplay/turnSequence/turnPresentation';
import { GamePhase, GameSide } from '@/types/gameplay';
import { isFreeForAll } from '@/utils/gameplay/battleSides';

import { useBattleSides } from './battleSidesContext';
import { EXTRA_SIDE_LOOKS, isExtraSide } from './sideLook';

// =============================================================================
// Types
// =============================================================================

export interface PhaseBannerProps {
  /** Current game phase */
  phase: GamePhase;
  /** Current turn number */
  turn: number;
  /** Which side's turn it is */
  activeSide: GameSide | null;
  phaseLabel?: string;
  turnLabel?: string;
  /** Is it the player's turn to act? */
  isPlayerTurn: boolean;
  /**
   * The viewer's seat side. `null` marks a seatless viewer or spectator,
   * who sees the active side named instead of "Opponent's Turn".
   * Omitted keeps the player wording.
   */
  viewerSide?: GameSide | null;
  /** Optional additional status text */
  statusText?: string;
  /** Optional className for styling */
  className?: string;
  /**
   * Single-line ~32px banner on a neutral surface with a phase accent,
   * for space-constrained hosts such as the hosted match on phones.
   */
  compact?: boolean;
}

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Get phase color for styling.
 */
function getPhaseColor(phase: GamePhase): string {
  switch (phase) {
    case GamePhase.Initiative:
      return 'bg-blue-600';
    case GamePhase.Movement:
      return 'bg-green-600';
    case GamePhase.WeaponAttack:
      return 'bg-red-600';
    case GamePhase.PhysicalAttack:
      return 'bg-orange-600';
    case GamePhase.Heat:
      return 'bg-yellow-600';
    case GamePhase.End:
      return 'bg-surface-raised';
    default:
      return 'bg-surface-raised';
  }
}

/**
 * Phase accent for the compact banner: the same hue family as the
 * default banner background, used as a left rule on a neutral surface.
 */
function getCompactPhaseAccent(phase: GamePhase): string {
  switch (phase) {
    case GamePhase.Initiative:
      return 'border-blue-500';
    case GamePhase.Movement:
      return 'border-green-500';
    case GamePhase.WeaponAttack:
      return 'border-red-500';
    case GamePhase.PhysicalAttack:
      return 'border-orange-500';
    case GamePhase.Heat:
      return 'border-yellow-500';
    default:
      return 'border-border-theme-strong';
  }
}

// =============================================================================
// Component
// =============================================================================

/**
 * Per `add-interactive-combat-core-ui` § 10.3: active-side token
 * colors. We surface the same blue/red palette the hex map uses for
 * unit tokens (blue-500 = Player, red-500 = Opponent) as a
 * background accent next to the turn indicator, so the banner shows
 * BOTH the current phase (existing full-width colored background)
 * AND whose side is acting without color conflicts.
 */
function getActiveSideClasses(
  side: GameSide,
  sides: readonly GameSide[],
): {
  readonly dot: string;
  readonly text: string;
  readonly label: string;
} {
  const label = turnSideLabel(side, sides);
  if (isExtraSide(side))
    return {
      dot: `${EXTRA_SIDE_LOOKS[side].varClass} bg-(--side-color)`,
      text: 'text-white',
      label,
    };
  if (side === GameSide.Player) {
    return { dot: 'bg-blue-500', text: 'text-blue-100', label };
  }
  return { dot: 'bg-red-500', text: 'text-red-100', label };
}

/**
 * A seatless viewer has no opponent, so it reads the active side by name;
 * a seated viewer keeps the player wording.
 */
function defaultTurnText(
  phase: GamePhase,
  activeSide: GameSide | null,
  isPlayerTurn: boolean,
  viewerSide: GameSide | null | undefined,
  compact: boolean,
  sides: readonly GameSide[],
): string {
  if (viewerSide === null && activeSide !== null) {
    const side = turnSideLabel(activeSide, sides);
    if (compact)
      return phase === GamePhase.Initiative
        ? `${side} picks`
        : `${side}'s turn`;
    return phase === GamePhase.Initiative
      ? `${side} Side Chooses Order`
      : `${side} Side's Turn`;
  }
  if (isPlayerTurn) return 'Your Turn';
  const named =
    activeSide !== null && (isFreeForAll(sides) || isExtraSide(activeSide));
  return named
    ? `${turnSideLabel(activeSide, sides)}'s Turn`
    : "Opponent's Turn";
}

/**
 * Per `add-interactive-combat-core-ui` § 1.3: on screens narrower than
 * `lg:` (1024px) the record-sheet pane collapses into a drawer. The
 * banner hosts the toggle so the drawer control is always in the
 * persistent HUD. Optional — omitting the handler hides the button
 * and preserves the legacy banner shape for callers (PhaseBanner
 * tests, e2e) that don't opt in.
 */
export interface PhaseBannerDrawerToggle {
  readonly isDrawerOpen: boolean;
  readonly onToggleDrawer: () => void;
}

/**
 * Phase banner showing current game state.
 */
export function PhaseBanner({
  phase,
  turn,
  activeSide,
  phaseLabel,
  turnLabel,
  isPlayerTurn,
  viewerSide,
  statusText,
  className = '',
  compact = false,
  drawer,
}: PhaseBannerProps & {
  readonly drawer?: PhaseBannerDrawerToggle;
}): React.ReactElement {
  const sides = useBattleSides();
  const phaseColor = getPhaseColor(phase);
  const turnText =
    turnLabel ??
    defaultTurnText(
      phase,
      activeSide,
      isPlayerTurn,
      viewerSide,
      compact,
      sides,
    );
  const sideClasses = getActiveSideClasses(
    activeSide ?? GameSide.Player,
    sides,
  );
  const phaseName = phaseLabel ?? getPhaseDisplayName(phase);
  // Bravo is the engine's Opponent side. A seated player already sees
  // whose turn it is, so an absolute label could contradict "Your Turn".
  const showSide = activeSide !== null && viewerSide == null;

  if (compact) {
    return (
      <div
        className={`bg-surface-raised text-text-theme-primary flex h-8 flex-nowrap items-center gap-2 overflow-hidden rounded border-l-4 ${getCompactPhaseAccent(phase)} px-2 text-xs whitespace-nowrap ${className}`}
        role="banner"
        aria-live="polite"
        data-testid="phase-banner"
        data-compact="true"
      >
        <span
          className="min-w-0 shrink truncate text-sm font-semibold"
          data-testid="phase-name"
          title={phaseName}
        >
          {phaseName}
        </span>
        <span
          className="text-text-theme-secondary min-w-0 shrink-[2] truncate"
          data-testid="turn-indicator"
          title={turnText}
        >
          {turnText}
        </span>
        {showSide && (
          <span
            className="flex shrink-0 items-center gap-1 font-semibold tracking-wide uppercase"
            data-testid="active-side-indicator"
            data-side={activeSide}
            aria-label={`Active side: ${sideClasses.label}`}
          >
            <span
              className={`h-2 w-2 rounded-full ${sideClasses.dot}`}
              aria-hidden="true"
            />
            <span className="max-[359px]:sr-only">{sideClasses.label}</span>
          </span>
        )}
        {statusText && (
          <span
            className="text-text-theme-secondary min-w-0 shrink-[3] truncate"
            title={statusText}
          >
            {statusText}
          </span>
        )}
        <span
          className="ml-auto flex shrink-0 items-center gap-0.5 font-semibold"
          data-testid="compact-turn"
        >
          <span className="text-text-theme-muted" aria-hidden="true">
            T
          </span>
          <span className="sr-only">Turn </span>
          <span data-testid="turn-number">{turn}</span>
        </span>
        {drawer && (
          <button
            type="button"
            onClick={drawer.onToggleDrawer}
            className="bg-surface-base hover:bg-surface-deep focus-visible:outline-accent h-6 shrink-0 rounded px-2 text-[11px] font-semibold tracking-wide uppercase focus-visible:outline focus-visible:outline-2 lg:hidden"
            data-testid="record-sheet-drawer-toggle"
            aria-expanded={drawer.isDrawerOpen}
            aria-controls="record-sheet-drawer"
          >
            {drawer.isDrawerOpen ? 'Close Sheet' : 'Record Sheet'}
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      className={`${phaseColor} flex items-center justify-between px-4 py-2 text-white ${className}`}
      role="banner"
      aria-live="polite"
      data-testid="phase-banner"
    >
      <div className="flex items-center gap-4">
        <span className="text-lg font-bold" data-testid="phase-name">
          {phaseName}
        </span>
        <span className="text-sm opacity-90">-</span>
        <span className="text-sm font-medium" data-testid="turn-indicator">
          {turnText}
        </span>
        {showSide && (
          <span
            className="flex items-center gap-1 rounded-full bg-black/25 px-2 py-0.5 text-xs font-semibold tracking-wide uppercase"
            data-testid="active-side-indicator"
            data-side={activeSide}
            aria-label={`Active side: ${sideClasses.label}`}
          >
            <span
              className={`h-2.5 w-2.5 rounded-full ${sideClasses.dot}`}
              aria-hidden="true"
            />
            <span className={sideClasses.text}>{sideClasses.label}</span>
          </span>
        )}
        {statusText && (
          <>
            <span className="text-sm opacity-90">-</span>
            <span className="text-sm">{statusText}</span>
          </>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className="text-sm opacity-75">Turn</span>
        <span
          className="rounded bg-black/20 px-3 py-1 text-xl font-bold"
          data-testid="turn-number"
        >
          {turn}
        </span>
        {drawer && (
          <button
            type="button"
            onClick={drawer.onToggleDrawer}
            className="ml-2 rounded bg-black/25 px-3 py-1 text-xs font-semibold tracking-wide uppercase hover:bg-black/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white lg:hidden"
            data-testid="record-sheet-drawer-toggle"
            aria-expanded={drawer.isDrawerOpen}
            aria-controls="record-sheet-drawer"
          >
            {drawer.isDrawerOpen ? 'Close Sheet' : 'Record Sheet'}
          </button>
        )}
      </div>
    </div>
  );
}
