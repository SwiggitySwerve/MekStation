import type { SnapshotSource } from '@/services/persistence/cutover/browser';

import type { IElectronAPI } from './useElectron';

/** Told how much is done, from 0 to 100, in steps a player can follow. */
export type OnPercent = (percent: number) => void;

const STEP = 5;

function percentOf(done: number, total: number): number {
  const share = total > 0 ? Math.min(1, done / total) : 1;
  return Math.floor((share * 100) / STEP) * STEP;
}

/** Said when a copy is asked for while another is under way. */
export const STILL_READING =
  'Your data is already being read. Try again when that is done.';

/** The app gathers one copy per page, so a second would mix with the first. */
let sending = false;

/**
 * Hands the desktop app what this page keeps in browser storage, in parts, or
 * throws why it could not.
 */
export async function sendPageData(
  api: IElectronAPI,
  onPercent: OnPercent,
): Promise<void> {
  if (sending) throw new Error(STILL_READING);
  sending = true;
  try {
    await sendAll(api, onPercent);
  } finally {
    sending = false;
  }
}

async function sendAll(api: IElectronAPI, onPercent: OnPercent): Promise<void> {
  const { captureBrowserStores, countBrowserRecords } =
    await import('@/services/persistence/cutover/browser');
  const handles = {
    localStorage: window.localStorage,
    indexedDB: window.indexedDB,
  };
  const total = await countBrowserRecords(handles);
  const begun = await api.beginPageData();
  if (!begun.success) throw new Error(begun.error);
  try {
    const captured = await captureBrowserStores(handles, {
      write: async (part) => {
        const added = await api.addPageData(part);
        if (!added.success) throw new Error(added.error);
      },
      onProgress: (records) => onPercent(percentOf(records, total)),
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
