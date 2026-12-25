/**
 * Forces API - Assignment Operations
 *
 * PUT /api/forces/assignments/[id] - Update an assignment (pilot, unit, or both)
 * DELETE /api/forces/assignments/[id] - Clear an assignment
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import {
  withChangedForces,
  type ForceChangeResponse,
} from '@/api-routes/changedForces';
import {
  assignmentsHoldSoloLink,
  forceHoldsSoloLink,
  linksSoloWorkspace,
  SOLO_WORKSPACE_REFUSAL,
} from '@/api-routes/legacySoloWorkspaceGuard';
import {
  initializeApiDatabase as initAssignmentDb,
  rejectMissingQueryString as readAssignmentId,
  sendCaughtApiError as sendAssignmentError,
  sendOperationFailure as sendAssignmentFailure,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getForceService } from '@/services/forces/ForceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { ForcePosition } from '@/types/force';

const FORCES_ASSIGNMENTS_ID_TS_FAILED_TO_ASSIGN_PILOT_AND_UNIT_1 =
  'Failed to assign pilot and unit';
const FORCES_ASSIGNMENTS_ID_TS_FAILED_TO_ASSIGN_PILOT_2 =
  'Failed to assign pilot';
const FORCES_ASSIGNMENTS_ID_TS_FAILED_TO_ASSIGN_UNIT_3 =
  'Failed to assign unit';
const FORCES_ASSIGNMENTS_ID_TS_FAILED_TO_SET_POSITION_4 =
  'Failed to set position';
const FORCES_ASSIGNMENTS_ID_TS_FAILED_TO_UPDATE_ASSIGNMENT_5 =
  'Failed to update assignment';
const FORCES_ASSIGNMENTS_ID_TS_FAILED_TO_CLEAR_ASSIGNMENT_6 =
  'Failed to clear assignment';

// =============================================================================
// Response Types
// =============================================================================

type OperationResponse = ForceChangeResponse;

// =============================================================================
// Request Types
// =============================================================================

interface UpdateAssignmentBody {
  pilotId?: string;
  unitId?: string;
  /** Campaign roster link for `unitId` (T1); ignored without `unitId`. */
  rosterUnitId?: string;
  campaignId?: string;
  position?: ForcePosition;
}

// =============================================================================
// Handler
// =============================================================================

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<OperationResponse | ApiErrorResponse>,
): Promise<void> {
  if (!initAssignmentDb(res)) return;

  const id = readAssignmentId(
    req,
    res,
    'id',
    'Missing or invalid assignment ID',
  );
  if (!id) return;

  const forceService = getForceService();

  switch (req.method) {
    case 'PUT':
      return handlePut(forceService, id, req, res);
    case 'DELETE':
      return handleDelete(forceService, id, res);
    default:
      res.setHeader('Allow', ['PUT', 'DELETE']);
      return res
        .status(405)
        .json({ error: `Method ${req.method} Not Allowed` });
  }
}

/**
 * Older force requests may carry a roster link without its campaign.
 */
function rosterUnitIdArg(
  body: UpdateAssignmentBody,
): [] | [string] | [string, string] {
  if (typeof body.rosterUnitId !== 'string' || !body.rosterUnitId) return [];
  return body.campaignId
    ? [body.rosterUnitId, body.campaignId]
    : [body.rosterUnitId];
}

/**
 * PUT /api/forces/assignments/[id] - Update an assignment
 */
