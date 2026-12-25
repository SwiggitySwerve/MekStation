/**
 * The bare page the desktop app loads right after an import moved the files:
 * it writes the imported browser storage, reports back and goes to the app.
 * `_app.tsx` runs no services or screens beside it.
 */
import { useEffect, useRef, useState } from 'react';

import type { IElectronAPI } from '@/components/settings/useElectron';

import {
  importedPageData,
  type OnPercent,
} from '@/components/settings/pageData';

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

  // The app could not even note how it went, as on a full disk. It takes the
  // import up again at the next start.
  if (stuck) {
    return (
      <p role="alert" className="text-text-theme-primary p-6 text-center">
        The import could not be finished. Your earlier data is kept. Free some
        disk space, then start MekStation again to continue.
      </p>
    );
  }

  return (
    <p role="status" className="text-text-theme-primary p-6 text-center">
      Importing your data: {percent}%
    </p>
  );
}
