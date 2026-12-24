/**
 * The two campaign options a Solo owner can change between missions. No other
 * option can enter the command.
 */
import { z } from 'zod';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';

import { soloHeadSchema } from './SoloCampaign';

export const soloOptionsSchema = z.strictObject({
  kind: z.literal('SetOptions'),
  expected: soloHeadSchema,
  medicalSystem: z.enum([MedicalSystem.STANDARD, MedicalSystem.ADVANCED]),
  useFatigue: z.boolean(),
});
export type ISoloOptions = Pick<
  z.infer<typeof soloOptionsSchema>,
  'medicalSystem' | 'useFatigue'
>;
