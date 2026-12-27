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
import { getPilotService } from '@/services/pilots';
import { buyOnce, purchaseIdSchema } from '@/services/pilots/pilotPurchase';

import { openPilotPurchase, xpTermsSchema } from './spendPilotXp';

const requestSchema = z.object({
  purchaseId: purchaseIdSchema,
  campaign: xpTermsSchema
    .extend({
      trainingCostsMoney: z.boolean().optional(),
      trainingCostMultiplier: z.number().nonnegative().finite().optional(),
    })
    .optional(),
});

export function improveSkillRoute(
  skill: 'gunnery' | 'piloting',
): NextApiHandler {
  const name = skill === 'gunnery' ? 'Gunnery' : 'Piloting';
  return async (req, res) => {
    const opened = openPilotPurchase(req, res);
    if (!opened) return;
    const { id, refuse } = opened;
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
      const { cost } = service.canImprove(skill, pilot, terms);
      const result = service.improve(skill, id, terms);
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
