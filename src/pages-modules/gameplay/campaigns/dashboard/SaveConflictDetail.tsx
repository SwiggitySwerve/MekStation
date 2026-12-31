/**
 * What the save card says about the two copies of a campaign after a save
 * conflict: what each holds, which one changed last, and which one has the
 * results of battles the other lacks.
 */
import React, { useMemo } from 'react';
import { useStore } from 'zustand';

import type { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';

import { DataTable, Disclosure, Notice } from '@/components/ui';
import { battlesOnlyHere } from '@/lib/campaign/battle/battlesOnlyHere';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { mergeBattleOutcomeState } from '@/stores/campaign/campaignBattleOutcomeState';
import { deserializeCampaignRecord } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { wholeCBills } from '@/types/campaign/Money';

import { CampaignSaveBar, SaveFact } from './CampaignSaveBar';
import { PendingConflictActions } from './PendingConflictActions';

type PersistenceState = ReturnType<typeof useCampaignPersistenceStore.getState>;
type ServerRecord = PersistenceState['conflictServerRecord'];

/** The date the dashboard header shows, for the same instant. */
function campaignDateText(value: Date | string | null | undefined): string {
  if (!value) return 'unknown';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? 'unknown' : formatCampaignDate(date);
}

/** The time and, when the clocks differ, which copy changed last. */
function lastChangedText(own?: string, other?: string): string {
  const time = Date.parse(own ?? '');
  if (Number.isNaN(time)) return '';
  const newer = time > Date.parse(other ?? '') ? ' (the newer one)' : '';
  return `${new Date(time).toLocaleString()}${newer}`;
}

interface ISaveBalance {
  version: string;
  balance: number;
  entries: number;
}

/** A comparison of totals cannot prove that both transaction histories match. */
function BalanceComparison({
  browser,
  server,
  confirming = false,
}: {
  browser: ISaveBalance;
  server: ISaveBalance;
  confirming?: boolean;
}) {
  const sameTotals =
    browser.balance === server.balance && browser.entries === server.entries;
  const rows =
    sameTotals && !confirming
      ? [{ ...server, version: 'Both Copies' }]
      : [browser, server];
  return (
    <DataTable
      label="C-bill records by save"
      className="[&_td]:text-card table-fixed [overflow-wrap:anywhere] [&_tbody_th]:font-normal [&_td]:font-semibold [&_th]:text-sm [&_thead]:bg-transparent [&_tr_>:first-child]:pl-0 [&_tr_>:last-child]:pr-0"
      rows={rows}
      rowKey={(row) => row.version}
      columns={[
        {
          key: 'version',
          header: confirming ? 'Outcome' : 'Version',
          rowHeader: true,
          className: 'w-[40%]',
          cell: (row) => (
            <>
              {confirming &&
                (row === browser ? (
                  <strong className="text-danger">Discard </strong>
                ) : (
                  <strong className="text-emerald-400">Load </strong>
                ))}
              {row.version}
            </>
          ),
        },
        {
          key: 'balance',
          header: 'C-bills',
          numeric: true,
          className: 'w-[37%]',
          cell: (row) => wholeCBills(row.balance),
        },
        {
          key: 'entries',
          header: 'Entries',
          numeric: true,
          cell: (row) => row.entries,
        },
      ]}
    />
  );
}

/** One copy of the campaign: its label and version, then the facts passed in. */
function SaveCopy({
  testId,
  label,
  version,
  name,
  notes,
  date,
  changed,
}: {
  testId: string;
  label: string;
  version: React.ReactNode;
  name?: string;
  notes?: string;
  date?: string;
  changed?: string;
}) {
  return (
    <div data-testid={testId}>
      <div className="mb-0.5 flex items-baseline justify-between gap-4">
        <h3 className="font-semibold">{label}</h3>
        <span className="text-right">{version}</span>
      </div>
      <dl>
        {name !== undefined && <SaveFact label="Name">{name}</SaveFact>}
        {notes && <SaveFact label="Notes">{notes}</SaveFact>}
        {date && <SaveFact label="Campaign Date">{date}</SaveFact>}
        {changed && <SaveFact label="Last Changed">{changed}</SaveFact>}
      </dl>
    </div>
  );
}

export function PendingWriteConflictDetail({
  status,
  conflict,
  serverRecord,
  readOnly,
  onServerLoaded,
}: {
  status: React.ComponentProps<typeof CampaignSaveBar>['status'];
  readOnly: boolean;
  conflict: NonNullable<PersistenceState['saveConflict']>;
  serverRecord: ServerRecord;
  onServerLoaded: () => void;
}): React.ReactElement {
  const local = useStore(useCampaignStore(), (s) => s.campaign);
  const server = serverRecord?.body;
  const readOnlyNote = readOnly ? (
    <>
      {status.unsentDetail} Nothing was replaced. Autosave is off while this
      campaign is read only.
    </>
  ) : null;
  if (
    !local ||
    !serverRecord ||
    !server ||
    local.id !== serverRecord.campaignId ||
    local.id !== server.id
  ) {
    return (
      <CampaignSaveBar
        testId="campaign-pending-write-conflict"
        status={status}
        layout="plain"
        description={
          <>
            {readOnlyNote ?? 'Saving is paused.'} The server save is
            unavailable. Check which campaign is open.
          </>
        }
      />
    );
  }

  // Only the save decision knows whether the two histories disagree.
  const disputed = conflict.conflictingFields.includes('finances.transactions');
  const balances =
    disputed && local.finances && server.finances
      ? {
          browser: {
            version: 'This Browser',
            balance: local.finances.balance.amount,
            entries: local.finances.transactions.length,
          },
          server: {
            version: 'Server',
            balance: server.finances.balance,
            entries: server.finances.transactions.length,
          },
        }
      : null;
  const here = campaignDateText(local.currentDate);
  const there = campaignDateText(server.currentDate);
  const localTime = lastChangedText(
    local.updatedAt,
    readOnly ? undefined : server.updatedAt,
  );
  const serverTime = lastChangedText(
    server.updatedAt,
    readOnly ? undefined : local.updatedAt,
  );
  const sameDates = here === there && localTime === serverTime;
  const base = conflict.localBaseVersion;
  const higher = base !== undefined && conflict.currentVersion > base;
  const differentNames = server.name !== local.name;
  const notesDiffer =
    !readOnly && (local.description ?? '') !== (server.description ?? '');
  const sameMetadata =
    !readOnly &&
    sameDates &&
    base === conflict.currentVersion &&
    !differentNames;
  const details = (
    <div className="space-y-2 text-sm [overflow-wrap:anywhere] tabular-nums">
      {notesDiffer && sameMetadata && (
        <div className="border-edge-box border-b pb-2">
          <h3 className="mb-0.5 font-semibold">Notes</h3>
          <dl>
            <SaveFact label="This Browser">
              {local.description || 'None'}
            </SaveFact>
            <SaveFact label="Server">{server.description || 'None'}</SaveFact>
          </dl>
        </div>
      )}
      {!sameMetadata && (
        <>
          <SaveCopy
            testId="campaign-pending-write-local"
            label="This Browser"
            version={
              <>
                Based on{' '}
                <strong className="whitespace-nowrap">
                  version {base ?? 'unknown'}
                </strong>
              </>
            }
            name={!readOnly && differentNames ? local.name : undefined}
            notes={notesDiffer ? local.description || 'None' : undefined}
            date={sameDates ? undefined : here}
            changed={sameDates ? undefined : localTime}
          />
          <SaveCopy
            testId="campaign-pending-write-server"
            label="Server Save"
            version={
              <>
                <strong className="whitespace-nowrap">
                  version {conflict.currentVersion}
                </strong>
                {higher && ' · newer'}
              </>
            }
            name={differentNames ? server.name : undefined}
            notes={notesDiffer ? server.description || 'None' : undefined}
            date={sameDates ? undefined : there}
            changed={sameDates ? undefined : serverTime}
          />
        </>
      )}
      {sameDates && (
        <div>
          <h3 className="mb-0.5 font-semibold">Same in Both Saves</h3>
          <dl>
            {sameMetadata && <SaveFact label="Save Version">{base}</SaveFact>}
            <SaveFact label="Campaign Date">{here}</SaveFact>
            {localTime && <SaveFact label="Last Changed">{localTime}</SaveFact>}
          </dl>
        </div>
      )}
    </div>
  );
  return (
    <CampaignSaveBar
      status={status}
      testId="campaign-pending-write-conflict"
      layout={readOnly ? 'plain' : 'pair'}
      title={disputed ? 'Saving Paused' : undefined}
      description={
        readOnly ? (
          <>
            {disputed && 'C-bill records differ. '}
            {readOnlyNote}
          </>
        ) : disputed ? (
          'C-bill records differ. Edits stay in this browser.'
        ) : (
          'Saving is paused. Your edits are only in this browser.'
        )
      }
    >
      {!readOnly && balances && (
        <div className="max-w-[560px] min-w-0 min-[640px]:col-start-1 min-[640px]:row-start-2 min-[1200px]:col-start-2 min-[1200px]:row-start-1">
          <BalanceComparison {...balances} />
        </div>
      )}
      {readOnly && <div className="max-w-md">{details}</div>}
      <ConflictResolution
        readOnly={readOnly}
        serverRecord={serverRecord}
        onServerLoaded={readOnly ? undefined : onServerLoaded}
        comparison={balances && <BalanceComparison {...balances} confirming />}
      />
      {!readOnly && (
        <Disclosure
          frame="line"
          className="max-w-[560px] min-w-0 min-[640px]:col-start-1 min-[1200px]:col-start-2"
          title={
            <span className="flex flex-1 items-center justify-between gap-2">
              {notesDiffer && (
                <strong className="text-text-theme-primary">
                  Notes Differ
                </strong>
              )}
              <span>Compare Save Details</span>
            </span>
          }
        >
          {details}
        </Disclosure>
      )}
    </CampaignSaveBar>
  );
}

const resultsOf = (count: number): string =>
  count === 1 ? 'the result of 1 battle' : `the results of ${count} battles`;

/**
 * Which copy has battle results the other lacks, and what Use Server Version
 * does with the ones only this browser has.
 */
export function ConflictResolution({
  comparison,
  serverRecord,
  readOnly,
  onServerLoaded,
}: {
  readOnly: boolean;
  serverRecord: NonNullable<ServerRecord>;
  comparison?: React.ReactNode;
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
  if (!campaign || campaign.id !== server.id) return null;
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
        <Notice
          className="col-span-full"
          tone="info"
          data-testid="campaign-conflict-kept-battles"
        >
          Only this browser has {resultsOf(kept.length)}.
          {!readOnly &&
            ` Use Server Version keeps ${kept.length === 1 ? 'it' : 'them'} for review.`}
        </Notice>
      )}
      {lost.length > 0 && (
        <Notice
          className="col-span-full"
          data-testid="campaign-conflict-battle-warning"
        >
          {readOnly
            ? `Only this browser counts ${resultsOf(lost.length)}`
            : `Use Server Version discards ${resultsOf(lost.length)} that only this browser counts`}
          . The server&apos;s version has another result for the same battle, or
          this browser no longer keeps the full result.
        </Notice>
      )}
      {onlyThere > 0 && (
        <Notice
          className="col-span-full"
          tone="info"
          data-testid="campaign-conflict-server-battles"
        >
          Only the server&apos;s version has {resultsOf(onlyThere)}.
          {!readOnly && ' Use Server Version brings them here.'}
        </Notice>
      )}
      {onServerLoaded && (
        <PendingConflictActions
          comparison={comparison}
          kept={kept.length}
          lost={lost.length}
          onServerLoaded={onServerLoaded}
        />
      )}
    </>
  );
}
