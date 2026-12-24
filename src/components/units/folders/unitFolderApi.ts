/**
 * Browser client for the vault folder routes, as far as the folder screens use
 * them: saved designs, pilots and forces.
 */
import type { IFolderItem, IVaultFolder } from '@/types/vault';

import { FOLDER_ITEM_KINDS, type FolderItemKind } from './folderItemKinds';

/** A folder, as one kind of page sees it. */
export interface IUnitFolder {
  readonly id: string;
  readonly name: string;
  readonly parentId: string | null;
  /**
   * Ids of the page's kind filed here. May still hold ids of things that no
   * longer exist.
   */
  readonly itemIds: ReadonlySet<string>;
  /** Every kind the folder holds, the page's own included. */
  readonly held: ReadonlySet<FolderItemKind>;
}

export interface IAddToFolderResult {
  readonly added: number;
  readonly failed: number;
}

const FOLDERS_URL = '/api/vault/folders';
const MAX_PARALLEL_REQUESTS = 4;

function folderUrl(folderId: string): string {
  return `${FOLDERS_URL}/${encodeURIComponent(folderId)}`;
}

/** Sends one request and throws the server's own message when it refuses. */
async function send<T>(
  url: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET',
  body?: unknown,
): Promise<T> {
  const response = await fetch(url, {
    method,
    ...(body === undefined
      ? {}
      : {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
  });
  const payload = (await response.json().catch(() => null)) as
    | (T & { error?: string })
    | null;
  if (!response.ok || payload === null)
    throw new Error(payload?.error ?? `Request failed (${response.status}).`);
  return payload;
}

/** Runs `run` over every value with no more than four calls in flight. */
async function mapWithLimit<T, R>(
  values: readonly T[],
  run: (value: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < values.length) {
      const index = next++;
      results[index] = await run(values[index]);
    }
  };
  await Promise.all(
    Array.from(
      { length: Math.min(MAX_PARALLEL_REQUESTS, values.length) },
      worker,
    ),
  );
  return results;
}

/** Every folder with its members of one kind: one items request per folder. */
export async function listUnitFolders(
  kind: FolderItemKind = 'unit',
): Promise<IUnitFolder[]> {
  const { folders } = await send<{ folders: IVaultFolder[] }>(FOLDERS_URL);
  return mapWithLimit(folders, async ({ id, name, parentId }) => {
    const { items } = await send<{ items: IFolderItem[] }>(
      `${folderUrl(id)}/items`,
    );
    const itemIds = new Set(
      items.filter((item) => item.itemType === kind).map((item) => item.itemId),
    );
    const held = new Set(
      items
        .map((item) => item.itemType as FolderItemKind)
        .filter((itemType) => itemType in FOLDER_ITEM_KINDS),
    );
    return { id, name, parentId, itemIds, held };
  });
}

/** Makes a folder inside `parentId`, or at the top level for null. */
export async function createUnitFolder(
  name: string,
  parentId: string | null,
): Promise<void> {
  await send(
    FOLDERS_URL,
    'POST',
    parentId === null ? { name } : { name, parentId },
  );
}

export async function moveUnitFolder(
  folderId: string,
  parentId: string | null,
): Promise<void> {
  await send(folderUrl(folderId), 'PATCH', { parentId });
}

export async function renameUnitFolder(
  folderId: string,
  name: string,
): Promise<void> {
  await send(folderUrl(folderId), 'PATCH', { name });
}

export async function deleteUnitFolder(folderId: string): Promise<void> {
  await send(folderUrl(folderId), 'DELETE');
}

export async function addUnitsToFolder(
  folderId: string,
  itemIds: readonly string[],
  itemType: FolderItemKind = 'unit',
): Promise<IAddToFolderResult> {
  return send<IAddToFolderResult>(`${folderUrl(folderId)}/items`, 'POST', {
    items: itemIds.map((itemId) => ({ itemId, itemType })),
  });
}

/** One item as filed in one folder. */
export interface IFiling {
  readonly folderId: string;
  readonly itemId: string;
}

/** The route removes one item per request; returns the filings it kept. */
export async function removeFilings(
  filings: readonly IFiling[],
  itemType: FolderItemKind = 'unit',
): Promise<IFiling[]> {
  const removed = await mapWithLimit(filings, ({ folderId, itemId }) =>
    send(`${folderUrl(folderId)}/items`, 'DELETE', {
      itemId,
      itemType,
    }).then(
      () => true,
      () => false,
    ),
  );
  return filings.filter((_, index) => !removed[index]);
}
