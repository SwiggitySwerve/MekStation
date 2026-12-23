/**
 * The bare page the desktop app loads right after an import moved the files:
 * it writes the imported browser storage, reports back and goes to the app.
 * `_app.tsx` runs no services or screens beside it.
 */
import { useEffect, useRef } from 'react';

import type { IElectronAPI } from '@/components/settings/useElectron';

async function restore(api: IElectronAPI): Promise<void> {
  const text = await api.getPendingPageData();
  if (text === null) return;
  try {
    const { readImportableSnapshot, replaceBrowserStores } =
      await import('@/services/persistence/cutover/browser');
    await replaceBrowserStores(readImportableSnapshot(text), {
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

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const api = window.electronAPI;
    void (api ? restore(api) : Promise.resolve()).then(() =>
      window.location.replace('/'),
    );
  }, []);

  return (
    <p role="status" className="text-text-theme-primary p-6 text-center">
      Importing your data...
    </p>
  );
}
