import { z } from 'zod';

import { PILOT_DEATH_WOUND_THRESHOLD } from '@/utils/gameplay/damage/constants';

import { bombLoadShape } from './GameSessionHexAttackEvents';

const amounts = z.record(z.string().min(1), z.int().nonnegative()).readonly();

/** The `componentType` of damage to a vehicle's motive system. */
export const MOTIVE_SYSTEM = 'motive';

/**
 * A critical hit a unit still carries from an earlier battle: what the fold of
 * `CriticalHitResolved` needs, without the rolls and explosion of that battle.
 * Motive damage is carried the same way, with its degree as the effect, and an
 * aircraft's system damage with its `AerospaceCritCategory`.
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
    /** Cruise MP a hit on a vehicle's motive system cost. */
    mpPenalty: z.int().positive().optional(),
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
    /**
     * Bombs the campaign's stores held when the battle began, for an aircraft
     * that can carry some. Its side shares them (`aerospace/bombs.ts`). Absent
     * with none in stores and in battles recorded before they were counted.
     */
    bombs: z
      .strictObject(bombLoadShape(z.int().nonnegative()))
      .readonly()
      .optional(),
  })
  .readonly();
export type CampaignCondition = z.infer<typeof campaignConditionSchema>;
