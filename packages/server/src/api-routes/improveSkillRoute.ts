/**
 * The body of the two skill upgrade routes. The service owns the price and
 * takes the experience; `campaign` in the request asks for the price of a
 * campaign the pilot serves in instead of the general one.
 */

import type { NextApiHandler } from 'next';

import { z } from 'zod';

import {
  skillTrainingPrice,
  skillTrainingRefusal,
} from '@/lib/campaign/progression/skillTrainingCost';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotService } from '@/services/pilots';

import {
  pilotHeldBySoloWorkspace,
  SOLO_WORKSPACE_REFUSAL,
} from './legacySoloWorkspaceGuard';
import { initializeApiDatabase, rejectUnexpectedMethod } from './routeHelpers';

const requestSchema = z.object({
  campaign: z
    .object({
      xpCostMultiplier: z.number().nonnegative().finite().optional(),
      trainingCostsMoney: z.boolean().optional(),
      trainingCostMultiplier: z.number().nonnegative().finite().optional(),
      funds: z.number().finite().optional(),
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
    const terms = body.data.campaign;

    const service = getPilotService();
    const pilot = service.getPilot(id);
    if (!pilot) return refuse(404, `Pilot ${id} not found`);
    // The campaign's money is held by the caller, which records this charge
    // once the experience is taken.
    const trainingCost = skillTrainingPrice(
      skill,
      pilot.skills[skill],
      terms ?? {},
    );
    const { cost } =
      skill === 'gunnery'
        ? service.canImproveGunnery(pilot, terms)
        : service.canImprovePiloting(pilot, terms);
    const shortOfFunds = skillTrainingRefusal(trainingCost, terms?.funds ?? 0);
    if (shortOfFunds) return refuse(400, shortOfFunds);
    const result =
      skill === 'gunnery'
        ? service.improveGunnery(id, terms)
        : service.improvePiloting(id, terms);
    if (!result.success)
      return refuse(400, result.error || `Failed to improve ${skill}`);
    const updated = service.getPilot(id);
    res.status(200).json({
      success: true,
      [`new${name}`]: updated?.skills[skill],
      xpSpent: cost ?? 0,
      ...(trainingCost > 0 && { trainingCost }),
      xpRemaining: updated?.career?.xp ?? 0,
    });
  };
}
