import React, { useState } from 'react';

import { Button } from '@/components/ui';

import type { TabContentProps } from './DesktopSettingsDialog.tabs';
import type { IExportDataResult } from './useElectron';

import { ImportData } from './DesktopSettingsDialog.import';
import { readBrowserData } from './readBrowserData';

type Outcome = Exclude<IExportDataResult, { status: 'cancelled' }>;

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
        that you can keep somewhere safe, or bring to another computer.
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

      <ImportData api={api} />
    </div>
  );
}
