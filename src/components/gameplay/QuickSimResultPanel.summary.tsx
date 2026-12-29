import React from 'react';

import type { IBatchResult } from '@/types/simulation/QuickResolveResultTypes';

import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { useBattleViewer } from './battleSidesContext';
import { pickerLook } from './forcePickerLook';

/** "0.624" → "62%" with no decimal. Spec uses integer percentages. */
function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

/**
 * Spec § Most Likely Outcome:
 *   probability > 0.8 → High, 0.6–0.8 → Moderate, < 0.6 → Low.
 */
function confidenceLabel(probability: number): 'High' | 'Moderate' | 'Low' {
  if (probability > 0.8) return 'High';
  if (probability >= 0.6) return 'Moderate';
  return 'Low';
}

function sideLabel(side: GameSide): string {
  return side === GameSide.Player ? 'Player' : 'Opponent';
}

/**
 * Build the headline string from the result. Draws never carry a
 * confidence qualifier (per spec scenario "Draw headline omits confidence").
 */
function buildHeadline(result: IBatchResult): string {
  const side = result.mostLikelyOutcome;
  if (side === 'draw') {
    return 'Most Likely Outcome: Draw';
  }
  const probability =
    side === GameSide.Player
      ? result.winProbability.player
      : result.winProbability.opponent;
  const sideName = sideLabel(side);
  return `Most Likely Outcome: ${sideName} Victory (${confidenceLabel(probability)})`;
}

/**
 * Spec a11y: bar's aria-label MUST equal "Win probabilities: Player N%, Opponent N%, Draw N%".
 */
function buildBarAriaLabel(result: IBatchResult): string {
  return `Win probabilities: Player ${pct(result.winProbability.player)}, Opponent ${pct(result.winProbability.opponent)}, Draw ${pct(result.winProbability.draw)}`;
}

interface WinProbabilityBarProps {
  readonly compact?: boolean;
  result: IBatchResult;
}

/**
 * Stacked horizontal bar — three segments in player → opponent → draw
 * order. Each segment's width is `probability * 100%`. Inline percent
 * label is hidden for any segment narrower than 10% per spec.
 */
function WinProbabilityBar({
  result,
  compact = false,
}: WinProbabilityBarProps): React.ReactElement {
  const viewer = useBattleViewer();
  const playerWidth = result.winProbability.player * 100;
  const opponentWidth = result.winProbability.opponent * 100;
  const drawWidth = result.winProbability.draw * 100;

  return (
    <div
      role="img"
      aria-label={buildBarAriaLabel(result)}
      data-testid={compact ? undefined : 'win-probability-bar'}
      className={
        compact
          ? 'border-edge-box flex h-2.5 w-32 flex-shrink-0 overflow-hidden rounded-full border'
          : 'border-edge-box rounded-control flex h-10 w-full overflow-hidden border'
      }
    >
      <div
        className={`flex items-center justify-center text-xs font-semibold text-white ${pickerLook('player', viewer).probability}`}
        style={{ width: `${playerWidth}%` }}
        data-testid={compact ? undefined : 'win-probability-player'}
      >
        {!compact && playerWidth >= 10 && pct(result.winProbability.player)}
      </div>
      <div
        className={`flex items-center justify-center text-xs font-semibold text-white ${pickerLook('opponent', viewer).probability}`}
        style={{ width: `${opponentWidth}%` }}
        data-testid={compact ? undefined : 'win-probability-opponent'}
      >
        {!compact && opponentWidth >= 10 && pct(result.winProbability.opponent)}
      </div>
      <div
        className="bg-surface-raised flex items-center justify-center text-xs font-semibold text-white"
        style={{ width: `${drawWidth}%` }}
        data-testid={compact ? undefined : 'win-probability-draw'}
      >
        {!compact && drawWidth >= 10 && pct(result.winProbability.draw)}
      </div>
    </div>
  );
}

export { pct, buildHeadline, buildBarAriaLabel, WinProbabilityBar };
