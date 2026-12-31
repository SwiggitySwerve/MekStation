/**
 * What the save card says about the two copies of a campaign after a save
 * conflict: what each holds, which one changed last, and which one has the
 * results of battles the other lacks.
 */
import React, { useMemo } from 'react';
import { useStore } from 'zustand';

import type { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';

import { Disclosure, Notice, StatList, StatRow } from '@/components/ui';
import { battlesOnlyHere } from '@/lib/campaign/battle/battlesOnlyHere';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { mergeBattleOutcomeState } from '@/stores/campaign/campaignBattleOutcomeState';
import { deserializeCampaignRecord } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { formatCBills } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';

import { PendingConflictActions } from './PendingConflictActions';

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

function paymentTotals(balance: number, entries: number): React.ReactElement {
  return (
    <>
      <strong>{formatCBills(balance)}</strong>
      <span className="text-text-theme-secondary">
        {' '}
        · {plural(entries, 'entry', 'entries')}
      </span>
    </>
  );
}

/**
 * Only the save decision knows whether payments conflict. Display each copy’s
 * stored balance and entry count, even when the two histories total the same.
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
  const paymentConflict = conflict.conflictingFields.includes(
    'finances.transactions',
  );
  const paymentWarning = 'Your payment history differs from the server save.';
  const here = campaignDateText(local?.currentDate);
  const there = campaignDateText(server?.currentDate);
  const localTime = lastChangedText(
    local?.updatedAt,
    readOnly ? undefined : server?.updatedAt,
  );
  const serverTime = lastChangedText(
    server?.updatedAt,
    readOnly ? undefined : local?.updatedAt,
  );
  const sameDates = here === there && localTime === serverTime;
  const base = conflict.localBaseVersion;
  const higher = base !== undefined && conflict.currentVersion > base;
  const differentNames =
    !!server && !!local && server.id === local.id && server.name !== local.name;
  const sameMetadata =
    !readOnly &&
    sameDates &&
    base === conflict.currentVersion &&
    !differentNames;
  const details = (
    <div className="space-y-2 text-sm [overflow-wrap:anywhere] tabular-nums">
      {!sameMetadata && (
        <StatList>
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
            {!readOnly && differentNames && (
              <p>
                Name in this browser · <strong>{local.name}</strong>
              </p>
            )}
            {!sameDates && (
              <p className="text-text-theme-secondary">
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
            {differentNames && (
              <p>
                Name on server · <strong>{server.name}</strong>
              </p>
            )}
            {!sameDates && (
              <p className="text-text-theme-secondary">
                Campaign date {there}
                {serverTime}
              </p>
            )}
          </div>
        </StatList>
      )}
      {sameDates && (
        <p className="text-text-theme-secondary">
          Both {sameMetadata && `use version ${base} and `}show campaign date{' '}
          {here}
          {localTime}.
        </p>
      )}
      {!readOnly &&
        local &&
        server &&
        local.description !== server.description && (
          <>
            <p>
              <strong>Browser notes</strong> · {local.description || 'None'}
            </p>
            <p>
              <strong>Server notes</strong> · {server.description || 'None'}
            </p>
          </>
        )}
    </div>
  );
  if (readOnly) {
    return (
      <div
        data-testid="campaign-pending-write-conflict"
        className="border-edge-box max-w-md border-y py-3"
      >
        {paymentConflict && <p className="mb-2 text-sm">{paymentWarning}</p>}
        {details}
      </div>
    );
  }

  const browserFunds = local?.finances;
  const serverFunds = server?.finances;
  return (
    <div
      data-testid="campaign-pending-write-conflict"
      className="space-y-2 text-sm"
    >
      <p role="status">
        <strong>Saving is paused.</strong>{' '}
        {paymentConflict
          ? paymentWarning
          : 'Your edits are only in this browser.'}
      </p>
      {paymentConflict && browserFunds && serverFunds && (
        <StatList className="tabular-nums">
          {browserFunds.balance.amount === serverFunds.balance &&
          browserFunds.transactions.length ===
            serverFunds.transactions.length ? (
            <StatRow
              label="Both Copies"
              mono={false}
              value={paymentTotals(
                serverFunds.balance,
                serverFunds.transactions.length,
              )}
            />
          ) : (
            <>
              <StatRow
                label="This Browser"
                mono={false}
                value={paymentTotals(
                  browserFunds.balance.amount,
                  browserFunds.transactions.length,
                )}
              />
              <StatRow
                label="Server Save"
                mono={false}
                value={paymentTotals(
                  serverFunds.balance,
                  serverFunds.transactions.length,
                )}
              />
            </>
          )}
        </StatList>
      )}
      <Disclosure title="Compare Save Details">{details}</Disclosure>
    </div>
  );
}

const resultsOf = (count: number): string =>
  count === 1 ? 'the result of 1 battle' : `the results of ${count} battles`;

/**
 * Which copy has battle results the other lacks, and what Use Server Version
 * does with the ones only this browser has.
 */
export function ConflictResolution({
  serverRecord,
  readOnly,
  onServerLoaded,
}: {
  readOnly: boolean;
  serverRecord: NonNullable<ServerRecord>;
  /** Only a writable held conflict offers a download and confirmation. */
  onServerLoaded?: () => void;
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
            ` Use Server Version keeps ${kept.length === 1 ? 'it' : 'them'} for review.`}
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
      {onServerLoaded && (
        <PendingConflictActions
          kept={kept.length}
          lost={lost.length}
          onServerLoaded={onServerLoaded}
        />
      )}
    </>
  );
}
