/**
 * Takes the price of something kept on the campaign roster from a pilot's
 * record. The request says what is bought; the price is worked out here.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import type { IPilot } from '@/types/pilot';

import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots';
import { buyOnce, purchaseIdSchema } from '@/services/pilots/pilotPurchase';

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

const purchaseSchema = z.object({ purchaseId: purchaseIdSchema });

export function spendPilotXp<T extends object>(
  req: NextApiRequest,
  res: NextApiResponse,
  sale: {
    /** Tells this sale from the others in the record of purchases. */
    readonly what: string;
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
  const purchase = purchaseSchema.safeParse(req.body);
  if (!body.success || !purchase.success) return refuse(400, sale.invalid);

  const repository = getPilotRepository();
  const refused = (error: string) =>
    ({ success: false, status: 400, error }) as const;
  const bought = buyOnce(
    id,
    purchase.data.purchaseId,
    { what: sale.what, ...body.data },
    () => {
      const pilot = repository.getById(id);
      if (!pilot) return refused(sale.failed);
      const price = sale.price(body.data, pilot);
      if (typeof price === 'string') return refused(price);
      const spent = repository.spendXp(id, price);
      return spent.success
        ? { success: true, xpSpent: price }
        : refused(spent.error ?? sale.failed);
    },
  );
  if (!bought.success) return refuse(bought.status, bought.error);
  const updated = repository.getById(id);
  res.status(200).json({
    success: true,
    xpSpent: bought.xpSpent,
    xpRemaining: updated?.career?.xp ?? 0,
    pilot: updated ?? undefined,
  });
}
