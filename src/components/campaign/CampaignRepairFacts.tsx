import type { ICampaignRepairInfo } from '@/types/campaign/CampaignRepair';

import { Notice } from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';

import { CampaignFactList } from './CampaignFactList';
import { LossList } from './gm/LossList';

type Save = NonNullable<ICampaignRepairInfo['save']>;

/** What the last good save is, and what became of the time since. */
const SOURCES: Readonly<Record<Save['source'], string>> = {
  record: 'The repair keeps the saved campaign and starts a new shared log.',
  battle: 'The copy starts from a save made before battle.',
  backup: 'This backup predates the shared log.',
};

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
          Last Good Save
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
              label: 'Last Battle',
              icon: 'encounter',
              value: lastBattle
                ? [
                    lastBattle.missionName,
                    formatCampaignDate(lastBattle.countedOn),
                  ]
                    .filter(Boolean)
                    .join(', ')
                : 'None Yet',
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
        <p className="text-text-theme-secondary mt-2 text-sm">
          {SOURCES[source]}
        </p>
      </section>
      {lost.journalIncomplete && (
        <Notice tone="warning">
          Some shared history is missing.{' '}
          {lost.salvagePool !== undefined && (
            <>The salvage pool will be {lost.salvagePool}. </>
          )}
          Changes to pilots and contracts after the last readable entry may be
          lost.
        </Notice>
      )}
      {!!lost.designs?.length && (
        <Notice tone="warning">
          Units without a saved design
          <ul className="list-inside list-disc">
            {lost.designs.map((name, index) => (
              <li key={index}>{name}</li>
            ))}
          </ul>
        </Notice>
      )}
      {source !== 'record' && (
        <section>
          <h3 className="text-text-theme-primary mb-1 text-base font-semibold">
            Changes in the Copy
          </h3>
          <LossList lost={lost} repair />
          {lost.recountedBattleIds.length > 0 && (
            <p className="mt-2">
              Advance a day to apply pending results again.
            </p>
          )}
          <Notice tone="warning" className="mt-2">
            Pilots, units and missions added since this save are lost. The
            original can no longer identify them.
          </Notice>
        </section>
      )}
      <p>
        <strong className="text-text-theme-primary">Playing Co-op?</strong> End
        the co-op session first. Send friends a new invitation to the copy.
      </p>
    </div>
  );
}
