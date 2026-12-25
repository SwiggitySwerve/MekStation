/**
 * Forces API - Individual Force Operations
 *
 * GET /api/forces/[id] - Get a force by ID
 * PATCH /api/forces/[id] - Update a force
 * DELETE /api/forces/[id] - Delete a force
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { IForceOperationResult } from '@/services/forces/ForceRepository.types';
import type { IForce, IUpdateForceRequest } from '@/types/force';

import {
  forceHoldsSoloLink,
  SOLO_WORKSPACE_REFUSAL,
} from '@/api-routes/legacySoloWorkspaceGuard';
import { removeDeletedFromFolders } from '@/api-routes/removeDeletedFromFolders';
import {
  initializeApiDatabase as initForceDb,
  rejectMissingQueryString as readForceId,
  sendCaughtApiError as sendForceError,
  sendOperationFailure as sendForceFailure,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { getForceService } from '@/services/forces/ForceService';
import {
  INVALID_FORCE_STATUS_ERROR,
  parseForceStatus,
} from '@/services/forces/forceStatus';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

const FORCES_ID_TS_FAILED_TO_GET_FORCE_1 = 'Failed to get force';
const FORCES_ID_TS_FAILED_TO_UPDATE_FORCE_2 = 'Failed to update force';
const FORCES_ID_TS_FAILED_TO_DELETE_FORCE_3 = 'Failed to delete force';

// =============================================================================
// Response Types
// =============================================================================

type GetResponse = {
  force: IForce;
};

type UpdateResponse = IForceOperationResult & {
  force?: IForce;
};

type DeleteResponse = IForceOperationResult;

// =============================================================================
// Handler
// =============================================================================

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<
    GetResponse | UpdateResponse | DeleteResponse | ApiErrorResponse
  >,
): Promise<void> {
  if (!initForceDb(res)) return;

  const id = readForceId(req, res, 'id', 'Missing or invalid force ID');
  if (!id) return;

  const forceService = getForceService();

  switch (req.method) {
    case 'GET':
      return handleGet(forceService, id, res);
    case 'PATCH':
      return handlePatch(forceService, id, req, res);
    case 'DELETE':
      return handleDelete(forceService, id, res);
    default:
      res.setHeader('Allow', ['GET', 'PATCH', 'DELETE']);
      return res
        .status(405)
        .json({ error: `Method ${req.method} Not Allowed` });
  }
}

/**
 * GET /api/forces/[id] - Get a force by ID
 */
function handleGet(
  forceService: ReturnType<typeof getForceService>,
  id: string,
  res: NextApiResponse<GetResponse | ApiErrorResponse>,
) {
  try {
    const force = forceService.getForce(id);
    if (!force) {
      return res.status(404).json({ error: 'Force not found' });
    }
    return res.status(200).json({ force });
  } catch (error) {
    sendForceError(res, error, FORCES_ID_TS_FAILED_TO_GET_FORCE_1);
    return;
  }
}

/**
 * PATCH /api/forces/[id] - Update a force
 */
function handlePatch(
  forceService: ReturnType<typeof getForceService>,
  id: string,
  req: NextApiRequest,
  res: NextApiResponse<UpdateResponse | ApiErrorResponse>,
) {
  try {
    // Edits to an enrolled workspace's force belong to its solo route.
    if (forceHoldsSoloLink(getSQLiteService().getDatabase(), id)) {
      return res.status(403).json({ error: SOLO_WORKSPACE_REFUSAL });
    }
    const input: unknown = req.body;
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      return res.status(400).json({ error: 'Invalid force update.' });
    }
    if ('status' in input && parseForceStatus(input.status) === null) {
      return res.status(400).json({ error: INVALID_FORCE_STATUS_ERROR });
    }
    const body = input as IUpdateForceRequest;
    const result = forceService.updateForce(id, body);

    if (result.success) {
      const force = forceService.getForce(id);
      return res.status(200).json({ ...result, force: force || undefined });
    } else {
      sendForceFailure(res, result, FORCES_ID_TS_FAILED_TO_UPDATE_FORCE_2);
      return;
    }
  } catch (error) {
    sendForceError(res, error, FORCES_ID_TS_FAILED_TO_UPDATE_FORCE_2);
    return;
  }
}

/**
 * DELETE /api/forces/[id] - Delete a force
 */
async function handleDelete(
  forceService: ReturnType<typeof getForceService>,
  id: string,
  res: NextApiResponse<DeleteResponse | ApiErrorResponse>,
) {
  try {
    // Deleting the force would drop its protected roster links.
    if (forceHoldsSoloLink(getSQLiteService().getDatabase(), id)) {
      return res.status(403).json({ error: SOLO_WORKSPACE_REFUSAL });
    }
    const result = forceService.deleteForce(id);

    if (result.success) {
      await removeDeletedFromFolders(id, 'force');
      return res.status(200).json(result);
    } else {
      sendForceFailure(res, result, FORCES_ID_TS_FAILED_TO_DELETE_FORCE_3);
      return;
    }
  } catch (error) {
    sendForceError(res, error, FORCES_ID_TS_FAILED_TO_DELETE_FORCE_3);
    return;
  }
}
