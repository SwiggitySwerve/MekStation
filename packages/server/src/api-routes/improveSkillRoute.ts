/**
 * The body of the two skill upgrade routes. The service owns the price and
 * takes the experience; `campaign` in the request asks for the price of a
 * campaign the pilot serves in instead of the general one. A step that costs
 * C-bills is no matter for this route: the save that pays for it takes the
 * experience (`trainSavedPilots`).
 */

import type { NextApiHandler } from 'next';

import { z } from 'zod';

import { skillTrainingPrice } from '@/lib/campaign/progression/skillTrainingCost';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotService } from '@/services/pilots';
import { buyOnce, purchaseIdSchema } from '@/services/pilots/pilotPurchase';

import {
  pilotHeldBySoloWorkspace,
  SOLO_WORKSPACE_REFUSAL,
} from './legacySoloWorkspaceGuard';
import { initializeApiDatabase, rejectUnexpectedMethod } from './routeHelpers';

const requestSchema = z.object({
  purchaseId: purchaseIdSchema,
  campaign: z
    .object({
      xpCostMultiplier: z.number().nonnegative().finite().optional(),
      trainingCostsMoney: z.boolean().optional(),
      trainingCostMultiplier: z.number().nonnegative().finite().optional(),
      traits: z
        .object({
          slowLearner: z.boolean().optional(),
          fastLearner: z.boolean().optional(),
        })
        .optional(),
    })
    .optional(),
});

export function improveSkillRoute(
  skill: 'gunnery' | 'piloting',
): NextApiHandler {
  const name = skill === 'gunnery' ? 'Gunnery' : 'Piloting';
  return async (req, res) => {
    const refuse = (status: number, error: string): void =>
      res.status(status).json({ success: false, error });
    const failure = (error?: string) => ({ success: false, error });
    if (
      rejectUnexpectedMethod(req, res, ['POST'], (method) =>
        failure(`Method ${method} Not Allowed`),
      ) ||
      !initializeApiDatabase(res, failure)
    )
      return;

    const { id } = req.query;
    if (typeof id !== 'string') return refuse(400, 'Invalid pilot ID');
    if (pilotHeldBySoloWorkspace(getSQLiteService().getDatabase(), id))
      return refuse(403, SOLO_WORKSPACE_REFUSAL);
    // A request without a JSON body asks for the general price.
    const body = requestSchema.safeParse(req.body || {});
    if (!body.success) return refuse(400, 'Invalid campaign terms');
    const { purchaseId, campaign: terms } = body.data;

    const service = getPilotService();
    const refused = (status: number, error: string) =>
      ({ success: false, status, error }) as const;
    const asked = { what: skill, ...(terms && { campaign: terms }) };
    const bought = buyOnce(id, purchaseId, asked, () => {
      const pilot = service.getPilot(id);
      if (!pilot) return refused(404, `Pilot ${id} not found`);
      if (skillTrainingPrice(skill, pilot.skills[skill], terms ?? {}) > 0)
        return refused(400, 'This training costs C-bills. Pay for it first.');
      const { cost } =
        skill === 'gunnery'
          ? service.canImproveGunnery(pilot, terms)
          : service.canImprovePiloting(pilot, terms);
      const result =
        skill === 'gunnery'
          ? service.improveGunnery(id, terms)
          : service.improvePiloting(id, terms);
      return result.success
        ? { success: true, xpSpent: cost ?? 0 }
        : refused(400, result.error || `Failed to improve ${skill}`);
    });
    if (!bought.success) return refuse(bought.status, bought.error);
    const updated = service.getPilot(id);
    res.status(200).json({
      success: true,
      [`new${name}`]: updated?.skills[skill],
      xpSpent: bought.xpSpent,
      xpRemaining: updated?.career?.xp ?? 0,
      pilot: updated ?? undefined,
    });
  };
}
