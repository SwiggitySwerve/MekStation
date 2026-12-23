import React, { useState } from 'react';

import { Button } from '@/components/ui';

import type { TabContentProps } from './DesktopSettingsDialog.tabs';
import type { IExportDataResult } from './useElectron';

type Outcome = Exclude<IExportDataResult, { status: 'cancelled' }>;

/** What this page keeps in browser storage, or why it could not be read. */
async function readBrowserData(): Promise<string> {
  const { captureBrowserStores, serializeBrowserSnapshot } =
    await import('@/services/persistence/cutover/browser');
  const captured = await captureBrowserStores({
    localStorage: window.localStorage,
    indexedDB: window.indexedDB,
  });
  if (captured.ok) return serializeBrowserSnapshot(captured.snapshot);
  const [first] = captured.refusals;
  throw new Error(
    `Nothing was exported, because ${first.location} could not be read: ${first.detail}`,
  );
}

export function DataTab({ api }: TabContentProps): React.ReactElement {
  const [exporting, setExporting] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const exportData = async () => {
    if (!api) return;
    setExporting(true);
    setOutcome(null);
    try {
      const result = await api.exportData(await readBrowserData());
      if (result.status !== 'cancelled') setOutcome(result);
    } catch (error) {
      setOutcome({
        status: 'failed',
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <h3 className="text-text-theme-primary mb-4 text-lg font-semibold">
        Your Data
      </h3>
      <p className="text-text-theme-secondary text-sm">
        Save your campaigns, matches, custom units and settings to one zip file
        that you can keep somewhere safe. MekStation cannot import this file
        back yet.
      </p>
      <Button
        variant="secondary"
        disabled={!api || exporting}
        onClick={exportData}
      >
        {exporting ? 'Exporting...' : 'Export Data'}
      </Button>

      {outcome?.status === 'failed' && (
        <p role="alert" className="text-text-theme-primary text-sm">
          The export failed. {outcome.error}
        </p>
      )}
      {outcome?.status === 'saved' && (
        <div
          role="status"
          className="text-text-theme-primary space-y-2 text-sm break-words"
        >
          <p>Your data was saved to {outcome.filePath}</p>
          <p>Left out:</p>
          <ul className="text-text-theme-secondary list-disc pl-5">
            {outcome.leftOut.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
