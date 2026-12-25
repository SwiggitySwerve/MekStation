import React from 'react';

import type {
  BattleWinner,
  IBattleCorrectionRecord,
  IBattleResultSummary,
} from '@/types/campaign/BattleCorrection';

import { KindLogRow, KindSign, type LogKind } from '@/components/ui/LogKind';
import { GameSide } from '@/types/gameplay';
import { plural } from '@/utils/formatting/plural';

import { Ledger } from './GmCampaignLedgerProjection';

/** Who won, from the company's side. */
export const WINNERS: readonly {
  readonly winner: BattleWinner;
  readonly label: string;
  readonly kind: LogKind;
}[] = [
  { winner: GameSide.Player, label: 'Your Company Won', kind: 'victory' },
  { winner: GameSide.Opponent, label: 'The Enemy Won', kind: 'defeat' },
  { winner: 'draw', label: 'Draw', kind: 'draw' },
];

export const winnerOf = (winner: BattleWinner) =>
  WINNERS.find((entry) => entry.winner === winner) ?? WINNERS[2];

const COUNTS: readonly {
  readonly key: Exclude<keyof IBattleResultSummary, 'winner'>;
  readonly label: string;
}[] = [
  { key: 'companyUnitsDestroyed', label: 'company units destroyed' },
  { key: 'enemyUnitsDestroyed', label: 'enemy units destroyed' },
  { key: 'pilotsKilled', label: 'pilots killed' },
];

/** The numbers a correction changed, such as "pilots killed 1 → 0". */
function changedCounts({ before, after }: IBattleCorrectionRecord): string {
  return COUNTS.filter(({ key }) => before[key] !== after[key])
    .map(({ key, label }) => `${label} ${before[key]} → ${after[key]}`)
    .join(', ');
}

/** What replaced what, for every player of the campaign, the newest first. */
export function BattleCorrectionHistory({
  corrections,
}: {
  readonly corrections: readonly IBattleCorrectionRecord[];
}): React.ReactElement {
  return (
    <Ledger
      title="Corrected Battles"
      testId="battle-correction-history"
      empty="No battle has been corrected."
    >
      {corrections.toReversed().map((correction) => {
        const { correctedAt, before, after, lost, reason } = correction;
        const [was, is] = [winnerOf(before.winner), winnerOf(after.winner)];
        const [from, backTo] = [lost.from, lost.backTo].map((iso) =>
          iso.slice(0, 10),
        );
        return (
          <KindLogRow
            key={correctedAt}
            kind="byHand"
            word="Corrected"
            text={
              <>
                <KindSign kind={was.kind} word={was.label} />
                {was !== is && (
                  <>
                    {' → '}
                    <KindSign kind={is.kind} word={is.label} />
                  </>
                )}{' '}
                {changedCounts(correction)}
              </>
            }
            detail={
              <span className="text-text-theme-secondary block text-xs">
                {reason}
                <br />
                {from === backTo
                  ? 'The campaign went back to before the battle'
                  : `The campaign went back from ${from} to ${backTo}`}
                {lost.battleIds.length > 0 &&
                  `; ${plural(lost.battleIds.length, 'later battle')} no longer ${lost.battleIds.length === 1 ? 'counts' : 'count'}`}
                .
              </span>
            }
            result={backTo}
            title={`${was.label}, corrected to ${is.label}`}
            data-testid="battle-correction-row"
          />
        );
      })}
    </Ledger>
  );
}
