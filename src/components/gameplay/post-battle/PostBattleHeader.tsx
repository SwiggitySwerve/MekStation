/**
 * PostBattleHeader
 *
 * Top-of-page header for the post-battle review surface. Shows the
 * outcome banner (Victory / Defeat / Draw), the match id, and the
 * linked contract name when present. Mirrors the visual treatment of
 * the existing victory screen so the two pages feel like siblings.
 *
 * Pure presentational — caller resolves contract name + outcome label
 * before passing them in.
 *
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @module components/gameplay/post-battle/PostBattleHeader
 */

import React from 'react';

import {
  type ICombatOutcome,
  CombatEndReason,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { crippleEndLabel } from '@/utils/gameplay/postBattleReport';

import { battleResultBanner } from './battleResultBanner';

export interface PostBattleHeaderProps {
  /** Hand-off shape from the engine. */
  readonly outcome: ICombatOutcome;
  /** Side this UI player controls. Defaults to Player. */
  readonly playerSide?: GameSide;
  /** Resolved contract display name; null when standalone skirmish. */
  readonly contractName?: string | null;
}

/**
 * Map the engine's `CombatEndReason` enum onto a short, human-readable
 * label rendered in the header. The engine uses snake-case identifiers,
 * the UI uses Title Case.
 */
function endReasonLabel(reason: CombatEndReason): string {
  switch (reason) {
    case CombatEndReason.Destruction:
      return 'Destruction';
    case CombatEndReason.Concede:
      return 'Concede';
    case CombatEndReason.TurnLimit:
      return 'Turn Limit';
    case CombatEndReason.ObjectiveMet:
      return 'Objective Met';
    case CombatEndReason.Withdrawal:
      return 'Withdrawal';
    default:
      return String(reason);
  }
}

export function PostBattleHeader({
  outcome,
  playerSide = GameSide.Player,
  contractName = null,
}: PostBattleHeaderProps): React.ReactElement {
  const {
    result: outcomeKey,
    label: outcomeLabel,
    color: outcomeColorClass,
  } = battleResultBanner(outcome.report.winner, playerSide);

  return (
    <div
      className="mb-8 text-center"
      data-testid="post-battle-header"
      data-outcome={outcomeKey}
    >
      <h1
        className={`text-5xl font-black tracking-tight ${outcomeColorClass}`}
        data-testid="post-battle-outcome"
      >
        {outcomeLabel}
      </h1>
      <p
        className="text-text-theme-secondary mt-2 text-base"
        data-testid="post-battle-end-reason"
      >
        {crippleEndLabel(
          outcome.report,
          outcomeKey === 'defeat' ? 'loser' : 'winner',
        ) ?? endReasonLabel(outcome.endReason)}{' '}
        &middot; Turn {outcome.report.turnCount}
      </p>
      <p
        className="text-text-theme-muted mt-1 font-mono text-xs"
        data-testid="post-battle-match-id"
      >
        Match {outcome.matchId}
      </p>
      {contractName ? (
        <p
          className="text-text-theme-secondary mt-2 text-sm"
          data-testid="post-battle-contract-name"
        >
          Contract: <span className="font-medium">{contractName}</span>
        </p>
      ) : null}
    </div>
  );
}

export default PostBattleHeader;
