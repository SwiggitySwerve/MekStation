/** @spec openspec/specs/game-session-management/spec.md */
import { z } from 'zod';

import { PILOT_DEATH_WOUND_THRESHOLD } from '@/utils/gameplay/damage/constants';

const amounts = z.record(z.string().min(1), z.int().nonnegative()).readonly();
export const campaignConditionSchema = z
  .strictObject({
    pilotWounds: z.int().nonnegative().lt(PILOT_DEATH_WOUND_THRESHOLD),
    heat: z.int().nonnegative(),
    armor: amounts,
    structure: amounts,
    ammo: amounts,
  })
  .readonly();
export type CampaignCondition = z.infer<typeof campaignConditionSchema>;
