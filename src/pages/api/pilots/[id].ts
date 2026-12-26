/**
 * Pilots API - Single Pilot Operations
 *
 * GET /api/pilots/[id] - Get a pilot by ID
 * PUT /api/pilots/[id] - Update a pilot; awards and battle records are added to
 *   those they have, never replaced. With `campaign`, for that campaign:
 *   409 with its version to a page from before its last battle correction
 * DELETE /api/pilots/[id] - Delete a pilot
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { IPilot, IPilotWithHistory } from '@/types/pilot';

import {
  pilotHeldBySoloWorkspace,
  SOLO_WORKSPACE_REFUSAL,
} from '@/api-routes/legacySoloWorkspaceGuard';
import { removeDeletedFromFolders } from '@/api-routes/removeDeletedFromFolders';
import {
  initializeApiDatabase as initPilotDb,
  rejectMissingQueryString as readPilotId,
  sendCaughtApiError as sendPilotError,
  sendOperationFailure as sendPilotFailure,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { pilotWriteCampaignSchema } from '@/lib/campaign/personnel/campaignPilotRecords';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotService, IPilotOperationResult } from '@/services/pilots';
import { updatePilotAddingRecords } from '@/services/pilots/addPilotRecords';
import {
  type IOutdatedPage,
  writeForCampaign,
} from '@/services/pilots/campaignPilotRecords';
import {
  INVALID_PILOT_STATUS_ERROR,
  parsePilotStatus,
} from '@/services/pilots/pilotStatus';

const PILOTS_ID_TS_FAILED_TO_GET_PILOT_1 = 'Failed to get pilot';
const PILOTS_ID_TS_FAILED_TO_UPDATE_PILOT_2 = 'Failed to update pilot';
const PILOTS_ID_TS_FAILED_TO_DELETE_PILOT_3 = 'Failed to delete pilot';

// =============================================================================
// Response Types
// =============================================================================

type GetResponse = {
  pilot: IPilotWithHistory;
};

type UpdateResponse = IPilotOperationResult & {
  pilot?: IPilot;
};

type DeleteResponse = IPilotOperationResult;

// =============================================================================
// Handler
// =============================================================================

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<
    | GetResponse
    | UpdateResponse
    | DeleteResponse
    | IOutdatedPage
    | ApiErrorResponse
  >,
): Promise<void> {
  if (!initPilotDb(res)) return;

  const id = readPilotId(req, res, 'id', 'Invalid pilot ID');
  if (!id) return;

  const pilotService = getPilotService();

  switch (req.method) {
    case 'GET':
      return handleGet(pilotService, id, res);
    case 'PUT':
      return handlePut(pilotService, id, req, res);
    case 'DELETE':
      return handleDelete(pilotService, id, res);
    default:
      res.setHeader('Allow', ['GET', 'PUT', 'DELETE']);
      return res
        .status(405)
        .json({ error: `Method ${req.method} Not Allowed` });
  }
}

/**
 * GET /api/pilots/[id] - Get a pilot by ID
 */
function handleGet(
  pilotService: ReturnType<typeof getPilotService>,
  id: string,
  res: NextApiResponse<GetResponse | ApiErrorResponse>,
) {
  try {
    const pilot = pilotService.getPilot(id);

    if (!pilot) {
      return res.status(404).json({ error: `Pilot ${id} not found` });
    }

    return res.status(200).json({ pilot });
  } catch (error) {
    sendPilotError(res, error, PILOTS_ID_TS_FAILED_TO_GET_PILOT_1);
    return;
  }
}

/**
 * PUT /api/pilots/[id] - Update a pilot
 */
function handlePut(
  pilotService: ReturnType<typeof getPilotService>,
  id: string,
  req: NextApiRequest,
  res: NextApiResponse<UpdateResponse | IOutdatedPage | ApiErrorResponse>,
) {
  try {
    const db = getSQLiteService().getDatabase();
    // An enrolled workspace's roster pilots belong to its solo route.
    if (pilotHeldBySoloWorkspace(db, id)) {
      return res.status(403).json({ error: SOLO_WORKSPACE_REFUSAL });
    }
    const input: unknown = req.body;
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      return res.status(400).json({ error: 'Invalid pilot update.' });
    }
    if ('status' in input && parsePilotStatus(input.status) === null) {
      return res.status(400).json({ error: INVALID_PILOT_STATUS_ERROR });
    }
    const { campaign: sentFor, ...body } = input as Partial<IPilot> & {
      readonly campaign?: unknown;
    };
    const campaign = pilotWriteCampaignSchema.optional().safeParse(sentFor);
    if (!campaign.success) {
      return res.status(400).json({ error: 'Invalid pilot update.' });
    }

    // Don't allow changing ID, type, or createdAt - extract only mutable fields
    const { id: _id, type: _type, createdAt: _createdAt, ...updates } = body;

    const update = () => updatePilotAddingRecords(id, updates);
    const result = campaign.data
      ? writeForCampaign(db, campaign.data, update)
      : update();

    if ('version' in result) {
      return res.status(409).json(result);
    } else if (result.success) {
      const pilot = pilotService.getPilot(id);
      return res.status(200).json({ ...result, pilot: pilot || undefined });
    } else {
      sendPilotFailure(res, result, PILOTS_ID_TS_FAILED_TO_UPDATE_PILOT_2);
      return;
    }
  } catch (error) {
    sendPilotError(res, error, PILOTS_ID_TS_FAILED_TO_UPDATE_PILOT_2);
    return;
  }
}

/**
 * DELETE /api/pilots/[id] - Delete a pilot
 */
async function handleDelete(
  pilotService: ReturnType<typeof getPilotService>,
  id: string,
  res: NextApiResponse<DeleteResponse | ApiErrorResponse>,
) {
  try {
    if (pilotHeldBySoloWorkspace(getSQLiteService().getDatabase(), id)) {
      return res.status(403).json({ error: SOLO_WORKSPACE_REFUSAL });
    }
    const result = pilotService.deletePilot(id);

    if (result.success) {
      await removeDeletedFromFolders(id, 'pilot');
      return res.status(200).json(result);
    } else {
      return res.status(404).json({
        success: false,
        error: result.error || 'Failed to delete pilot',
        errorCode: result.errorCode,
      });
    }
  } catch (error) {
    sendPilotError(res, error, PILOTS_ID_TS_FAILED_TO_DELETE_PILOT_3);
    return;
  }
}
