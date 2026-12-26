import type { ICampaignRepairInfo } from '@/types/campaign/CampaignRepair';

import { Notice } from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { plural } from '@/utils/formatting/plural';

import { CampaignFactList } from './CampaignFactList';
import { LossList, daysBack } from './gm/LossList';

type Save = NonNullable<ICampaignRepairInfo['save']>;

const SOURCES: Readonly<Record<Save['source'], string>> = {
  record: 'Saved Campaign',
  battle: 'Pre-Battle Save',
  backup: 'Backup',
};

/** Keep unfamiliar server explanations intact, including the step numbers. */
export function recoveryReason(
  info: ICampaignRepairInfo,
  page: boolean | undefined,
): string {
  if (info.damage === 'newer')
    return page
      ? 'A newer version of MekStation saved this campaign. Reopen it after updating.'
      : 'A newer version of MekStation saved this campaign. Changes won’t be saved here until you update.';
  if (info.damage !== 'history') return info.detail;
  return info.detail.replace(
    /^Step (\d+) of the (\d+) in this campaign's history was changed after it was saved\.$/,
    'History step $1 of $2 changed after saving.',
  );
}

export function RepairSummary({
  save,
}: {
  readonly save: Save;
}): React.ReactElement {
  const days = daysBack(save.lost);
  const pending = save.lost.recountedBattleIds.length;
  return (
    <p className="mt-2">
      Start a playable copy from the{' '}
      {save.source === 'record'
        ? 'last good save'
        : SOURCES[save.source].toLowerCase()}{' '}
      on{' '}
      <strong>
        {formatCampaignDate(save.date)}
        {days > 0 && `, ${plural(days, 'campaign day')} earlier`}
      </strong>
      {pending > 0 && `, with ${plural(pending, 'result')} pending`}. The
      original stays unchanged.
    </p>
  );
}

/** What the repair goes back to and what it cannot bring back.
 * @spec docs/OWNER-DECISIONS.md#shared-history-and-repair
 */
export function RepairFacts({
  save,
}: {
  readonly save: Save;
}): React.ReactElement {
  const { source, date, lastBattle, savedAt, lost } = save;
  return (
    <div className="grid gap-3">
      <section>
        <h3 className="text-text-theme-primary mb-1 text-base font-semibold">
          Last Good Save · {SOURCES[source]}
        </h3>
        <CampaignFactList
          className="[&>div]:text-sm"
          data-testid="campaign-repair-save"
          facts={[
            {
              label: 'Campaign Day',
              icon: 'calendar',
              value: <strong>{formatCampaignDate(date)}</strong>,
            },
            {
              label: 'Last Battle Counted',
              icon: 'encounter',
              value: lastBattle
                ? [
                    lastBattle.missionName,
                    formatCampaignDate(lastBattle.countedOn),
                  ]
                    .filter(Boolean)
                    .join(', ')
                : 'None Recorded',
            },
            ...(lost.salvagePool !== undefined && !lost.journalIncomplete
              ? [
                  {
                    label: 'Salvage Pool',
                    icon: 'salvage' as const,
                    value: lost.salvagePool,
                  },
                ]
              : []),
            {
              label: 'Saved On',
              icon: 'clock',
              value: new Date(savedAt).toLocaleString(undefined, {
                dateStyle: 'medium',
                timeStyle: 'short',
              }),
            },
          ]}
        />
      </section>
      <section>
        <h3 className="text-text-theme-primary mb-1 text-base font-semibold">
          Changes in the Copy
        </h3>
        {source === 'record' && <p>The copy starts a new shared log.</p>}
        {source === 'backup' && (
          <p>
            This backup was made before the shared log. The copy starts a new
            log.
          </p>
        )}
        {source !== 'record' && <LossList lost={lost} repair />}
        {(lost.journalIncomplete ||
          !!lost.designs?.length ||
          source !== 'record') && (
          <Notice
            tone="warning"
            className="mt-2 [&>svg]:mt-0.5 [&>svg]:self-start"
          >
            <ul className="grid gap-2">
              {lost.journalIncomplete && (
                <li>
                  Some shared history is missing.{' '}
                  {lost.salvagePool !== undefined && (
                    <>The salvage pool will be {lost.salvagePool}. </>
                  )}
                  Changes to pilots and contracts after the last readable entry
                  may be lost.
                </li>
              )}
              {!!lost.designs?.length && (
                <li>
                  <strong>{lost.designs.join(', ')}</strong>{' '}
                  {lost.designs.length === 1
                    ? 'has no saved design.'
                    : 'have no saved designs.'}{' '}
                  Check equipment before play.
                </li>
              )}
              {source !== 'record' && (
                <li>
                  The copy excludes any pilots, units and missions added later.
                  The damaged save can’t list them.
                </li>
              )}
            </ul>
          </Notice>
        )}
      </section>
      <p>
        <strong className="text-text-theme-primary">Playing Co-op?</strong> End
        the co-op session first. Send friends a new invitation to the copy.
      </p>
    </div>
  );
}
