/**
 * What the save card says about the two copies of a campaign after a save
 * conflict: what each holds, which one changed last, and which one has the
 * results of battles the other lacks.
 */
import React, { useMemo } from 'react';
import { useStore } from 'zustand';

import type { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';

import { DataTable, Notice } from '@/components/ui';
import { battlesOnlyHere } from '@/lib/campaign/battle/battlesOnlyHere';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { mergeBattleOutcomeState } from '@/stores/campaign/campaignBattleOutcomeState';
import { deserializeCampaignRecord } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { wholeCBills } from '@/types/campaign/Money';

import { CampaignSaveBar } from './CampaignSaveBar';
import { PendingConflictActions } from './PendingConflictActions';
import {
  type CopyKey,
  type ICompareFact,
  SaveComparison,
} from './SaveComparison';

type PersistenceState = ReturnType<typeof useCampaignPersistenceStore.getState>;
type ServerRecord = PersistenceState['conflictServerRecord'];

/** The date the dashboard header shows, for the same instant. */
function campaignDateText(value: Date | string | null | undefined): string {
  if (!value) return 'unknown';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? 'unknown' : formatCampaignDate(date);
}

function lastChangedText(value?: string): string {
  const time = Date.parse(value ?? '');
  return Number.isNaN(time) ? '' : new Date(time).toLocaleString();
}

/** Which copy changed last. Without two clocks that differ, nobody knows. */
function newerCopy(browser?: string, server?: string): CopyKey | undefined {
  const lead = Date.parse(browser ?? '') - Date.parse(server ?? '');
  return lead > 0 ? 'browser' : lead < 0 ? 'server' : undefined;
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
      // Nothing in a row can be pressed, so a touch screen needs no tall rows.
      className="[&_td]:text-card [overflow-wrap:anywhere] [&_tbody_th]:font-normal [&_tbody_tr]:h-7 [&_td]:font-semibold [&_th]:text-sm [&_thead]:bg-transparent [&_tr_>:first-child]:pl-0 [&_tr_>:last-child]:pr-0"
      rows={rows}
      rowKey={(row) => row.version}
      columns={[
        {
          key: 'version',
          header: confirming ? 'Outcome' : 'Version',
          rowHeader: true,
          className: 'whitespace-nowrap',
          cell: (row) =>
            !confirming ? (
              row.version
            ) : row === browser ? (
              <>
                <span className="text-danger">Discard</span> My Edits
              </>
            ) : (
              <>
                <span className="text-emerald-400">Load</span> Server Save
              </>
            ),
        },
        {
          key: 'balance',
          header: 'C-bills',
          numeric: true,
          className: 'whitespace-nowrap',
          cell: (row) => wholeCBills(row.balance),
        },
        {
          key: 'entries',
          header: 'Ledger Entries',
          numeric: true,
          cell: (row) => row.entries,
        },
      ]}
    />
  );
}

export function PendingWriteConflictDetail({
  status,
  conflict,
  serverRecord,
  readOnly,
  onlyOnPage,
  onServerLoaded,
}: {
  status: React.ComponentProps<typeof CampaignSaveBar>['status'];
  readOnly: boolean;
  /** The browser storage does not have the edits. */
  onlyOnPage: boolean;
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
  const ledgerWarning =
    'This browser and the server have different C-bill records.';
  const balances =
    disputed && local.finances && server.finances
      ? {
          browser: {
            version: 'This Browser',
            balance: local.finances.balance.amount,
            entries: local.finances.transactions.length,
          },
          server: {
            version: 'Server Save',
            balance: server.finances.balance,
            entries: server.finances.transactions.length,
          },
        }
      : null;
  const here = campaignDateText(local.currentDate);
  const there = campaignDateText(server.currentDate);
  const localTime = lastChangedText(local.updatedAt);
  const serverTime = lastChangedText(server.updatedAt);
  const newer = readOnly
    ? undefined
    : newerCopy(local.updatedAt, server.updatedAt);
  const base = conflict.localBaseVersion;
  const higher = base !== undefined && conflict.currentVersion > base;
  const differentNames = server.name !== local.name;
  const notesDiffer =
    !readOnly && (local.description ?? '') !== (server.description ?? '');
  const sameVersion = !readOnly && base === conflict.currentVersion;
  const sameDate = here === there;
  const sameTime = !newer && localTime === serverTime;
  const facts: ICompareFact[] = [];
  if (differentNames)
    facts.push({
      label: 'Name',
      // A read-only card names the local campaign below this block.
      browser: readOnly ? undefined : local.name,
      server: server.name,
    });
  if (!sameTime)
    facts.push({
      label: 'Last Changed',
      browser: localTime,
      server: serverTime,
    });
  if (!sameDate)
    facts.push({ label: 'Campaign Date', browser: here, server: there });
  const same: { label: string; value: React.ReactNode }[] = [];
  if (sameVersion) same.push({ label: 'Save Version', value: base });
  if (sameDate) same.push({ label: 'Campaign Date', value: here });
  if (sameTime && localTime)
    same.push({ label: 'Last Changed', value: localTime });
  const comparison = (
    <SaveComparison
      readOnly={readOnly}
      versions={
        sameVersion
          ? null
          : {
              browser: (
                <>
                  Based on{' '}
                  <strong className="whitespace-nowrap">
                    version {base ?? 'unknown'}
                  </strong>
                </>
              ),
              server: (
                <>
                  <strong className="whitespace-nowrap">
                    version {conflict.currentVersion}
                  </strong>
                  {higher && ' · newer'}
                </>
              ),
            }
      }
      notes={
        notesDiffer
          ? {
              browser: local.description ?? '',
              server: server.description ?? '',
            }
          : undefined
      }
      newer={newer}
      facts={facts}
      same={same}
    />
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
            {disputed && `${ledgerWarning} `}
            {readOnlyNote}
          </>
        ) : disputed ? (
          `${ledgerWarning} Your edits stay here.`
        ) : (
          `Saving is paused. Your edits are only ${onlyOnPage ? 'on this page. Keep it open' : 'in this browser'}.`
        )
      }
    >
      {!readOnly && balances && (
        <div className="w-full max-w-[560px] min-w-0 min-[640px]:col-start-1 min-[640px]:row-start-2 min-[1200px]:col-start-2 min-[1200px]:row-start-1 min-[1200px]:justify-self-end">
          <BalanceComparison {...balances} />
        </div>
      )}
      {readOnly && comparison}
      <ConflictResolution
        readOnly={readOnly}
        serverRecord={serverRecord}
        onServerLoaded={readOnly ? undefined : onServerLoaded}
        comparison={balances && <BalanceComparison {...balances} confirming />}
        notesDiffer={notesDiffer}
      />
      {!readOnly && comparison}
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
  notesDiffer = false,
}: {
  readOnly: boolean;
  serverRecord: NonNullable<ServerRecord>;
  comparison?: React.ReactNode;
  notesDiffer?: boolean;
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
          notesDiffer={notesDiffer}
          kept={kept.length}
          lost={lost.length}
          onServerLoaded={onServerLoaded}
        />
      )}
    </>
  );
}
