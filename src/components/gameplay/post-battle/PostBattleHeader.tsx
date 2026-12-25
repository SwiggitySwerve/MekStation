/**
 * PostBattleHeader
 *
 * Top-of-page header for the post-battle review surface. Shows the
 * outcome banner (Victory / Defeat / Draw) and the
 * linked contract name when present. Mirrors the visual treatment of
 * the existing victory screen so the two pages feel like siblings.
 *
 * Pure presentational — caller resolves contract name + outcome label
 * before passing them in.
 *
 * @module components/gameplay/post-battle/PostBattleHeader
 */

import React from 'react';

import type { BattleResult } from '@/types/gameplay/BattleResult';

import { KindSign } from '@/components/ui/LogKind';
import {
  type ICombatOutcome,
  CombatEndReason,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  crippleEndLabel,
  freeForAllEndLabel,
  victoryReasonLabel,
} from '@/utils/gameplay/postBattleReport';

import {
  battleEndKind,
  battleResultBanner,
  freeForAllWinner,
} from './battleResultBanner';

export interface PostBattleHeaderProps {
  /** Hand-off shape from the engine. */
  readonly outcome: ICombatOutcome;
  /** Side this UI player controls. Defaults to Player. */
  readonly playerSide?: GameSide;
  /** Resolved contract display name; null when standalone skirmish. */
  readonly contractName?: string | null;
}

/** The same words as the victory screen, from this player's side. */
function endReasonLabel(reason: CombatEndReason, result: BattleResult): string {
  switch (reason) {
    case CombatEndReason.Destruction:
      return victoryReasonLabel('destruction', result);
    case CombatEndReason.Concede:
      return victoryReasonLabel('concede', result);
    case CombatEndReason.TurnLimit:
      return victoryReasonLabel('turn_limit');
    case CombatEndReason.ObjectiveMet:
      return victoryReasonLabel('objective');
    case CombatEndReason.Withdrawal:
      return 'Withdrawal';
    case CombatEndReason.Aborted:
      return 'Battle Aborted';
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
  const winnerName = freeForAllWinner(outcome.report);
  const reasonText =
    crippleEndLabel(outcome.report, outcomeKey) ??
    freeForAllEndLabel(outcome.report) ??
    endReasonLabel(outcome.endReason, outcomeKey);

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
        <KindSign
          kind={battleEndKind(reasonText, outcome.endReason, outcomeKey)}
          word=""
        />
        <span className="ml-1.5">{reasonText}</span> &middot;{' '}
        <KindSign kind="turns" word="Turn" /> {outcome.report.turnCount}
        {winnerName && (
          <>
            {' '}
            &middot; {winnerName} <KindSign kind="victory" word="Wins" />
          </>
        )}
      </p>
      {contractName ? (
        <p
          className="text-text-theme-secondary mt-2 text-sm"
          data-testid="post-battle-contract-name"
        >
          <KindSign kind="contract" word="Contract:" />{' '}
          <span className="font-medium">{contractName}</span>
        </p>
      ) : null}
    </div>
  );
}
