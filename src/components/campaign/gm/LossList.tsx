import React from 'react';

import type { IBattleCorrectionLoss } from '@/types/campaign/BattleCorrection';

import { LogMoney } from '@/components/ui/LogKind';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { Money } from '@/types/campaign/Money';

import { CampaignFactList } from '../CampaignFactList';

/** What going back takes away: the first thing the question says. */
export function LossList({
  lost,
  recounted = 'Battles Of The Same Day, Counted Again',
  knowsJoined = true,
}: {
  readonly lost: IBattleCorrectionLoss;
  /** The label of the battles that count again. */
  readonly recounted?: string;
  /** False when nobody can say what was bought or joined since. */
  readonly knowsJoined?: boolean;
}): React.ReactElement {
  const change = new Money(lost.balanceChange);
  const names = (label: string, list: readonly string[]) =>
    list.length > 0 ? [{ label, value: list.join(', ') }] : [];
  return (
    <CampaignFactList
      data-testid="battle-correction-loss"
      facts={[
        {
          label: 'Campaign Day',
          value: `${formatCampaignDate(lost.from)} → ${formatCampaignDate(lost.backTo)}`,
        },
        {
          label: 'Balance',
          value: (
            <LogMoney
              text={`${lost.balanceChange > 0 ? '+' : ''}${change.format()}`}
            />
          ),
        },
        ...(knowsJoined
          ? [{ label: 'Transactions Lost', value: lost.transactions }]
          : []),
        {
          label: 'Later Battles That No Longer Count',
          value: lost.battleIds.length,
        },
        ...(lost.recountedBattleIds.length > 0
          ? [
              {
                label: recounted,
                value: lost.recountedBattleIds.length,
              },
            ]
          : []),
        ...names('Pilots Gone Again', lost.pilots),
        ...names('Units Gone Again', lost.units),
        ...names('Missions Gone Again', lost.missions),
      ]}
    />
  );
}
