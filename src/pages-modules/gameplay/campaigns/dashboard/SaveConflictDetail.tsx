/**
 * What the save card says about the two copies of a campaign after a save
 * conflict: what each holds, which one changed last, and which one has the
 * results of battles the other lacks.
 */
import React, { useMemo } from 'react';
import { useStore } from 'zustand';

import type { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';

import { Notice, StatList, StatRow } from '@/components/ui';
import { battlesOnlyHere } from '@/lib/campaign/battle/battlesOnlyHere';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { mergeBattleOutcomeState } from '@/stores/campaign/campaignBattleOutcomeState';
import { deserializeCampaignRecord } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

type PersistenceState = ReturnType<typeof useCampaignPersistenceStore.getState>;
type ServerRecord = PersistenceState['conflictServerRecord'];

/** The date the dashboard header shows, for the same instant. */
function campaignDateText(value: Date | string | null | undefined): string {
  if (!value) return 'unknown';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? 'unknown' : formatCampaignDate(date);
}

/** ", last changed <time>", and whether that is after the other copy's time. */
function lastChangedText(own?: string, other?: string): string {
  const time = Date.parse(own ?? '');
  if (Number.isNaN(time)) return '';
  const newer = time > Date.parse(other ?? '') ? ' (the newer one)' : '';
  return `, last changed ${new Date(time).toLocaleString()}${newer}`;
}

/**
 * What the browser holds against what the server holds, for a reload that
 * found unsaved edits it must not push and must not throw away. The local copy
 * is read live, so it stays true if the player keeps playing before choosing.
 */
export function PendingWriteConflictDetail({
  conflict,
  serverRecord,
  readOnly,
}: {
  readOnly: boolean;
  conflict: NonNullable<PersistenceState['saveConflict']>;
  serverRecord: ServerRecord;
}): React.ReactElement {
  const local = useStore(useCampaignStore(), (s) => s.campaign);
  const server = serverRecord?.body;
  if (readOnly) {
    const here = campaignDateText(local?.currentDate);
    const there = campaignDateText(server?.currentDate);
    const localTime = lastChangedText(local?.updatedAt);
    const serverTime = lastChangedText(server?.updatedAt);
    const sameDates = here === there && localTime === serverTime;
    const base = conflict.localBaseVersion;
    const higher = base !== undefined && conflict.currentVersion > base;
    return (
      <div
        data-testid="campaign-pending-write-conflict"
        className="border-border-theme-subtle max-w-md border-y py-3"
      >
        <StatList className="text-base tabular-nums">
          <div data-testid="campaign-pending-write-local">
            <StatRow
              label="This Browser"
              mono={false}
              value={
                <>
                  Based on{' '}
                  <strong className="whitespace-nowrap">
                    version {base ?? 'unknown'}
                  </strong>
                </>
              }
            />
            {!sameDates && (
              <p className="text-text-theme-secondary text-sm">
                Campaign date {here}
                {localTime}
              </p>
            )}
          </div>
          <div data-testid="campaign-pending-write-server">
            <StatRow
              label="Server Save"
              mono={false}
              value={
                <>
                  <strong className="whitespace-nowrap">
                    version {conflict.currentVersion}
                  </strong>
                  {higher && ' · newer'}
                </>
              }
            />
            {server?.name &&
              local &&
              server.id === local.id &&
              server.name !== local.name && (
                <p className="mt-1 text-sm [overflow-wrap:anywhere]">
                  Name on server · <strong>{server.name}</strong>
                </p>
              )}
            {!sameDates && (
              <p className="text-text-theme-secondary text-sm">
                Campaign date {there}
                {serverTime}
              </p>
            )}
          </div>
        </StatList>
        {sameDates && (
          <p className="text-text-theme-secondary mt-2 text-sm">
            Both show campaign date {here}
            {localTime}.
          </p>
        )}
      </div>
    );
  }
  return (
    <Notice data-testid="campaign-pending-write-conflict">
      <p>
        Unsaved changes from your last session were not saved, and the server
        has moved on since. Nothing was sent and nothing was replaced.
      </p>
      <p data-testid="campaign-pending-write-local">
        This browser: campaign date {campaignDateText(local?.currentDate)},
        built on version {conflict.localBaseVersion ?? 'unknown'}
        {lastChangedText(local?.updatedAt, server?.updatedAt)}.
      </p>
      <p data-testid="campaign-pending-write-server">
        The server: campaign date {campaignDateText(server?.currentDate)}, at
        version {conflict.currentVersion}
        {lastChangedText(server?.updatedAt, local?.updatedAt)}.
      </p>
      <p>
        Your changes stay in this window until you choose. Using the
        server&apos;s version discards them for good, except battle results it
        can still take.
      </p>
    </Notice>
  );
}

const resultsOf = (count: number): string =>
  count === 1 ? 'the result of 1 battle' : `the results of ${count} battles`;

/**
 * Which copy has battle results the other lacks, and what Use Server Version
 * does with the ones only this browser has.
 */
export function ConflictBattles({
  serverRecord,
  readOnly,
}: {
  readOnly: boolean;
  serverRecord: NonNullable<ServerRecord>;
}): React.ReactElement | null {
  const store = useCampaignStore();
  const campaign = useStore(store, (s) => s.campaign);
  const pendingBattleOutcomes = useStore(store, (s) => s.pendingBattleOutcomes);
  const processedBattleIds = useStore(store, (s) => s.processedBattleIds);
  const server = useMemo(
    () => deserializeCampaignRecord(serverRecord),
    [serverRecord],
  );
  if (!campaign) return null;
  const here = {
    ...campaign,
    ...mergeBattleOutcomeState(campaign, {
      pendingBattleOutcomes,
      processedBattleIds,
    }),
  };
  const { kept, lost } = battlesOnlyHere(here, server);
  const there = battlesOnlyHere(server, here);
  const onlyThere = there.kept.length + there.lost.length;
  return (
    <>
      {kept.length > 0 && (
        <Notice tone="info" data-testid="campaign-conflict-kept-battles">
          Only this browser has {resultsOf(kept.length)}.
          {!readOnly &&
            ` Use Server Version keeps ${kept.length === 1 ? 'it' : 'them'}, to be reviewed and applied again on that version. It discards your other local changes.`}
        </Notice>
      )}
      {lost.length > 0 && (
        <Notice data-testid="campaign-conflict-battle-warning">
          {readOnly
            ? `Only this browser counts ${resultsOf(lost.length)}`
            : `Use Server Version discards ${resultsOf(lost.length)} that only this browser counts`}
          . The server&apos;s version has another result for the same battle, or
          this browser no longer keeps the full result.
        </Notice>
      )}
      {onlyThere > 0 && (
        <Notice tone="info" data-testid="campaign-conflict-server-battles">
          Only the server&apos;s version has {resultsOf(onlyThere)}.
          {!readOnly && ' Use Server Version brings them here.'}
        </Notice>
      )}
    </>
  );
}
