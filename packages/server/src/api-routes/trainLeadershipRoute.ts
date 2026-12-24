/**
 * Takes the price of a pilot's next Leadership level from their record. The
 * level is kept on the campaign roster, so the request says which level the
 * pilot has; the price is worked out here.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import { leadershipTraining } from '@/lib/campaign/turnover/leadership';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots';

import {
  pilotHeldBySoloWorkspace,
  SOLO_WORKSPACE_REFUSAL,
} from './legacySoloWorkspaceGuard';
import { initializeApiDatabase, rejectUnexpectedMethod } from './routeHelpers';

const requestSchema = z.object({
  level: z.number().int().nonnegative(),
  campaign: z
    .object({
      xpCostMultiplier: z.number().nonnegative().finite().optional(),
      traits: z
        .object({
          slowLearner: z.boolean().optional(),
          fastLearner: z.boolean().optional(),
        })
        .optional(),
    })
    .default({}),
});

export function trainLeadershipRoute(
  req: NextApiRequest,
  res: NextApiResponse,
): void {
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
  const body = requestSchema.safeParse(req.body);
  if (!body.success) return refuse(400, 'Invalid Leadership request');

  const { level, campaign } = body.data;
  const next = leadershipTraining(
    { leadership: level, traits: campaign.traits },
    campaign,
  );
  if (!next) return refuse(400, 'Leadership is as high as it goes');
  const repository = getPilotRepository();
  const spent = repository.spendXp(id, next.cost);
  if (!spent.success)
    return refuse(400, spent.error ?? 'Failed to raise Leadership');
  res.status(200).json({
    success: true,
    level: next.level,
    xpSpent: next.cost,
    xpRemaining: repository.getById(id)?.career?.xp ?? 0,
  });
}
