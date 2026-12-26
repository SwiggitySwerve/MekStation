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

export const daysBack = (lost: IBattleCorrectionLoss): number =>
  campaignDaysBetween(new Date(lost.backTo), new Date(lost.from));

/** The last counted battle in a save is separate from these two disjoint sets.
 * @spec docs/OWNER-DECISIONS.md#shared-history-and-repair
 */
function RepairBattles({ lost }: { readonly lost: IBattleCorrectionLoss }) {
  const excluded = lost.battleIds.length;
  const pending = lost.recountedBattleIds.length;
  return (
    <div className="mt-2">
      <p>
        {excluded ? (
          <strong className="text-amber-300">
            {plural(excluded, 'later battle')} excluded.
          </strong>
        ) : (
          'No later battles excluded.'
        )}
        {pending > 0 && (
          <strong className="text-text-theme-primary">
            {' '}
            {plural(pending, excluded ? 'other result' : 'result')} pending.
          </strong>
        )}
      </p>
      {pending > 0 && (
        <p>Advance a day in the copy to apply damage, salvage and pay.</p>
      )}
    </div>
  );
}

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
  const days = repair && daysBack(lost);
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
    <div data-testid="battle-correction-loss">
      <CampaignFactList
        className={repair ? '[&>div]:text-sm' : undefined}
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
            ? [
                { label: 'Transactions Lost', value: lost.transactions },
                {
                  label: 'Later Battles That No Longer Count',
                  value: lost.battleIds.length,
                },
                ...(lost.recountedBattleIds.length > 0
                  ? [
                      {
                        label: 'Battles Of The Same Day, Counted Again',
                        value: lost.recountedBattleIds.length,
                      },
                    ]
                  : []),
              ]
            : []),
          ...names('Pilots Gone Again', lost.pilots),
          ...names('Units Gone Again', lost.units),
          ...names('Missions Gone Again', lost.missions),
        ]}
      />
      {repair && <RepairBattles lost={lost} />}
    </div>
  );
}
