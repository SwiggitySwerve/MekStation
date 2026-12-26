import React, { useState } from 'react';

import { Button, Disclosure, Notice } from '@/components/ui';

import type { TabContentProps } from './DesktopSettingsDialog.tabs';
import type { IExportDataResult } from './useElectron';

import {
  ICON_ON_FIRST_LINE,
  ImportData,
  JOB_PROGRESS_ID,
  JobProgress,
  useImport,
} from './DesktopSettingsDialog.import';
import { sendPageData, ALREADY_RUNNING } from './pageData';

type Outcome = Exclude<IExportDataResult, { status: 'cancelled' }>;

export function DataTab({ api }: TabContentProps): React.ReactElement {
  const [exporting, setExporting] = useState(false);
  const [percent, setPercent] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const importing = useImport(api);
  const busy = exporting || importing.busy;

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
      <section className="space-y-3">
        <h3 className="text-text-theme-primary text-lg font-semibold">
          Export
        </h3>
        <p className="text-text-theme-secondary text-sm">
          Save your campaigns, matches, replays, custom units and settings to
          one zip file that you can keep somewhere safe, or bring to another
          computer. A battle with hidden information is left out until it is
          over.
        </p>
        <Button
          variant="secondary"
          disabled={!api || busy}
          aria-describedby={JOB_PROGRESS_ID}
          onClick={exportData}
        >
          Export Data
        </Button>

        {exporting && (
          <JobProgress note="You can close this. The export continues.">
            {percent < 100
              ? `Reading your data: ${percent}%`
              : 'Writing the file. A long history takes a while.'}
          </JobProgress>
        )}

        {outcome?.status === 'failed' &&
          (outcome.error === ALREADY_RUNNING ? (
            <Notice tone="info" className={ICON_ON_FIRST_LINE}>
              {outcome.error}
            </Notice>
          ) : (
            <Notice className={ICON_ON_FIRST_LINE}>
              The export failed. {outcome.error}
            </Notice>
          ))}
        {outcome?.status === 'saved' && (
          <>
            <Notice tone="success" className={ICON_ON_FIRST_LINE}>
              Your data was saved to {outcome.filePath}
            </Notice>
            <Disclosure title="Not in the File">
              <ul className="text-text-theme-secondary list-disc pl-5 text-sm">
                {outcome.leftOut.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </Disclosure>
          </>
        )}
      </section>

      <ImportData disabled={!api || busy} importing={importing} />
    </div>
  );
}
