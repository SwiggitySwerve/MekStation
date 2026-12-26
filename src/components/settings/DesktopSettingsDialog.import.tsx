/**
 * Import Data: the way back for an export file, in the desktop app. The file
 * is picked and checked by the main process; this shows what it holds beside
 * what is stored now, and replaces everything only on the player's word.
 */
import React, { useEffect, useRef, useState } from 'react';

import {
  Button,
  DataTable,
  Dialog,
  LoadingState,
  Notice,
  type DataColumn,
} from '@/components/ui';

import type {
  IDataCounts,
  IElectronAPI,
  IImportInspection,
} from './useElectron';

import {
  ALREADY_RUNNING,
  importedPageData,
  sendPageData,
  type OnPercent,
} from './pageData';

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
  ['windowRecords', 'Battle Log and Settings Entries'],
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

interface IImporting {
  readonly state: State;
  /** The file is checked, or the backup is made. */
  readonly busy: boolean;
  readonly choose: () => Promise<void>;
  readonly replace: () => Promise<void>;
  readonly cancel: () => void;
}

/** An import from the pick of the file to the restart, and what it shows. */
export function useImport(api: IElectronAPI | null): IImporting {
  const [state, setState] = useState<State>({ step: 'idle' });
  const checking = useRef(false);

  // A check that outlives the dialog could drop the next file picked.
  useEffect(
    () => () => {
      if (checking.current) void api?.cancelImport();
    },
    [api],
  );

  const choose = async () => {
    if (!api) return;
    setState({ step: 'checking', percent: null });
    try {
      const picked = await api.inspectImport();
      if (picked.status === 'ready') {
        const onPercent = (percent: number) =>
          setState({ step: 'checking', percent });
        checking.current = true;
        setState(await review(api, picked, onPercent));
      } else if (picked.status === 'failed') {
        setState({ step: 'failed', error: picked.error });
      } else if (picked.status === 'busy') {
        setState({ step: 'failed', error: ALREADY_RUNNING });
      } else setState({ step: 'idle' });
    } catch (error) {
      await api.cancelImport();
      setState({ step: 'failed', error: message(error) });
    } finally {
      checking.current = false;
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
      } else if (result.status === 'busy') {
        setState({ step: 'failed', error: ALREADY_RUNNING });
      }
    } catch (error) {
      setState({ step: 'failed', error: message(error) });
    }
  };

  const cancel = () => {
    void api?.cancelImport();
    setState({ step: 'idle' });
  };

  return {
    state,
    busy: state.step === 'checking' || state.step === 'starting',
    choose,
    replace,
    cancel,
  };
}

/** For a notice that may wrap: its icon in the middle of the first line. */
export const ICON_ON_FIRST_LINE = 'items-start [&>svg]:mt-0.5';

/** The running job's line is the reason why both buttons are off. */
export const JOB_PROGRESS_ID = 'data-job-progress';

/** One line about a running job, and what closing the dialog does to it. */
export function JobProgress({
  children,
  note,
}: {
  readonly children: string;
  readonly note: string;
}): React.ReactElement {
  return (
    <div id={JOB_PROGRESS_ID} className="space-y-1">
      <LoadingState inline message={children} />
      <p className="text-text-theme-secondary pl-8 text-xs">{note}</p>
    </div>
  );
}

export function ImportData({
  disabled,
  importing: { state, choose, replace, cancel },
}: {
  readonly disabled: boolean;
  readonly importing: IImporting;
}): React.ReactElement {
  return (
    <section className="border-border-theme-subtle space-y-3 border-t pt-4">
      <h3 className="text-text-theme-primary text-lg font-semibold">Import</h3>
      <p className="text-text-theme-secondary text-sm">
        Bring back an export file. You see what it holds before anything
        changes.
      </p>
      <Button
        variant="secondary"
        disabled={disabled}
        aria-describedby={JOB_PROGRESS_ID}
        onClick={choose}
      >
        Import Data
      </Button>

      {state.step === 'failed' &&
        (state.error === ALREADY_RUNNING ? (
          <Notice tone="info" className={ICON_ON_FIRST_LINE}>
            {state.error}
          </Notice>
        ) : (
          <Notice className={ICON_ON_FIRST_LINE}>
            Nothing was imported. {state.error} Your data is as it was. Try
            again, or choose another export file.
          </Notice>
        ))}

      {state.step === 'checking' && state.percent !== null && (
        <JobProgress note="Closing this cancels the import.">
          {`Checking the file: ${state.percent}%`}
        </JobProgress>
      )}

      {state.step === 'starting' && (
        <JobProgress note="You can close this. The import continues, then MekStation restarts.">
          {state.percent !== null && state.percent < 100
            ? `Reading your data for a backup: ${state.percent}%`
            : 'Saving a backup, then MekStation restarts.'}
        </JobProgress>
      )}

      {state.step === 'review' && (
        <ImportReview review={state} onReplace={replace} onCancel={cancel} />
      )}
    </section>
  );
}

/** What the file holds beside what is stored, and the question. */
function ImportReview({
  review,
  onReplace,
  onCancel,
}: {
  readonly review: Extract<State, { step: 'review' }>;
  readonly onReplace: () => void;
  readonly onCancel: () => void;
}): React.ReactElement {
  return (
    <Dialog
      topLayer
      isOpen
      onClose={onCancel}
      title="Replace Your Data?"
      className="max-w-[600px]"
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="danger-confirm" onClick={onReplace}>
            Replace Everything
          </Button>
        </>
      }
    >
      <div className="text-text-theme-primary space-y-3 text-sm break-words">
        <p>
          {review.fileName}, exported{' '}
          {new Date(review.exportedAt).toLocaleString()}
        </p>
        <DataTable
          label="File and Stored Counts"
          columns={countColumns(review)}
          rows={ROWS}
          rowKey={([kind]) => kind}
        />
        <p>
          Importing replaces everything stored in MekStation with what the file
          holds. The two are not merged. Your current data is saved to an export
          file first, then every MekStation window closes and MekStation
          restarts.
        </p>
        {review.incoming.replays === 0 && review.current.replays > 0 && (
          <Notice tone="info">
            The file holds no replays, so the ones on this computer stay.
          </Notice>
        )}
        {review.soloCampaigns > 0 && (
          <Notice tone="info">
            Solo campaigns you can play on this computer after the import:{' '}
            {review.soloCampaigns}. If the file comes from another computer,
            both computers keep a copy. From then on the copies go separate
            ways: what you play on one never reaches the other.
          </Notice>
        )}
        <p className="text-text-theme-secondary">
          Export files hold no sign-ins or private keys. Those this computer
          already has are kept.
        </p>
      </div>
    </Dialog>
  );
}
