/**
 * Takes the price of something kept on the campaign roster from a pilot's
 * record. The request says what is bought; the price is worked out here.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import type { IPilot } from '@/types/pilot';

import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots';

import {
  pilotHeldBySoloWorkspace,
  SOLO_WORKSPACE_REFUSAL,
} from './legacySoloWorkspaceGuard';
import { initializeApiDatabase, rejectUnexpectedMethod } from './routeHelpers';

/** The campaign facts that change a price. */
export const priceTermsSchema = z
  .object({
    xpCostMultiplier: z.number().nonnegative().finite().optional(),
    useTradeSkills: z.boolean().optional(),
    traits: z
      .object({
        slowLearner: z.boolean().optional(),
        fastLearner: z.boolean().optional(),
      })
      .optional(),
  })
  .default({});

export function spendPilotXp<T>(
  req: NextApiRequest,
  res: NextApiResponse,
  sale: {
    readonly schema: z.ZodType<T>;
    readonly invalid: string;
    /** The price in experience, or why it cannot be bought. */
    readonly price: (request: T, pilot: IPilot) => number | string;
    readonly failed: string;
  },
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
  const body = sale.schema.safeParse(req.body);
  if (!body.success) return refuse(400, sale.invalid);

  const repository = getPilotRepository();
  const pilot = repository.getById(id);
  if (!pilot) return refuse(400, sale.failed);
  const price = sale.price(body.data, pilot);
  if (typeof price === 'string') return refuse(400, price);
  const spent = repository.spendXp(id, price);
  if (!spent.success) return refuse(400, spent.error ?? sale.failed);
  const updated = repository.getById(id);
  res.status(200).json({
    success: true,
    xpSpent: price,
    xpRemaining: updated?.career?.xp ?? 0,
    pilot: updated ?? undefined,
  });
}
