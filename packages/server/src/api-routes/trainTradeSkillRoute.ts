/**
 * Takes the price of the next level of one later trade's skill from a pilot's
 * record. The value is kept on the campaign roster, so the request says what
 * the pilot's trades are.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import { tradeSkillStep } from '@/lib/campaign/personnel/tradeSkills';

import { tradesSchema } from './learnTradeRoute';
import { priceTermsSchema, spendPilotXp } from './spendPilotXp';

const schema = z.object({
  skill: z.string().max(64),
  // Older requests omitted the starting value when the pilot record held it.
  value: z.number().int().optional(),
  person: tradesSchema,
  campaign: priceTermsSchema,
});

export const trainTradeSkillRoute = (
  req: NextApiRequest,
  res: NextApiResponse,
): void =>
  spendPilotXp(req, res, {
    what: 'trade-skill',
    schema,
    invalid: 'Invalid trade skill request',
    price: ({ skill, value, person, campaign }, { skills }) => {
      const step = tradeSkillStep(person, skill, skills, campaign);
      return step?.cost !== undefined &&
        (value === undefined || value === step.value)
        ? step.cost
        : 'They cannot train that skill further.';
    },
    failed: 'Failed to train the skill',
  });
