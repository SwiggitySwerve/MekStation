/**
 * Import Data: the way back for an export file, in the desktop app. The file
 * is picked and checked by the main process; this shows what it holds beside
 * what is stored now, and replaces everything only on the player's word.
 */
import React, { useState } from 'react';

import { Button } from '@/components/ui';

import type {
  IDataCounts,
  IElectronAPI,
  IImportInspection,
} from './useElectron';

import { readBrowserData } from './readBrowserData';

type Ready = Extract<IImportInspection, { status: 'ready' }>;

interface ICounted extends IDataCounts {
  /** Records the window itself keeps in browser storage. */
  readonly windowRecords: number;
}

type State =
  | { readonly step: 'idle' | 'checking' | 'starting' }
  | {
      readonly step: 'review';
      readonly fileName: string;
      readonly exportedAt: string;
      readonly incoming: ICounted;
      readonly current: ICounted;
      /** The page data as it is now, kept for the backup. */
      readonly pageData: string;
    }
  | { readonly step: 'failed'; readonly error: string };

const ROWS: readonly (readonly [keyof ICounted, string])[] = [
  ['customUnits', 'Custom Units'],
  ['campaigns', 'Campaigns'],
  ['pilots', 'Pilots'],
  ['forces', 'Forces'],
  ['encounters', 'Encounters'],
  ['matches', 'Matches'],
  ['windowRecords', 'Window Storage Records'],
];

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function review(picked: Ready): Promise<State> {
  const { readImportableSnapshot } =
    await import('@/services/persistence/cutover/browser');
  const pageData = await readBrowserData();
  const records = (text: string): number => {
    const snapshot = readImportableSnapshot(text);
    return snapshot.databases
      .flatMap((database) => database.stores)
      .reduce(
        (sum, store) => sum + store.records.length,
        snapshot.localStorage.entries.length,
      );
  };
  return {
    step: 'review',
    fileName: picked.fileName,
    exportedAt: picked.exportedAt,
    incoming: {
      ...picked.incoming,
      windowRecords: records(picked.browserData),
    },
    current: { ...picked.current, windowRecords: records(pageData) },
    pageData,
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
    setState({ step: 'checking' });
    try {
      const picked = await api.inspectImport();
      if (picked.status === 'ready') setState(await review(picked));
      else if (picked.status === 'failed') {
        setState({ step: 'failed', error: picked.error });
      } else setState({ step: 'idle' });
    } catch (error) {
      await api.cancelImport();
      setState({ step: 'failed', error: message(error) });
    }
  };

  const replace = async (pageData: string) => {
    if (!api) return;
    setState({ step: 'starting' });
    try {
      const result = await api.applyImport(pageData);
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
        <p role="alert" className="text-text-theme-primary text-sm break-words">
          Nothing was imported. {state.error}
        </p>
      )}

      {state.step === 'starting' && (
        <p role="status" className="text-text-theme-primary text-sm">
          Saving a backup, then MekStation restarts.
        </p>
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
          <table className="w-full">
            <thead>
              <tr className="text-text-theme-secondary text-left">
                <th className="py-1 font-medium">Kind</th>
                <th className="py-1 text-right font-medium">In the File</th>
                <th className="py-1 text-right font-medium">Stored Now</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map(([key, label]) => (
                <tr key={key}>
                  <th className="py-1 text-left font-normal">{label}</th>
                  <td className="py-1 text-right">{state.incoming[key]}</td>
                  <td className="py-1 text-right">{state.current[key]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Importing replaces everything stored in MekStation with what the
            file holds. The two are not merged. Your current data is saved to an
            export file first, and MekStation restarts.
          </p>
          <p className="text-text-theme-secondary">
            Export files hold no sign-ins or private keys. Those this computer
            already has are kept. On a computer that never had them, solo
            campaigns from the file cannot be opened.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="danger-confirm"
              onClick={() => replace(state.pageData)}
            >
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
