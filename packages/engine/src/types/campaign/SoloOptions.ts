/**
 * The campaign options a Solo owner can change between missions. No other
 * option can enter the command.
 */
import { z } from 'zod';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';

import { soloHeadSchema } from './SoloCampaign';

export const soloOptionsSchema = z.strictObject({
  kind: z.literal('SetOptions'),
  expected: soloHeadSchema,
  medicalSystem: z.enum(MedicalSystem),
  useFatigue: z.boolean(),
  /** Left out by a page from before it: stays as it is. */
  enemyVehicles: z.boolean().optional(),
  /** The same. */
  enemyAircraft: z.boolean().optional(),
});
export type ISoloOptions = Pick<
  z.infer<typeof soloOptionsSchema>,
  'medicalSystem' | 'useFatigue' | 'enemyVehicles' | 'enemyAircraft'
>;
