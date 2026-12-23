/** @spec openspec/specs/game-session-management/spec.md */
import { z } from 'zod';

import { PILOT_DEATH_WOUND_THRESHOLD } from '@/utils/gameplay/damage/constants';

const amounts = z.record(z.string().min(1), z.int().nonnegative()).readonly();

/**
 * A critical hit a unit still carries from an earlier battle: what the fold of
 * `CriticalHitResolved` needs, without the rolls and explosion of that battle.
 */
export const carriedCriticalHitSchema = z
  .strictObject({
    location: z.string().min(1),
    slotIndex: z.int().nonnegative(),
    componentType: z.string().min(1),
    componentName: z.string().min(1),
    effect: z.string(),
    destroyed: z.boolean(),
    weaponId: z.string().min(1).optional(),
    ammoBinId: z.string().min(1).optional(),
    linkedCriticalWeaponId: z.string().min(1).optional(),
    linkedCriticalWeaponName: z.string().min(1).optional(),
    breached: z.boolean().optional(),
  })
  .readonly();
export type CarriedCriticalHit = z.infer<typeof carriedCriticalHitSchema>;

/** Lost locations and critical hits are recorded only when there are any. */
export const campaignConditionSchema = z
  .strictObject({
    pilotWounds: z.int().nonnegative().lt(PILOT_DEATH_WOUND_THRESHOLD),
    heat: z.int().nonnegative(),
    armor: amounts,
    structure: amounts,
    ammo: amounts,
    destroyedLocations: z
      .array(z.string().min(1))
      .nonempty()
      .readonly()
      .optional(),
    criticalHits: z
      .array(carriedCriticalHitSchema)
      .nonempty()
      .readonly()
      .optional(),
  })
  .readonly();
export type CampaignCondition = z.infer<typeof campaignConditionSchema>;
