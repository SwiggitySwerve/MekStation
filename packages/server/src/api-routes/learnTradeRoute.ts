/**
 * Takes the price of a further crew trade from a pilot's record. Trades are
 * kept on the campaign roster, so the request says which ones the pilot has.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import {
  learnableTrades,
  tradeCost,
} from '@/lib/campaign/personnel/tradeTraining';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { priceTermsSchema, spendPilotXp } from './spendPilotXp';

const role = z.enum(CampaignPersonnelRole);

/** What the roster knows of the pilot's trades. */
export const tradesSchema = z.object({
  primaryRole: role,
  secondaryRole: role.optional(),
  trades: z.array(role).max(32).optional(),
  tradeSkills: z
    .record(z.string().max(64), z.number().int().min(0).max(8))
    .optional(),
});

const schema = z.object({
  trade: role,
  person: tradesSchema,
  campaign: priceTermsSchema,
});

export const learnTradeRoute = (
  req: NextApiRequest,
  res: NextApiResponse,
): void =>
  spendPilotXp(req, res, {
    what: 'trade',
    schema,
    invalid: 'Invalid trade request',
    price: ({ trade, person, campaign }, { skills }) =>
      learnableTrades(person).includes(trade)
        ? tradeCost(person, trade, skills, campaign)
        : 'They cannot learn that trade.',
    failed: 'Failed to learn the trade',
  });
