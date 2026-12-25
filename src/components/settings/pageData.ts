import type { SnapshotSource } from '@/services/persistence/cutover/browser';

import type { IElectronAPI } from './useElectron';

/** Told how much is done, from 0 to 100, in steps a player can follow. */
export type OnPercent = (percent: number) => void;

const STEP = 5;

function percentOf(done: number, total: number): number {
  const share = total > 0 ? Math.min(1, done / total) : 1;
  return Math.floor((share * 100) / STEP) * STEP;
}

/** Said when an export or import is asked for while another one runs. */
export const ALREADY_RUNNING =
  'An export or import is already running. Try again when it is done.';

/**
 * Hands the desktop app what this page keeps in browser storage, in parts, or
 * throws why it could not. The app takes one copy at a time.
 */
export async function sendPageData(
  api: IElectronAPI,
  onPercent: OnPercent,
): Promise<void> {
  const [{ captureBrowserStores, countBrowserRecords }, { withPlainLogs }] =
    await Promise.all([
      import('@/services/persistence/cutover/browser'),
      import('@/lib/campaign/persistence/waitingLogs'),
    ]);
  const handles = {
    localStorage: window.localStorage,
    indexedDB: window.indexedDB,
  };
  const total = await countBrowserRecords(handles);
  const begun = await api.beginPageData();
  if ('busy' in begun) throw new Error(ALREADY_RUNNING);
  if (!begun.success) throw new Error(begun.error);
  try {
    const captured = await captureBrowserStores(handles, {
      write: async (part) => {
        const added = await api.addPageData(part);
        if (!added.success) throw new Error(added.error);
      },
      onProgress: (records) => onPercent(percentOf(records, total)),
      // Every version of the app reads the plain logs of waiting battles.
      storedText: withPlainLogs,
    });
    if (captured.ok) return;
    const [first] = captured.refusals;
    throw new Error(
      `Nothing was saved, because ${first.location} could not be read: ${first.detail}`,
    );
  } catch (error) {
    await api.dropPageData();
    throw error;
  }
}

/** The page data of an import, read `passes` times from start to end. */
export function importedPageData(
  api: IElectronAPI,
  { size, passes = 1 }: { readonly size: number; readonly passes?: number },
  onPercent: OnPercent,
): SnapshotSource {
  let read = 0;
  return async (at) => {
    const bytes = await api.readPageData(at);
    read += bytes.length;
    onPercent(percentOf(read, size * passes));
    return bytes;
  };
}
