/**
 * Unit Revert API - Revert to Previous Version
 *
 * POST /api/units/custom/:id/revert/:version - Revert a unit to a previous
 *   version; an optional `baseVersion`, the current version the caller was
 *   showing, makes it answer 409 when the unit moved on, as a save does
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import {
  initializeApiDatabase,
  rejectUnexpectedMethod,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { customUnitConflictBody } from '@/services/units/customUnitCas';
import { getVersionRepository } from '@/services/units/VersionRepository';
import { IUnitOperationResult } from '@/types/persistence/UnitPersistence';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';

/**
 * Request body type
 */
interface RevertRequestBody {
  notes?: string;
  baseVersion?: number;
}

/**
 * Response types
 */
type RevertResponse = IUnitOperationResult;

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<RevertResponse | ApiErrorResponse>,
): Promise<void> {
  if (!initializeApiDatabase(res)) return;

  if (rejectUnexpectedMethod(req, res, ['POST'])) return;

  const { id, version } = req.query;

  if (!id || typeof id !== 'string') {
    return res.status(400).json({ error: 'Missing unit ID' });
  }

  if (!version || typeof version !== 'string') {
    return res.status(400).json({ error: 'Missing version number' });
  }

  const versionNum = Number(version);
  if (!/^\d+$/.test(version) || !isSavedDesignVersion(versionNum)) {
    return res.status(400).json({ error: 'Invalid version number' });
  }

  const body = req.body as RevertRequestBody | undefined;
  const versionRepository = getVersionRepository();

  try {
    const result = versionRepository.revert(
      id,
      versionNum,
      body?.notes,
      body?.baseVersion,
    );

    if (result.success) {
      return res.status(200).json(result);
    } else {
      const conflict = customUnitConflictBody(result);
      if (conflict) return res.status(409).json(conflict);
      const statusCode =
        result.error.errorCode === 'READ_ONLY'
          ? 403
          : result.error.errorCode === 'NOT_FOUND' ||
              result.error.errorCode === 'VERSION_NOT_FOUND'
            ? 404
            : 400;
      return res.status(statusCode).json(result);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to revert';
    return res.status(500).json({ error: message });
  }
}
