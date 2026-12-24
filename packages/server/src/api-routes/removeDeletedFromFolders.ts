import type { ShareableContentType } from '@/types/vault';

import { getVaultService } from '@/services/vault/VaultService';
import { logger } from '@/utils/logger';

/**
 * Takes a deleted design, pilot or force out of every folder. A failure is only
 * logged: the item is already gone, so the deletion still succeeded.
 */
export async function removeDeletedFromFolders(
  id: string,
  itemType: ShareableContentType,
): Promise<void> {
  try {
    await getVaultService().removeItemFromAllFolders(id, itemType);
  } catch (error) {
    logger.error(
      `Deleted ${itemType} ${id} is still listed in a folder:`,
      error,
    );
  }
}
