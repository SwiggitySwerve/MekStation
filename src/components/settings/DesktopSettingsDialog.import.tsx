/**
 * Import Data: the way back for an export file, in the desktop app. The file
 * is picked and checked by the main process; this shows what it holds beside
 * what is stored now, and replaces everything only on the player's word.
 */
import React, { useState } from 'react';

import {
  Button,
  DataTable,
  LoadingState,
  Notice,
  type DataColumn,
} from '@/components/ui';

import type {
  IDataCounts,
  IElectronAPI,
  IImportInspection,
} from './useElectron';

import { importedPageData, sendPageData, type OnPercent } from './pageData';

type Ready = Extract<IImportInspection, { status: 'ready' }>;

interface ICounted extends IDataCounts {
  /** Records the window itself keeps in browser storage. */
  readonly windowRecords: number;
}

type State =
  | { readonly step: 'idle' }
  | { readonly step: 'checking' | 'starting'; readonly percent: number | null }
  | {
      readonly step: 'review';
      readonly fileName: string;
      readonly exportedAt: string;
      readonly incoming: ICounted;
      readonly current: ICounted;
      /** Solo campaigns in the file that this computer will own. */
      readonly soloCampaigns: number;
    }
  | { readonly step: 'failed'; readonly error: string };

const ROWS: readonly (readonly [keyof ICounted, string])[] = [
  ['customUnits', 'My Units'],
  ['campaigns', 'Campaigns'],
  ['pilots', 'Pilots'],
  ['forces', 'Forces'],
  ['encounters', 'Encounters'],
  ['matches', 'Matches'],
  ['replays', 'Replays'],
  ['windowRecords', 'Window Storage Records'],
];

type Side = 'incoming' | 'current';

/** One row per kind of record: its count in the file and in storage. */
function countColumns(
  counts: Record<Side, ICounted>,
): DataColumn<(typeof ROWS)[number]>[] {
  const side = (key: Side, header: string) => ({
    key,
    header,
    numeric: true,
    cell: ([kind]: (typeof ROWS)[number]) => counts[key][kind],
  });
  return [
    { key: 'kind', header: 'Kind', cell: ([, label]) => label },
    side('incoming', 'In the File'),
    side('current', 'Stored Now'),
  ];
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function review(
  api: IElectronAPI,
  picked: Ready,
  onPercent: OnPercent,
): Promise<State> {
  const { countBrowserRecords, readBrowserSnapshot } =
    await import('@/services/persistence/cutover/browser');
  const { records } = await readBrowserSnapshot(
    importedPageData(api, { size: picked.pageDataSize }, onPercent),
  );
  const stored = await countBrowserRecords({
    localStorage: window.localStorage,
    indexedDB: window.indexedDB,
  });
  return {
    step: 'review',
    fileName: picked.fileName,
    exportedAt: picked.exportedAt,
    incoming: { ...picked.incoming, windowRecords: records },
    current: { ...picked.current, windowRecords: stored },
    soloCampaigns: picked.soloCampaigns,
  };
}

export function ImportData({
  api,
}: {
  readonly api: IElectronAPI | null;
}): React.ReactElement {
  const [state, setState] = useState<State>({ step: 'idle' });

  const choose = async () => {
    if (!api) return;
    setState({ step: 'checking', percent: null });
    try {
      const picked = await api.inspectImport();
      if (picked.status === 'ready') {
        const onPercent = (percent: number) =>
          setState({ step: 'checking', percent });
        setState(await review(api, picked, onPercent));
      } else if (picked.status === 'failed') {
        setState({ step: 'failed', error: picked.error });
      } else setState({ step: 'idle' });
    } catch (error) {
      await api.cancelImport();
      setState({ step: 'failed', error: message(error) });
    }
  };

  const replace = async () => {
    if (!api) return;
    const onPercent = (percent: number) =>
      setState({ step: 'starting', percent });
    onPercent(0);
    try {
      // Read again: other windows share this storage and may have written.
      await sendPageData(api, onPercent);
      const result = await api.applyImport();
      if (result.status === 'failed') {
        setState({ step: 'failed', error: result.error });
      }
    } catch (error) {
      setState({ step: 'failed', error: message(error) });
    }
  };

  const cancel = () => {
    void api?.cancelImport();
    setState({ step: 'idle' });
  };

  return (
    <div className="border-border-theme-subtle space-y-3 border-t pt-4">
      <p className="text-text-theme-secondary text-sm">
        Bring back an export file. You see what it holds before anything
        changes.
      </p>
      <Button
        variant="secondary"
        disabled={
          !api || state.step === 'checking' || state.step === 'starting'
        }
        onClick={choose}
      >
        {state.step === 'checking' ? 'Checking...' : 'Import Data'}
      </Button>

      {state.step === 'failed' && (
        <Notice>Nothing was imported. {state.error}</Notice>
      )}

      {state.step === 'checking' && state.percent !== null && (
        <LoadingState message={`Checking the file: ${state.percent}%`} />
      )}

      {state.step === 'starting' && (
        <LoadingState
          message={
            state.percent !== null && state.percent < 100
              ? `Reading your data for a backup: ${state.percent}%`
              : 'Saving a backup, then MekStation restarts.'
          }
        />
      )}

      {state.step === 'review' && (
        <div
          role="group"
          aria-label="Replace Your Data"
          className="text-text-theme-primary space-y-3 text-sm break-words"
        >
          <p>
            {state.fileName}, exported{' '}
            {new Date(state.exportedAt).toLocaleString()}
          </p>
          <DataTable
            label="File and Stored Counts"
            columns={countColumns(state)}
            rows={ROWS}
            rowKey={([kind]) => kind}
          />
          <p>
            Importing replaces everything stored in MekStation with what the
            file holds. The two are not merged. Your current data is saved to an
            export file first, then every MekStation window closes and
            MekStation restarts.
          </p>
          {state.incoming.replays === 0 && state.current.replays > 0 && (
            <Notice tone="info">
              The file holds no replays, so the ones on this computer stay.
            </Notice>
          )}
          {state.soloCampaigns > 0 && (
            <Notice tone="info">
              Solo campaigns you can play on this computer after the import:{' '}
              {state.soloCampaigns}. If the file comes from another computer,
              both computers keep a copy. From then on the copies go separate
              ways: what you play on one never reaches the other.
            </Notice>
          )}
          <p className="text-text-theme-secondary">
            Export files hold no sign-ins or private keys. Those this computer
            already has are kept.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="danger-confirm" onClick={replace}>
              Replace Everything
            </Button>
            <Button variant="secondary" onClick={cancel}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
