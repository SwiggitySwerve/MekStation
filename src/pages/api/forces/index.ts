/**
 * Forces API - List and Create
 *
 * GET /api/forces - List all forces
 * POST /api/forces - Create a new force, with `units` in its slots: all of it
 *   or, when a unit is refused, nothing
 * DELETE /api/forces - Take back the `provisional` encounters, forces and
 *   pilots `ids` of a page whose work failed, as far as they are unchanged and
 *   unused
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { IForceOperationResult } from '@/services/forces/ForceRepository.types';
import type { IForce, ICreateForceRequest } from '@/types/force';

import { createForceWithUnits } from '@/api-routes/forceAssignments';
import {
  initializeApiDatabase,
  sendCaughtApiError,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { discardProvisional } from '@/services/encounter/provisionalRecords';
import { getForceService } from '@/services/forces/ForceService';
import { isNewRecordId } from '@/utils/uuid';

// =============================================================================
// Response Types
// =============================================================================

type ListResponse = {
  forces: readonly IForce[];
  count: number;
};

type CreateResponse = IForceOperationResult & {
  force?: IForce;
};

type DiscardResponse = { success: true };

// =============================================================================
// Handler
// =============================================================================

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<
    ListResponse | CreateResponse | DiscardResponse | ApiErrorResponse
  >,
): Promise<void> {
  if (!initializeApiDatabase(res)) return;

  const forceService = getForceService();

  switch (req.method) {
    case 'GET':
      return handleGet(forceService, res);
    case 'POST':
      return handlePost(forceService, req, res);
    case 'DELETE':
      return handleDiscard(req, res);
    default:
      res.setHeader('Allow', ['GET', 'POST', 'DELETE']);
      return res
        .status(405)
        .json({ error: `Method ${req.method} Not Allowed` });
  }
}

/**
 * GET /api/forces - List all forces
 */
function handleGet(
  forceService: ReturnType<typeof getForceService>,
  res: NextApiResponse<ListResponse | ApiErrorResponse>,
) {
  try {
    const forces = forceService.getAllForces();
    return res.status(200).json({
      forces,
      count: forces.length,
    });
  } catch (error) {
    sendCaughtApiError(res, error, 'Failed to list forces');
    return;
  }
}

/**
 * POST /api/forces - Create a new force
 */
function handlePost(
  forceService: ReturnType<typeof getForceService>,
  req: NextApiRequest,
  res: NextApiResponse<CreateResponse | ApiErrorResponse>,
) {
  try {
    const body = req.body as ICreateForceRequest & { units?: unknown };

    if (!body.name) {
      return res.status(400).json({ error: 'Missing required field: name' });
    }

    if (!body.forceType) {
      return res
        .status(400)
        .json({ error: 'Missing required field: forceType' });
    }

    if (body.id !== undefined && !isNewRecordId('force', body.id)) {
      return res.status(400).json({ error: 'Invalid force id' });
    }

    const { units = [] } = body;
    if (!Array.isArray(units) || units.includes(null)) {
      return res.status(400).json({ error: 'Invalid list of units' });
    }
    const force = createForceWithUnits(forceService, body, units);
    return res.status(201).json({ success: true, id: force.id, force });
  } catch (error) {
    sendCaughtApiError(res, error, 'Failed to create force');
    return;
  }
}

/**
 * DELETE /api/forces - Take back what a failed launch stored
 */
function handleDiscard(
  req: NextApiRequest,
  res: NextApiResponse<DiscardResponse | ApiErrorResponse>,
) {
  try {
    const { ids } = (req.body ?? {}) as { readonly ids?: unknown };
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
      return res.status(400).json({ error: 'Invalid list of ids' });
    }
    discardProvisional(ids);
    return res.status(200).json({ success: true });
  } catch (error) {
    sendCaughtApiError(res, error, 'Failed to discard unused records');
    return;
  }
}
