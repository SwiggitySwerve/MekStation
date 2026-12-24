/**
 * Custom Unit API - Single Unit Operations
 *
 * GET /api/units/custom/:id - Get a custom unit by ID
 * PUT /api/units/custom/:id - Update a custom unit; an optional `baseVersion`
 *   makes it a compare-and-swap that answers 409 when the unit moved on
 * DELETE /api/units/custom/:id - Delete a custom unit and take it out of every
 *   folder
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import {
  initializeApiDatabase as initCustomUnitDb,
  rejectMissingQueryString as readCustomUnitId,
  sendCaughtApiError as sendCustomUnitError,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { getVaultService } from '@/services/vault/VaultService';
import {
  ICustomUnitRecord,
  IUpdateUnitRequest,
  IUnitOperationResult,
  UnitErrorCode,
} from '@/types/persistence/UnitPersistence';
import { logger } from '@/utils/logger';

/**
 * Response types
 */
type GetResponse = ICustomUnitRecord & { parsedData: Record<string, unknown> };

type UpdateResponse = IUnitOperationResult;

/** 409 body: the operation result plus the campaign-style conflict fields. */
type UpdateConflictResponse = IUnitOperationResult & {
  readonly kind: 'conflict';
  readonly currentVersion: number;
};

type DeleteResponse = IUnitOperationResult;

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<
    GetResponse | UpdateResponse | DeleteResponse | ApiErrorResponse
  >,
): Promise<void> {
  if (!initCustomUnitDb(res)) return;

  const unitRepository = getUnitRepository();
  const id = readCustomUnitId(req, res, 'id', 'Missing unit ID');
  if (!id) return;

  switch (req.method) {
    case 'GET':
      return handleGet(unitRepository, id, res);
    case 'PUT':
      return handlePut(unitRepository, id, req, res);
    case 'DELETE':
      return handleDelete(unitRepository, id, res);
    default:
      res.setHeader('Allow', ['GET', 'PUT', 'DELETE']);
      return res
        .status(405)
        .json({ error: `Method ${req.method} Not Allowed` });
  }
}

/**
 * GET /api/units/custom/:id - Get a custom unit by ID
 */
function handleGet(
  unitRepository: ReturnType<typeof getUnitRepository>,
  id: string,
  res: NextApiResponse<GetResponse | ApiErrorResponse>,
) {
  try {
    const unit = unitRepository.getById(id);

    if (!unit) {
      return res.status(404).json({ error: `Unit "${id}" not found` });
    }

    // Parse the JSON data for client convenience
    const parsedData = JSON.parse(unit.data) as Record<string, unknown>;

    return res.status(200).json({
      ...unit,
      parsedData,
    });
  } catch (error) {
    sendCustomUnitError(res, error, 'Failed to get unit');
    return;
  }
}

function updateFailureStatus(errorCode: UnitErrorCode | undefined): number {
  switch (errorCode) {
    case UnitErrorCode.READ_ONLY:
      return 403;
    case UnitErrorCode.NOT_FOUND:
      return 404;
    case UnitErrorCode.VERSION_CONFLICT:
      return 409;
    default:
      return 400;
  }
}

/**
 * PUT /api/units/custom/:id - Update a custom unit (saves new version)
 */
function handlePut(
  unitRepository: ReturnType<typeof getUnitRepository>,
  id: string,
  req: NextApiRequest,
  res: NextApiResponse<
    UpdateResponse | UpdateConflictResponse | ApiErrorResponse
  >,
) {
  try {
    const body = req.body as IUpdateUnitRequest;

    // Validate required fields
    if (!body.data) {
      return res.status(400).json({
        error: 'Missing required field: data',
      });
    }

    const result = unitRepository.update(id, body);

    if (result.success) {
      return res.status(200).json(result);
    }
    const { currentVersion } = result.error;
    if (
      result.error.errorCode === UnitErrorCode.VERSION_CONFLICT &&
      currentVersion !== undefined
    ) {
      return res
        .status(409)
        .json({ ...result, kind: 'conflict', currentVersion });
    }
    return res.status(updateFailureStatus(result.error.errorCode)).json(result);
  } catch (error) {
    sendCustomUnitError(res, error, 'Failed to update unit');
    return;
  }
}

/**
 * DELETE /api/units/custom/:id - Delete a custom unit
 */
async function handleDelete(
  unitRepository: ReturnType<typeof getUnitRepository>,
  id: string,
  res: NextApiResponse<DeleteResponse | ApiErrorResponse>,
) {
  try {
    const result = unitRepository.delete(id);

    if (result.success) {
      await removeFromFolders(id);
      return res.status(200).json(result);
    } else {
      return res.status(400).json(result);
    }
  } catch (error) {
    sendCustomUnitError(res, error, 'Failed to delete unit');
    return;
  }
}

/**
 * Takes a deleted design out of every folder. A failure is only logged: the
 * design is already gone, so the deletion still succeeded.
 */
async function removeFromFolders(id: string): Promise<void> {
  try {
    await getVaultService().removeItemFromAllFolders(id, 'unit');
  } catch (error) {
    logger.error(`Deleted unit ${id} is still listed in a folder:`, error);
  }
}
