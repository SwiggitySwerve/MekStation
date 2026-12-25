/**
 * The bare page the desktop app loads right after an import moved the files:
 * it writes the imported browser storage, reports back and goes to the app.
 * `_app.tsx` runs no services or screens beside it.
 */
import { useEffect, useRef, useState } from 'react';

import type { IElectronAPI } from '@/components/settings/useElectron';

import { MekStationBrand } from '@/components/common/MekStationBrand';
import {
  importedPageData,
  type OnPercent,
} from '@/components/settings/pageData';
import { Button, Notice } from '@/components/ui';

async function restore(api: IElectronAPI, onPercent: OnPercent): Promise<void> {
  const size = await api.getPendingPageData();
  if (size === null) return;
  try {
    const { replaceBrowserStores } =
      await import('@/services/persistence/cutover/browser');
    // Read once to check it and once to write it.
    const source = importedPageData(api, { size, passes: 2 }, onPercent);
    await replaceBrowserStores(source, {
      localStorage: window.localStorage,
      indexedDB: window.indexedDB,
    });
  } catch (error) {
    await api.finishPageData(
      error instanceof Error ? error.message : String(error),
    );
    return;
  }
  await api.finishPageData(null);
}

export default function DataRestorePage(): React.ReactElement {
  const started = useRef(false);
  const [percent, setPercent] = useState(0);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const api = window.electronAPI;
    void (api ? restore(api, setPercent) : Promise.resolve()).then(
      () => window.location.replace('/'),
      () => setStuck(true),
    );
  }, []);

  return (
    <main className="bg-surface-deep text-text-theme-primary flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <MekStationBrand />
        </div>
        {stuck ? <Stuck /> : <InProgress percent={percent} />}
      </div>
    </main>
  );
}

function InProgress({
  percent,
}: {
  readonly percent: number;
}): React.ReactElement {
  return (
    <div className="space-y-3 text-center">
      <h1 className="text-xl font-semibold">Importing Your Data</h1>
      <div className="flex items-center gap-3">
        <div
          role="progressbar"
          aria-label="Import"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="bg-surface-raised h-2 flex-1 overflow-hidden rounded-full"
        >
          <div className="bg-accent h-full" style={{ width: `${percent}%` }} />
        </div>
        <span className="w-10 text-right text-sm tabular-nums">{percent}%</span>
      </div>
      <p className="text-text-theme-secondary text-sm">
        MekStation opens when this is done.
      </p>
    </div>
  );
}

/**
 * The app could not even note how it went, as on a full disk. It takes the
 * import up again at the next start.
 */
function Stuck(): React.ReactElement {
  return (
    <div className="space-y-3">
      <Notice
        title="The Import Is Not Finished"
        asPageHeading
        className="items-start [&_h1]:text-xl [&>svg]:mt-1.5"
      >
        <p>Your earlier data is kept.</p>
        <p className="mt-2">
          Close MekStation and start it again to finish the import. If the disk
          is full, free some space first.
        </p>
      </Notice>
      <div className="flex justify-end">
        <Button variant="primary" onClick={() => window.close()}>
          Close MekStation
        </Button>
      </div>
    </div>
  );
}
