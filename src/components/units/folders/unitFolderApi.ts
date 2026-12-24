/**
 * Browser client for the vault folder routes, as far as saved designs use them.
 */
import type { IFolderItem, IVaultFolder } from '@/types/vault';

/** A folder and the ids of the saved designs filed in it. */
export interface IUnitFolder {
  readonly id: string;
  readonly name: string;
  readonly parentId: string | null;
  /** May still hold ids of designs that no longer exist. */
  readonly unitIds: ReadonlySet<string>;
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

/** Every folder with its design memberships: one items request per folder. */
export async function listUnitFolders(): Promise<IUnitFolder[]> {
  const { folders } = await send<{ folders: IVaultFolder[] }>(FOLDERS_URL);
  return mapWithLimit(folders, async ({ id, name, parentId }) => {
    const { items } = await send<{ items: IFolderItem[] }>(
      `${folderUrl(id)}/items`,
    );
    const unitIds = new Set(
      items
        .filter((item) => item.itemType === 'unit')
        .map((item) => item.itemId),
    );
    return { id, name, parentId, unitIds };
  });
}

export async function createUnitFolder(name: string): Promise<void> {
  await send(FOLDERS_URL, 'POST', { name });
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
  unitIds: readonly string[],
): Promise<IAddToFolderResult> {
  return send<IAddToFolderResult>(`${folderUrl(folderId)}/items`, 'POST', {
    items: unitIds.map((itemId) => ({ itemId, itemType: 'unit' })),
  });
}

/** The route removes one item per request; returns how many were not removed. */
export async function removeUnitsFromFolder(
  folderId: string,
  unitIds: readonly string[],
): Promise<number> {
  const removed = await mapWithLimit(unitIds, (itemId) =>
    send(`${folderUrl(folderId)}/items`, 'DELETE', {
      itemId,
      itemType: 'unit',
    }).then(
      () => true,
      () => false,
    ),
  );
  return removed.filter((ok) => !ok).length;
}
