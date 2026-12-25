import type {
  PermissionLevel,
  ShareableContentType,
  ContentCategory,
  IPermissionGrant,
} from '@/types/vault';

import type {
  IGrantPermissionOptions,
  PermissionService,
} from './PermissionService';
import type { VaultFolderRepository } from './VaultFolderRepository';

import { getContactRepository } from './ContactRepository';

/**
 * Grant a scope to a friend code, under the contact's own name if known.
 * Throws the reason when the service refuses the grant.
 */
async function grantToContact(
  permissionService: PermissionService,
  friendCode: string,
  level: PermissionLevel,
  scope: Pick<
    IGrantPermissionOptions,
    'scopeType' | 'scopeId' | 'scopeCategory'
  >,
): Promise<void> {
  const contact = await getContactRepository().getByFriendCode(friendCode);
  const result = await permissionService.grant({
    granteeId: friendCode,
    granteeName: contact ? contact.nickname || contact.displayName : friendCode,
    ...scope,
    level,
  });
  if (!result.success) throw new Error(result.error);
}

export async function shareFolderWithContact(
  folderRepo: VaultFolderRepository,
  permissionService: PermissionService,
  folderId: string,
  contactFriendCode: string,
  level: PermissionLevel,
): Promise<boolean> {
  await grantToContact(permissionService, contactFriendCode, level, {
    scopeType: 'folder',
    scopeId: folderId,
  });
  await folderRepo.setFolderShared(folderId, true);

  return true;
}

export async function shareItemWithContact(
  permissionService: PermissionService,
  itemId: string,
  itemType: ShareableContentType,
  contactFriendCode: string,
  level: PermissionLevel,
): Promise<boolean> {
  await grantToContact(permissionService, contactFriendCode, level, {
    scopeType: 'item',
    scopeId: `${itemType}:${itemId}`,
  });

  return true;
}

export async function shareCategoryWithContact(
  permissionService: PermissionService,
  category: ContentCategory,
  contactFriendCode: string,
  level: PermissionLevel,
): Promise<boolean> {
  await grantToContact(permissionService, contactFriendCode, level, {
    scopeType: 'category',
    scopeCategory: category,
  });

  return true;
}

export async function unshareFolder(
  folderRepo: VaultFolderRepository,
  permissionService: PermissionService,
  folderId: string,
  contactFriendCode: string,
): Promise<boolean> {
  const permissions =
    await permissionService.getGrantsForGrantee(contactFriendCode);

  for (const perm of permissions) {
    if (perm.scopeType === 'folder' && perm.scopeId === folderId) {
      await permissionService.revoke(perm.id);
    }
  }

  const folderPerms = await permissionService.getGrantsForItem(
    'folder',
    folderId,
  );
  if (folderPerms.length === 0) {
    await folderRepo.setFolderShared(folderId, false);
  }

  return true;
}

export async function getFolderPermissions(
  permissionService: PermissionService,
  folderId: string,
): Promise<
  Array<{
    contactId: string;
    contactName: string;
    level: PermissionLevel;
  }>
> {
  const permissions = await permissionService.getGrantsForItem(
    'folder',
    folderId,
  );

  return permissions.map((p: IPermissionGrant) => ({
    contactId: p.granteeId,
    contactName: p.granteeName || p.granteeId,
    level: p.level,
  }));
}
