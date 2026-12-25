import React, { useState } from 'react';

import { Button, LoadingState, Notice } from '@/components/ui';

import type { TabContentProps } from './DesktopSettingsDialog.tabs';
import type { IExportDataResult } from './useElectron';

import { ImportData } from './DesktopSettingsDialog.import';
import { sendPageData } from './pageData';

type Outcome = Exclude<IExportDataResult, { status: 'cancelled' }>;

export function DataTab({ api }: TabContentProps): React.ReactElement {
  const [exporting, setExporting] = useState(false);
  const [percent, setPercent] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const exportData = async () => {
    if (!api) return;
    setExporting(true);
    setPercent(0);
    setOutcome(null);
    try {
      await sendPageData(api, setPercent);
      const result = await api.exportData();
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
        Save your campaigns, matches, replays, custom units and settings to one
        zip file that you can keep somewhere safe, or bring to another computer.
      </p>
      <Button
        variant="secondary"
        disabled={!api || exporting}
        onClick={exportData}
      >
        {exporting ? 'Exporting...' : 'Export Data'}
      </Button>

      {exporting && (
        <LoadingState
          message={
            percent < 100
              ? `Reading your data: ${percent}%`
              : 'Writing the file. A long history takes a while.'
          }
        />
      )}

      {outcome?.status === 'failed' && (
        <Notice>The export failed. {outcome.error}</Notice>
      )}
      {outcome?.status === 'saved' && (
        <Notice tone="success">
          <p>Your data was saved to {outcome.filePath}</p>
          <p>Left out:</p>
          <ul className="text-text-theme-secondary list-disc pl-5">
            {outcome.leftOut.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </Notice>
      )}

      <ImportData api={api} />
    </div>
  );
}
