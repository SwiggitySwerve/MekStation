/**
 * Takes the price of a pilot's next command skill level from their record. The
 * level is kept on the campaign roster, so the request says which level the
 * pilot has.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import {
  COMMAND_SKILLS,
  commandSkillTraining,
} from '@/lib/campaign/turnover/commandSkills';

import { priceTermsSchema, spendPilotXp } from './spendPilotXp';

const schema = z.object({
  skill: z.enum(COMMAND_SKILLS),
  level: z.number().int().nonnegative(),
  campaign: priceTermsSchema,
});

export const trainCommandSkillRoute = (
  req: NextApiRequest,
  res: NextApiResponse,
): void =>
  spendPilotXp(req, res, {
    what: 'command-skill',
    schema,
    invalid: 'Invalid command skill request',
    price: ({ skill, level, campaign }) =>
      commandSkillTraining(
        skill,
        { [skill]: level, traits: campaign.traits },
        campaign,
      )?.cost ?? 'The skill is as high as it goes',
    failed: 'Failed to raise the skill',
  });
