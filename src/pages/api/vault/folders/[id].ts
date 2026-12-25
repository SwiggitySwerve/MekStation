/**
 * Vault Folder API - Single Folder Operations
 *
 * GET /api/vault/folders/[id] - Get folder details
 * PATCH /api/vault/folders/[id] - Update folder
 * DELETE /api/vault/folders/[id] - Delete folder
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { IVaultFolder } from '@/types/vault';

import {
  rejectMissingQueryString,
  rejectUnexpectedMethod as rejectFolderMethod,
  sendLoggedApiError,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import {
  getVaultService,
  IFolderWithPermissions,
} from '@/services/vault/VaultService';

// =============================================================================
// Types
// =============================================================================

interface UpdateFolderRequest {
  name?: string;
  description?: string | null;
  parentId?: string | null;
}

interface FolderResponse {
  folder: IVaultFolder | IFolderWithPermissions;
}

interface DeleteResponse {
  success: boolean;
}

// =============================================================================
// Handler
// =============================================================================

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<FolderResponse | DeleteResponse | ApiErrorResponse>,
): Promise<void> {
  const id = rejectMissingQueryString(req, res, 'id', 'Invalid folder ID');
  if (!id) return;
  if (
    rejectFolderMethod(req, res, ['GET', 'PATCH', 'DELETE'], () => ({
      error: 'Method not allowed',
    }))
  )
    return;

  try {
    const vaultService = getVaultService();

    switch (req.method) {
      case 'GET':
        return await handleGet(id, req, res, vaultService);
      case 'PATCH':
        return await handleUpdate(id, req, res, vaultService);
      case 'DELETE':
        return await handleDelete(id, res, vaultService);
    }
  } catch (error) {
    sendLoggedApiError(res, 'Folder API error:', error);
    return;
  }
}

// =============================================================================
// Handlers
// =============================================================================

async function handleGet(
  id: string,
  req: NextApiRequest,
  res: NextApiResponse<FolderResponse | ApiErrorResponse>,
  vaultService: ReturnType<typeof getVaultService>,
) {
  const { includePermissions } = req.query;

  let folder: IVaultFolder | IFolderWithPermissions | null;

  if (includePermissions === 'true') {
    folder = await vaultService.getFolderWithPermissions(id);
  } else {
    folder = await vaultService.getFolder(id);
  }

  if (!folder) {
    return res.status(404).json({ error: 'Folder not found' });
  }

  return res.status(200).json({ folder });
}

async function handleUpdate(
  id: string,
  req: NextApiRequest,
  res: NextApiResponse<FolderResponse | ApiErrorResponse>,
  vaultService: ReturnType<typeof getVaultService>,
) {
  const { name, description, parentId } = req.body as UpdateFolderRequest;

  // Check folder exists
  const existingFolder = await vaultService.getFolder(id);
  if (!existingFolder) {
    return res.status(404).json({ error: 'Folder not found' });
  }

  // Refusals come before the first write: the name is checked here, and the
  // move, which can be refused, is made before the name and description.
  if (name !== undefined) {
    if (typeof name !== 'string' || name.trim().length === 0) {
      return res.status(400).json({ error: 'Folder name cannot be empty' });
    }
    if (name.length > 100) {
      return res
        .status(400)
        .json({ error: 'Folder name cannot exceed 100 characters' });
    }
  }

  // Update parent if provided
  if (parentId !== undefined) {
    // Validate parent exists if not null
    if (parentId !== null) {
      const parent = await vaultService.getFolder(parentId);
      if (!parent) {
        return res.status(400).json({ error: 'Parent folder not found' });
      }
    }
    const moved = await vaultService.moveFolder(id, parentId);
    if (!moved) {
      return res
        .status(400)
        .json({ error: 'Cannot move folder (circular reference detected)' });
    }
  }

  if (name !== undefined) {
    await vaultService.renameFolder(id, name.trim());
  }

  // Update description if provided
  if (description !== undefined) {
    await vaultService.setFolderDescription(id, description);
  }

  // Return updated folder
  const folder = await vaultService.getFolder(id);
  return res.status(200).json({ folder: folder! });
}

async function handleDelete(
  id: string,
  res: NextApiResponse<DeleteResponse | ApiErrorResponse>,
  vaultService: ReturnType<typeof getVaultService>,
) {
  const folder = await vaultService.getFolder(id);
  if (!folder) {
    return res.status(404).json({ error: 'Folder not found' });
  }

  const deleted = await vaultService.deleteFolder(id);
  if (!deleted) {
    return res.status(500).json({ error: 'Failed to delete folder' });
  }

  return res.status(200).json({ success: true });
}
