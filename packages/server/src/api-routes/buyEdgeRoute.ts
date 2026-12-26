/**
 * Takes the price of one point of healer's Edge from a pilot's record. The
 * points are kept on the campaign roster, so the request says how many the
 * pilot has.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import {
  ALL_EDGE,
  edgeCost,
  MAXIMUM_EDGE,
} from '@/lib/campaign/medical/doctorAbilities';

import { priceTermsSchema, spendPilotXp } from './spendPilotXp';

const schema = z.object({
  edge: z.number().int().nonnegative(),
  campaign: priceTermsSchema,
});

export const buyEdgeRoute = (req: NextApiRequest, res: NextApiResponse): void =>
  spendPilotXp(req, res, {
    what: 'edge',
    schema,
    invalid: 'Invalid Edge request',
    price: ({ edge, campaign }) =>
      edge >= MAXIMUM_EDGE ? ALL_EDGE : edgeCost(campaign),
    failed: 'Failed to buy Edge',
  });
