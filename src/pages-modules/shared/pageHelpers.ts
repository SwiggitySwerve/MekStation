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

const SHARED_ITEM_PAGES: Record<ISharedItem['type'], string> = {
  unit: '/units',
  pilot: '/gameplay/pilots',
  force: '/gameplay/forces',
  encounter: '/gameplay/encounters',
  folder: '/folders',
};

export function sharedItemPath(item: ISharedItem): string {
  return `${SHARED_ITEM_PAGES[item.type]}/${item.id}`;
}

export function withoutSharedItem(
  items: readonly ISharedItem[],
  itemId: string,
): ISharedItem[] {
  return items.filter((item) => item.id !== itemId);
}
