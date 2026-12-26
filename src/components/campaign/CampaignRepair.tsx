import { useRouter } from 'next/router';
import React, { useCallback, useEffect, useState } from 'react';

import type { ICampaignRepairInfo } from '@/types/campaign/CampaignRepair';

import {
  Button,
  ConfirmDialog,
  LoadingCards,
  Notice,
  PageLayout,
} from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import {
  loadCampaignRepair,
  repairCampaign,
  useCampaignDamageStore,
} from '@/stores/campaign/campaignRepair';

import { CampaignFactList } from './CampaignFactList';
import { CampaignPanel } from './CampaignPanel';
import { LossList } from './gm/LossList';

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const pathOf = (campaignId: string): string =>
  `/gameplay/campaigns/${encodeURIComponent(campaignId)}`;

type Save = NonNullable<ICampaignRepairInfo['save']>;

/** What the last good save is, and what became of the time since. */
const SOURCES: Readonly<Record<Save['source'], string>> = {
  record: 'The repair keeps the saved campaign and starts a new shared log.',
  battle: 'The results saved with this campaign wait to be counted again.',
  backup: 'It is the backup made before the campaign got its shared log.',
};

/** What the repair goes back to and what it cannot bring back.
 * @spec docs/OWNER-DECISIONS.md#shared-history-and-repair
 */
function RepairFacts({ save }: { readonly save: Save }): React.ReactElement {
  const { source, date, lastBattle, savedAt, lost } = save;
  return (
    <div className="grid gap-4">
      <section>
        <h3 className="mb-1 text-sm font-semibold">Last Good Save</h3>
        <CampaignFactList
          data-testid="campaign-repair-save"
          facts={[
            {
              label: 'Campaign Day',
              icon: 'calendar',
              value: formatCampaignDate(date),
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
          Some shared history could not be recovered. The salvage pool will be{' '}
          {lost.salvagePool}. Changes to pilots and contracts after the last
          readable step may be lost.
        </Notice>
      )}
      {!!lost.designs?.length && (
        <Notice tone="warning">
          These units will have no saved design.
          <ul className="list-inside list-disc">
            {lost.designs.map((name, index) => (
              <li key={index}>{name}</li>
            ))}
          </ul>
        </Notice>
      )}
      {source !== 'record' && (
        <section>
          <h3 className="mb-1 text-sm font-semibold">What Is Lost</h3>
          <LossList
            lost={lost}
            recounted="Battles Counted Again"
            knowsJoined={false}
          />
          <p className="text-text-theme-secondary mt-2 text-sm">
            Pilots, units and missions that joined after that save are lost too.
            The damaged campaign can no longer name them.
          </p>
        </section>
      )}
    </div>
  );
}

/** Says that the damaged campaign stays, and what friends have to do. */
function WhatHappens({ name }: { readonly name: string }): React.ReactElement {
  return (
    <p className="text-text-theme-secondary text-sm">
      The repair makes a new campaign and opens it. {name} stays as it is until
      you delete it. If friends are playing, end the co-op session first. They
      need a new invitation to the repaired campaign.
    </p>
  );
}

/** Loads what is wrong; `run` does one thing at a time and keeps its error. */
function useCampaignRepair(campaignId: string, asked = true) {
  const [info, setInfo] = useState<ICampaignRepairInfo | null | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (isCurrent: () => boolean = () => true) => {
      try {
        const found = await loadCampaignRepair(campaignId);
        if (isCurrent()) setInfo(found);
      } catch (failure) {
        if (isCurrent()) setError(messageOf(failure));
      }
    },
    [campaignId],
  );
  useEffect(() => {
    if (!asked) return;
    let current = true;
    void load(() => current);
    return () => {
      current = false;
    };
  }, [asked, load]);

  const run = async (work: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(messageOf(failure));
      // The good save can be another one by now.
      await load();
    } finally {
      setBusy(false);
    }
  };
  return { info, busy, error, setError, run };
}

