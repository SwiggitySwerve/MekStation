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
  type AssignmentRequest,
  saveAssignment,
} from '@/api-routes/forceAssignments';
import {
  assignmentsHoldSoloLink,
  SOLO_WORKSPACE_REFUSAL,
} from '@/api-routes/legacySoloWorkspaceGuard';
import {
  initializeApiDatabase as initAssignmentDb,
  rejectMissingQueryString as readAssignmentId,
  sendCaughtApiError as sendAssignmentError,
  sendOperationFailure as sendAssignmentFailure,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { getForceService } from '@/services/forces/ForceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

const FORCES_ASSIGNMENTS_ID_TS_FAILED_TO_UPDATE_ASSIGNMENT_5 =
  'Failed to update assignment';
const FORCES_ASSIGNMENTS_ID_TS_FAILED_TO_CLEAR_ASSIGNMENT_6 =
  'Failed to clear assignment';

// =============================================================================
// Response Types
// =============================================================================

type OperationResponse = ForceChangeResponse;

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
 * PUT /api/forces/assignments/[id] - Update an assignment
 */
function handlePut(
  forceService: ReturnType<typeof getForceService>,
  assignmentId: string,
  req: NextApiRequest,
  res: NextApiResponse<OperationResponse | ApiErrorResponse>,
) {
  try {
    saveAssignment(forceService, assignmentId, req.body as AssignmentRequest);
    const saved = { success: true, id: assignmentId };
    return res.status(200).json(withChangedForces(saved, [assignmentId]));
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
