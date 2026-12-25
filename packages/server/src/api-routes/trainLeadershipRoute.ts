/**
 * Takes the price of a pilot's next Leadership level from their record. The
 * level is kept on the campaign roster, so the request says which level the
 * pilot has.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import { leadershipTraining } from '@/lib/campaign/turnover/leadership';

import { priceTermsSchema, spendPilotXp } from './spendPilotXp';

const schema = z.object({
  level: z.number().int().nonnegative(),
  campaign: priceTermsSchema,
});

export const trainLeadershipRoute = (
  req: NextApiRequest,
  res: NextApiResponse,
): void =>
  spendPilotXp(req, res, {
    schema,
    invalid: 'Invalid Leadership request',
    price: ({ level, campaign }) =>
      leadershipTraining(
        { leadership: level, traits: campaign.traits },
        campaign,
      )?.cost ?? 'Leadership is as high as it goes',
    failed: 'Failed to raise Leadership',
  });
