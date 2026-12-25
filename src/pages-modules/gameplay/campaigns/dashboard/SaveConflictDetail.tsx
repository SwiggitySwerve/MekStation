/**
 * What the save card says about the two copies of a campaign after a save
 * conflict: what each holds, which one changed last, and which one has the
 * results of battles the other lacks.
 */
import React from 'react';
import { useStore } from 'zustand';

import type { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';

import { Notice } from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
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
}: {
  conflict: NonNullable<PersistenceState['saveConflict']>;
  serverRecord: ServerRecord;
}): React.ReactElement {
  const local = useStore(useCampaignStore(), (s) => s.campaign);
  const server = serverRecord?.body;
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
        server&apos;s version discards them for good.
      </p>
    </Notice>
  );
}

/** The battles a copy has, waiting for review or applied. */
const battlesOf = (
  waiting: readonly { readonly matchId: string }[] = [],
  applied: readonly string[] = [],
): Set<string> => new Set([...waiting.map((one) => one.matchId), ...applied]);

const resultsOf = (count: number): string =>
  count === 1 ? 'the result of 1 battle' : `the results of ${count} battles`;

/**
 * Which copy has battle results the other lacks. Taking the server's version
 * discards the ones only this browser has, so that is a warning.
 */
export function ConflictBattles({
  serverRecord,
}: {
  serverRecord: ServerRecord;
}): React.ReactElement | null {
  const store = useCampaignStore();
  const waiting = useStore(store, (s) => s.pendingBattleOutcomes);
  const applied = useStore(store, (s) => s.processedBattleIds);
  const here = battlesOf(waiting, applied);
  const body = serverRecord?.body;
  const there = battlesOf(
    body?.pendingBattleOutcomes,
    body?.processedBattleIds,
  );
  const onlyHere = Array.from(here).filter((id) => !there.has(id)).length;
  const onlyThere = Array.from(there).filter((id) => !here.has(id)).length;
  return (
    <>
      {onlyHere > 0 && (
        <Notice data-testid="campaign-conflict-battle-warning">
          Only this browser has {resultsOf(onlyHere)}. Nothing is changed until
          you choose. Use Server Version discards these battle results along
          with your other local changes.
        </Notice>
      )}
      {onlyThere > 0 && (
        <Notice tone="info" data-testid="campaign-conflict-server-battles">
          Only the server&apos;s version has {resultsOf(onlyThere)}. Use Server
          Version brings them here.
        </Notice>
      )}
    </>
  );
}
