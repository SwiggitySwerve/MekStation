/**
 * Pilots API - Purchase / Remove Ability
 *
 * POST   /api/pilots/[id]/purchase-ability  — purchase an SPA
 * DELETE /api/pilots/[id]/purchase-ability  — remove an SPA (creation flow only)
 *
 * `designation` carries the choice the picker confirmed (Weapon Specialist,
 * Range Master and so on).
 *
 * Flaws, origin-only SPAs, SPAs without an XP price and removal are for a
 * pilot still being created.
 * The repository decides that from the stored records
 * (PilotRepository.isInCreation); the body has no say in it.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import {
  pilotHeldBySoloWorkspace,
  SOLO_WORKSPACE_REFUSAL,
} from '@/api-routes/legacySoloWorkspaceGuard';
import { initializeRouteDatabase } from '@/api-routes/routeHelpers.database';
import { rejectUnexpectedMethod } from '@/api-routes/routeHelpers.http';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotService } from '@/services/pilots';
import { type IPilot, IPilotAbilityDesignation } from '@/types/pilot';

interface AbilityRequestBody {
  /** Unified SPA id. */
  spaId?: string;
  /** Designation chosen in the picker. */
  designation?: IPilotAbilityDesignation;
}

type Response = {
  success: boolean;
  error?: string;
  /** The pilot as stored after the change. */
  pilot?: IPilot;
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<Response>,
): Promise<void> {
  const failure = (error: string) => ({ success: false, error });
  if (
    rejectUnexpectedMethod(req, res, ['POST', 'DELETE'], (method) =>
      failure(`Method ${method} Not Allowed`),
    )
  )
    return;
  if (!initializeRouteDatabase(res, undefined, failure)) return;

  const { id } = req.query;
  if (typeof id !== 'string') {
    return res.status(400).json({ success: false, error: 'Invalid pilot ID' });
  }
  // An enrolled workspace's roster pilots belong to its solo route.
  if (pilotHeldBySoloWorkspace(getSQLiteService().getDatabase(), id)) {
    return res
      .status(403)
      .json({ success: false, error: SOLO_WORKSPACE_REFUSAL });
  }

  return handleChange(req, res, id);
}

/**
 * POST buys the ability, which PilotService.purchaseSPA may refuse. DELETE
 * removes one and refunds the recorded XP cost, only while the pilot is still
 * being created.
 */
async function handleChange(
  req: NextApiRequest,
  res: NextApiResponse<Response>,
  pilotId: string,
): Promise<void> {
  const body = req.body as AbilityRequestBody | undefined;
  if (!body?.spaId) {
    return res
      .status(400)
      .json({ success: false, error: 'Missing spaId in request body' });
  }

  const pilotService = getPilotService();
  const removing = req.method === 'DELETE';
  const result = removing
    ? pilotService.removeSPA(pilotId, body.spaId)
    : pilotService.purchaseSPA(pilotId, body.spaId, {
        designation: body.designation,
      });

  if (!result.success) {
    return res.status(400).json({
      success: false,
      error:
        result.error || `Failed to ${removing ? 'remove' : 'purchase'} SPA`,
    });
  }

  return res.status(200).json({
    success: true,
    pilot: pilotService.getPilot(pilotId) ?? undefined,
  });
}
