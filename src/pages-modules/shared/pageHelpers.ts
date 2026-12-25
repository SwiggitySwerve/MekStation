import type {
  ISharedItem,
  SharedItemsResponse,
} from '@/services/vault/sharedItems';

interface SharedItemsLists {
  readonly sharedWithMe: ISharedItem[];
  readonly mySharedItems: ISharedItem[];
}

export type ViewMode = 'received' | 'shared';

export async function fetchSharedItemsList(): Promise<SharedItemsLists> {
  const response = await fetch('/api/vault/shared');
  if (!response.ok) throw new Error('Failed to fetch shared items');
  const data = (await response.json()) as SharedItemsResponse;
  return {
    sharedWithMe: data.sharedWithMe,
    mySharedItems: data.mySharedItems,
  };
}

export async function requestVaultSync(): Promise<void> {
  await fetch('/api/vault/sync', { method: 'POST' });
}

export async function revokeSharedItem(
  itemId: string,
  viewMode: ViewMode,
): Promise<void> {
  const scope = viewMode === 'received' ? 'received' : 'mine';
  const response = await fetch(`/api/vault/shared/${scope}/${itemId}`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error('Failed to revoke sharing');
}

/** Where each kind of shared item is shown. Folders have no page of their own. */
const SHARED_ITEM_PAGES: Record<ISharedItem['type'], string | null> = {
  unit: '/units',
  pilot: '/gameplay/pilots',
  force: '/gameplay/forces',
  encounter: '/gameplay/encounters',
  folder: null,
};

/** The page of a shared item, or null when it has none. */
export function sharedItemPath(item: ISharedItem): string | null {
  const page = SHARED_ITEM_PAGES[item.type];
  return page && `${page}/${item.id}`;
}

export function withoutSharedItem(
  items: readonly ISharedItem[],
  itemId: string,
): ISharedItem[] {
  return items.filter((item) => item.id !== itemId);
}
