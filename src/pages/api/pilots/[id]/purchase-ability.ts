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
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotService } from '@/services/pilots';
import { type IPilot, IPilotAbilityDesignation } from '@/types/pilot';

interface PurchaseRequestBody {
  /** Unified SPA id. */
  spaId?: string;
  /** Designation chosen in the picker. */
  designation?: IPilotAbilityDesignation;
}

interface RemoveRequestBody {
  /** SPA id to remove. */
  spaId: string;
}

type Response = {
  success: boolean;
  error?: string;
  spaId?: string;
  xpRemaining?: number;
  /** The pilot as stored after the change. */
  pilot?: IPilot;
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<Response>,
): Promise<void> {
  if (req.method !== 'POST' && req.method !== 'DELETE') {
    res.setHeader('Allow', ['POST', 'DELETE']);
    return res
      .status(405)
      .json({ success: false, error: `Method ${req.method} Not Allowed` });
  }

  try {
    getSQLiteService().initialize();
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Database initialization failed';
    return res.status(500).json({ success: false, error: message });
  }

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

  if (req.method === 'DELETE') {
    return handleRemove(req, res, id);
  }
  return handlePurchase(req, res, id);
}

/**
 * POST handler — PilotService.purchaseSPA decides whether the pilot may have
 * the ability.
 */
async function handlePurchase(
  req: NextApiRequest,
  res: NextApiResponse<Response>,
  pilotId: string,
): Promise<void> {
  const body = req.body as PurchaseRequestBody;
  if (!body.spaId) {
    return res
      .status(400)
      .json({ success: false, error: 'Missing spaId in request body' });
  }

  const pilotService = getPilotService();
  const result = pilotService.purchaseSPA(pilotId, body.spaId, {
    designation: body.designation,
  });

  if (!result.success) {
    return res.status(400).json({
      success: false,
      error: result.error || 'Failed to purchase SPA',
    });
  }

  const updated = pilotService.getPilot(pilotId);
  return res.status(200).json({
    success: true,
    spaId: body.spaId,
    xpRemaining: updated?.career?.xp ?? 0,
    pilot: updated ?? undefined,
  });
}

/**
 * DELETE handler — removes an SPA and refunds the recorded XP cost. Only
 * permitted while the pilot is still being created.
 */
async function handleRemove(
  req: NextApiRequest,
  res: NextApiResponse<Response>,
  pilotId: string,
): Promise<void> {
  const body = req.body as RemoveRequestBody;
  if (!body || !body.spaId) {
    return res
      .status(400)
      .json({ success: false, error: 'Missing spaId in request body' });
  }

  const pilotService = getPilotService();
  const result = pilotService.removeSPA(pilotId, body.spaId);

  if (!result.success) {
    return res.status(400).json({
      success: false,
      error: result.error || 'Failed to remove SPA',
    });
  }

  const updated = pilotService.getPilot(pilotId);
  return res.status(200).json({
    success: true,
    spaId: body.spaId,
    xpRemaining: updated?.career?.xp ?? 0,
    pilot: updated ?? undefined,
  });
}
