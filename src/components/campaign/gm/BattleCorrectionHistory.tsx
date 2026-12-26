import React from 'react';

import type {
  BattleWinner,
  CampaignGoneBack,
  IBattleCorrectionLoss,
  IBattleCorrectionRecord,
  IBattleResultSummary,
} from '@/types/campaign/BattleCorrection';

import { LogSign } from '@/components/ui/Log';
import { KindLogRow, KindSign, type LogKind } from '@/components/ui/LogKind';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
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
  /** Whose units; left out for the pilots. */
  readonly side?: GameSide;
  readonly who: string;
  readonly fate: 'destroyed' | 'killed';
}[] = [
  {
    key: 'companyUnitsDestroyed',
    side: GameSide.Player,
    who: 'company units',
    fate: 'destroyed',
  },
  {
    key: 'enemyUnitsDestroyed',
    side: GameSide.Opponent,
    who: 'enemy units',
    fate: 'destroyed',
  },
  { key: 'pilotsKilled', who: 'pilots', fate: 'killed' },
];

/** The company's own force or the enemy's, as its icon in the side's colour. */
export function ForceSign({
  side,
  word,
}: {
  readonly side: GameSide;
  readonly word: string;
}): React.ReactElement {
  return (
    <LogSign
      icon="force"
      word={word}
      title={word}
      className={
        side === GameSide.Player
          ? 'text-tactical-allied'
          : 'text-tactical-opposing'
      }
    />
  );
}

/** The numbers a correction changed, such as "pilots killed 1 → 0". */
function ChangedCounts({
  before,
  after,
}: IBattleCorrectionRecord): React.ReactElement {
  return (
    <>
      {COUNTS.filter(({ key }) => before[key] !== after[key]).map(
        ({ key, side, who, fate }, index) => (
          <React.Fragment key={key}>
            {index > 0 && ', '}
            {side ? (
              <ForceSign side={side} word={who} />
            ) : (
              <KindSign kind="person" word={who} />
            )}{' '}
            <KindSign kind={fate} word={fate} /> {before[key]} → {after[key]}
          </React.Fragment>
        ),
      )}
    </>
  );
}

/** From which day to which, and the battles that went with it. */
function wentBack(
  { from, backTo, battleIds }: IBattleCorrectionLoss,
  sameDay: string,
): string {
  const [then, now] = [backTo, from].map(formatCampaignDate);
  const back =
    now === then ? sameDay : `The campaign went back from ${now} to ${then}`;
  if (battleIds.length === 0) return `${back}.`;
  const counts = battleIds.length === 1 ? 'counts' : 'count';
  return `${back}; ${plural(battleIds.length, 'later battle')} no longer ${counts}.`;
}

/** What replaced what, for every player of the campaign, the newest first. */
export function BattleCorrectionHistory({
  corrections,
}: {
  readonly corrections: readonly CampaignGoneBack[];
}): React.ReactElement {
  return (
    <Ledger
      title="Corrected Battles"
      testId="battle-correction-history"
      empty="No battle has been corrected."
    >
      {corrections.toReversed().map((correction) => {
        if (!('matchId' in correction))
          return (
            <KindLogRow
              key={correction.correctedAt}
              kind="byHand"
              word={correction.repairOf ? 'Repaired' : 'Restored'}
              text={
                correction.repairOf
                  ? `This campaign was made from the last good save of the damaged ${correction.repairOf.name}`
                  : 'The campaign went back to its backup'
              }
              detail={
                <span className="text-text-theme-secondary block text-xs">
                  {wentBack(
                    correction.lost,
                    'The campaign went back on the same day',
                  )}
                </span>
              }
              result={formatCampaignDate(correction.lost.backTo)}
              data-testid="battle-correction-row"
            />
          );
        const { correctedAt, before, after, lost, reason } = correction;
        const [was, is] = [winnerOf(before.winner), winnerOf(after.winner)];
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
                <ChangedCounts {...correction} />
              </>
            }
            detail={
              <span className="text-text-theme-secondary block text-xs">
                {reason}
                <br />
                {wentBack(lost, 'The campaign went back to before the battle')}
              </span>
            }
            result={formatCampaignDate(lost.backTo)}
            title={`${was.label}, corrected to ${is.label}`}
            data-testid="battle-correction-row"
          />
        );
      })}
    </Ledger>
  );
}