/** Over the pages of a campaign that opens but takes no more changes. */
export function CampaignRepairNotice({
  campaignId,
}: {
  readonly campaignId: string;
}): React.ReactElement | null {
  const isDamaged = useCampaignDamageStore(
    ({ damaged }) => damaged[campaignId] ?? false,
  );
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const repair = useCampaignRepair(campaignId, isDamaged);
  const { info, busy, error, run } = repair;
  if (!isDamaged || !info) return null;
  const { save, repaired, name, damage, detail } = info;
  const open = (id: string) => router.push(pathOf(id));
  return (
    <>
      <Notice
        className="mt-2 mb-4"
        tone={damage === 'newer' ? 'warning' : 'error'}
        title={
          damage === 'newer'
            ? 'Saved by a Newer MekStation'
            : 'Damaged Campaign, Read Only'
        }
        data-testid="campaign-repair-notice"
        action={
          repaired ? (
            <Button onClick={() => void open(repaired.campaignId)}>
              Open Repaired Campaign
            </Button>
          ) : (
            save && (
              <Button onClick={() => setAsking(true)}>Repair Campaign</Button>
            )
          )
        }
      >
        {detail} New changes are not saved.
      </Notice>
      {save && (
        <ConfirmDialog
          isOpen={asking}
          tone="primary"
          title="Repair Campaign?"
          confirmLabel="Repair Campaign"
          confirmTestId="campaign-repair-confirm"
          onConfirm={() =>
            void run(async () => {
              const id = await repairCampaign(campaignId, save);
              setAsking(false);
              await open(id);
            })
          }
          onCancel={() => {
            setAsking(false);
            repair.setError(null);
          }}
          busy={busy}
          error={error}
        >
          <div className="grid gap-4">
            <RepairFacts save={save} />
            <WhatHappens name={name} />
          </div>
        </ConfirmDialog>
      )}
    </>
  );
}

/** In place of a campaign whose stored record cannot be read. */
export function DamagedCampaignPage({
  campaignId,
}: {
  readonly campaignId: string;
}): React.ReactElement {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const { info, busy, error, setError, run } = useCampaignRepair(campaignId);
  const name = info?.name ?? 'Damaged Campaign';
  const save = info?.save;
  const repaired = info?.repaired;

  const remove = () =>
    run(async () => {
      const response = await fetch(
        `/api/campaigns/${encodeURIComponent(campaignId)}`,
        { method: 'DELETE' },
      );
      if (!response.ok) {
        const answer = (await response.json().catch(() => null)) as {
          readonly error?: string;
        } | null;
        throw new Error(answer?.error ?? 'The campaign could not be deleted.');
      }
      setDeleting(false);
      await router.push('/gameplay/campaigns');
    });

  return (
    <PageLayout
      title={name}
      subtitle="This campaign is damaged"
      backLink="/gameplay/campaigns"
      backLabel="Back to Campaigns"
      maxWidth="narrow"
      data-testid="damaged-campaign"
    >
      {error && !deleting && <Notice className="mb-4">{error}</Notice>}
      {info === undefined && !error && <LoadingCards />}
      {info && (
        <CampaignPanel
          className="max-w-xl"
          title={repaired ? 'Already Repaired' : 'Repair This Campaign'}
          note={`${info.detail} It is kept as it is and takes no changes.`}
          footer={
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => setDeleting(true)}
              >
                Delete Damaged Campaign
              </Button>
              {repaired ? (
                <Button
                  variant="primary"
                  onClick={() => void router.push(pathOf(repaired.campaignId))}
                >
                  Open Repaired Campaign
                </Button>
              ) : (
                save && (
                  <Button
                    variant="primary"
                    isLoading={busy && !deleting}
                    onClick={() =>
                      void run(async () => {
                        const id = await repairCampaign(campaignId, save);
                        await router.push(pathOf(id));
                      })
                    }
                  >
                    Repair Campaign
                  </Button>
                )
              )}
            </div>
          }
        >
          {repaired ? (
            <p className="text-sm">
              {repaired.name} goes on from the last good save.
            </p>
          ) : save ? (
            <div className="grid gap-4">
              <RepairFacts save={save} />
              <WhatHappens name={name} />
            </div>
          ) : (
            <p className="text-sm">
              {info.damage === 'newer'
                ? 'Nothing needs repair.'
                : 'No good save of it is left on this computer, so it cannot be repaired. Export Data in the settings keeps it with everything else.'}
            </p>
          )}
        </CampaignPanel>
      )}
      <ConfirmDialog
        isOpen={deleting}
        title="Delete Damaged Campaign?"
        confirmLabel="Delete Campaign"
        onConfirm={() => void remove()}
        onCancel={() => {
          setDeleting(false);
          setError(null);
        }}
        busy={busy}
        error={error}
      >
        <p>
          {name} and its saves will be gone for good.{' '}
          {repaired
            ? 'The repaired campaign stays.'
            : 'It cannot be repaired after that.'}
        </p>
      </ConfirmDialog>
    </PageLayout>
  );
}
