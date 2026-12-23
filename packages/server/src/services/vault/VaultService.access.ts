import type { PermissionService } from '@/services/vault/PermissionService';
import type { VaultFolderRepository } from '@/services/vault/VaultFolderRepository';
import type {
  PermissionLevel,
  ShareableContentType,
  ContentCategory,
} from '@/types/vault';

export interface ISharedContent {
  fromContact: {
    id: string;
    friendCode: string;
    displayName: string;
  };
  level: PermissionLevel;
  scopeType: 'item' | 'folder' | 'category' | 'all';
  scopeId: string | null;
  category: ContentCategory | null;
}

export async function canAccessFolder(
  permissionService: PermissionService,
  folderId: string,
  friendCode: string,
): Promise<PermissionLevel | null> {
  const result = await permissionService.check(friendCode, 'folder', folderId);
  return result.level;
}

export async function canAccessItem(
  folderRepo: VaultFolderRepository,
  permissionService: PermissionService,
  itemId: string,
  itemType: ShareableContentType,
  friendCode: string,
): Promise<PermissionLevel | null> {
  const itemResult = await permissionService.check(
    friendCode,
    'item',
    `${itemType}:${itemId}`,
  );
  if (itemResult.level) return itemResult.level;

  const folders = await folderRepo.getItemFolders(itemId, itemType);
  for (const folder of folders) {
    const folderLevel = await canAccessFolder(
      permissionService,
      folder.id,
      friendCode,
    );
    if (folderLevel) return folderLevel;
  }

  const categoryMap: Record<ShareableContentType, ContentCategory> = {
    unit: 'units',
    pilot: 'pilots',
    force: 'forces',
    encounter: 'encounters',
  };

  const categoryResult = await permissionService.check(
    friendCode,
    'category',
    null,
    categoryMap[itemType],
  );
  return categoryResult.level;
}

export async function getSharedWithMe(
  permissionService: PermissionService,
  myFriendCode: string,
): Promise<ISharedContent[]> {
  const permissions = await permissionService.getGrantsForGrantee(myFriendCode);

  const result: ISharedContent[] = [];

  for (const perm of permissions) {
    if (perm.granteeId === 'public') continue;

    result.push({
      fromContact: {
        id: 'owner',
        friendCode: 'OWNER',
        displayName: 'Vault Owner',
      },
      level: perm.level,
      scopeType: perm.scopeType,
      scopeId: perm.scopeId,
      category: perm.scopeCategory,
    });
  }

  return result;
}
