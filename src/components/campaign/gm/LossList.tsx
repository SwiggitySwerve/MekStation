import React from 'react';

import type { IBattleCorrectionLoss } from '@/types/campaign/BattleCorrection';

import { LogMoney } from '@/components/ui/LogKind';
import {
  campaignDaysBetween,
  formatCampaignDate,
} from '@/lib/campaign/campaignCalendar';
import { Money } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';

import { CampaignFactList } from '../CampaignFactList';

/** What going back takes away: the first thing the question says. */
export function LossList({
  lost,
  repair = false,
}: {
  readonly lost: IBattleCorrectionLoss;
  /** A repair cannot identify later purchases or additions to the roster. */
  readonly repair?: boolean;
}): React.ReactElement {
  const change = new Money(lost.balanceChange);
  const from = formatCampaignDate(lost.from);
  const to = formatCampaignDate(lost.backTo);
  const days =
    repair && campaignDaysBetween(new Date(lost.backTo), new Date(lost.from));
  const dates = `${from} → ${to}`;
  if (
    repair &&
    from === to &&
    !lost.balanceChange &&
    !lost.battleIds.length &&
    !lost.recountedBattleIds.length
  )
    return (
      <p data-testid="battle-correction-loss">
        Same campaign day and balance. No later battles excluded.
      </p>
    );
  const names = (label: string, list: readonly string[]) =>
    list.length > 0 ? [{ label, value: list.join(', ') }] : [];
  return (
    <CampaignFactList
      className={repair ? '[&>div]:text-sm' : undefined}
      data-testid="battle-correction-loss"
      facts={[
        {
          label: days ? `Back ${plural(days, 'day')}` : 'Campaign Day',
          value: !repair ? (
            dates
          ) : from === to ? (
            'Unchanged'
          ) : (
            <strong className="text-amber-300">{dates}</strong>
          ),
        },
        {
          label: repair ? 'Balance Change' : 'Balance',
          value:
            repair && !lost.balanceChange ? (
              'Unchanged'
            ) : (
              <LogMoney
                text={`${lost.balanceChange > 0 ? '+' : ''}${change.format()}`}
              />
            ),
        },
        ...(!repair
          ? [{ label: 'Transactions Lost', value: lost.transactions }]
          : []),
        {
          label: repair
            ? 'Battles Excluded'
            : 'Later Battles That No Longer Count',
          value: lost.battleIds.length,
        },
        ...(lost.recountedBattleIds.length > 0
          ? [
              {
                label: repair
                  ? 'Pending Battles'
                  : 'Battles Of The Same Day, Counted Again',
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
