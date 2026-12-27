import React from 'react';

import { getPhaseDisplayName } from '@/components/gameplay/EventLogDisplay.helpers';
import { turnSideLabel } from '@/components/gameplay/turnSequence/turnPresentation';
import { GamePhase, GameSide } from '@/types/gameplay';
import { isFreeForAll } from '@/utils/gameplay/battleSides';

import { useBattleSides } from './battleSidesContext';
import { EXTRA_SIDE_LOOKS, isExtraSide } from './sideLook';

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

/**
 * Each phase's hue: the banner background, and the compact banner's left rule
 * on a neutral surface.
 */
function getPhaseColor(phase: GamePhase): {
  readonly background: string;
  readonly accent: string;
} {
  switch (phase) {
    case GamePhase.Initiative:
      return { background: 'bg-blue-600', accent: 'border-blue-500' };
    case GamePhase.Movement:
      return { background: 'bg-green-600', accent: 'border-green-500' };
    case GamePhase.WeaponAttack:
      return { background: 'bg-red-600', accent: 'border-red-500' };
    case GamePhase.PhysicalAttack:
      return { background: 'bg-orange-600', accent: 'border-orange-500' };
    case GamePhase.Heat:
      return { background: 'bg-yellow-600', accent: 'border-yellow-500' };
    default:
      return {
        background: 'bg-surface-raised',
        accent: 'border-border-theme-strong',
      };
  }
}

/**
 * Active-side token colors. We surface the same blue/red palette the hex map
 * uses for unit tokens (blue-500 = Player, red-500 = Opponent) as a background
 * accent next to the turn indicator, so the banner shows BOTH the current phase
 * (the banner's own color) AND whose side is acting without color conflicts.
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
}: PhaseBannerProps): React.ReactElement {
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
        className={`bg-surface-raised text-text-theme-primary flex h-8 flex-nowrap items-center gap-2 overflow-hidden rounded border-l-4 ${phaseColor.accent} px-2 text-xs whitespace-nowrap ${className}`}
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
      </div>
    );
  }

  return (
    <div
      className={`${phaseColor.background} flex items-center justify-between px-4 py-2 text-white ${className}`}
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
      </div>
    </div>
  );
}