function handlePut(
  forceService: ReturnType<typeof getForceService>,
  assignmentId: string,
  req: NextApiRequest,
  res: NextApiResponse<OperationResponse | ApiErrorResponse>,
) {
  try {
    const body = req.body as UpdateAssignmentBody;
    if (
      body.campaignId !== undefined &&
      (typeof body.campaignId !== 'string' ||
        !body.campaignId.trim() ||
        typeof body.rosterUnitId !== 'string' ||
        !body.rosterUnitId.trim())
    ) {
      return res.status(400).json({
        error:
          'A campaign assignment requires both campaign and roster unit IDs.',
      });
    }
    // An enrolled workspace's roster links belong to its solo route.
    const db = getSQLiteService().getDatabase();
    if (
      linksSoloWorkspace(db, body.campaignId) ||
      assignmentsHoldSoloLink(db, [assignmentId])
    ) {
      return res.status(403).json({ error: SOLO_WORKSPACE_REFUSAL });
    }
    // A new lead also changes the old one, which may be any slot of the force.
    if (body.position === ForcePosition.Lead) {
      const force = getForceRepository().getForceByAssignmentId(assignmentId);
      if (force && forceHoldsSoloLink(db, force.id)) {
        return res.status(403).json({ error: SOLO_WORKSPACE_REFUSAL });
      }
    }

    // Handle pilot and unit assignment together
    if (body.pilotId !== undefined && body.unitId !== undefined) {
      const result = forceService.assignPilotAndUnit(
        assignmentId,
        body.pilotId,
        body.unitId,
        ...rosterUnitIdArg(body),
      );
      if (result.success) {
        return res.status(200).json(withChangedForces(result, [assignmentId]));
      } else {
        sendAssignmentFailure(
          res,
          result,
          FORCES_ASSIGNMENTS_ID_TS_FAILED_TO_ASSIGN_PILOT_AND_UNIT_1,
        );
        return;
      }
    }

    // Handle pilot assignment only
    if (body.pilotId !== undefined) {
      const result = forceService.assignPilot(assignmentId, body.pilotId);
      if (result.success) {
        return res.status(200).json(withChangedForces(result, [assignmentId]));
      } else {
        sendAssignmentFailure(
          res,
          result,
          FORCES_ASSIGNMENTS_ID_TS_FAILED_TO_ASSIGN_PILOT_2,
        );
        return;
      }
    }

    // Handle unit assignment only
    if (body.unitId !== undefined) {
      const result = forceService.assignUnit(
        assignmentId,
        body.unitId,
        ...rosterUnitIdArg(body),
      );
      if (result.success) {
        return res.status(200).json(withChangedForces(result, [assignmentId]));
      } else {
        sendAssignmentFailure(
          res,
          result,
          FORCES_ASSIGNMENTS_ID_TS_FAILED_TO_ASSIGN_UNIT_3,
        );
        return;
      }
    }

    // Handle position update
    if (body.position !== undefined) {
      const result = forceService.setAssignmentPosition(
        assignmentId,
        body.position,
      );
      if (result.success) {
        return res.status(200).json(withChangedForces(result, [assignmentId]));
      } else {
        sendAssignmentFailure(
          res,
          result,
          FORCES_ASSIGNMENTS_ID_TS_FAILED_TO_SET_POSITION_4,
        );
        return;
      }
    }

    return res.status(400).json({
      error: 'No update provided. Expected pilotId, unitId, or position',
    });
  } catch (error) {
    sendAssignmentError(
      res,
      error,
      FORCES_ASSIGNMENTS_ID_TS_FAILED_TO_UPDATE_ASSIGNMENT_5,
    );
    return;
  }
}

/**
 * DELETE /api/forces/assignments/[id] - Clear an assignment
 */
function handleDelete(
  forceService: ReturnType<typeof getForceService>,
  assignmentId: string,
  res: NextApiResponse<OperationResponse | ApiErrorResponse>,
) {
  try {
    const db = getSQLiteService().getDatabase();
    if (assignmentsHoldSoloLink(db, [assignmentId])) {
      return res.status(403).json({ error: SOLO_WORKSPACE_REFUSAL });
    }
    const result = forceService.clearAssignment(assignmentId);

    if (result.success) {
      return res.status(200).json(withChangedForces(result, [assignmentId]));
    } else {
      sendAssignmentFailure(
        res,
        result,
        FORCES_ASSIGNMENTS_ID_TS_FAILED_TO_CLEAR_ASSIGNMENT_6,
      );
      return;
    }
  } catch (error) {
    sendAssignmentError(
      res,
      error,
      FORCES_ASSIGNMENTS_ID_TS_FAILED_TO_CLEAR_ASSIGNMENT_6,
    );
    return;
  }
}
