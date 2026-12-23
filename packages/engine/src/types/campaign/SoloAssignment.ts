/**
 * Owner proposal to seat a reserve pilot in an existing roster unit. The
 * server reads every pilot, unit and eligibility fact from the campaign.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { z } from 'zod';

import { soloHeadSchema, soloRequestIdSchema } from './SoloCampaign';

export const soloAssignmentSchema = z.strictObject({
  kind: z.literal('AssignPilot'),
  expected: soloHeadSchema,
  unitId: soloRequestIdSchema,
  pilotId: soloRequestIdSchema,
});
export type SoloAssignment = z.infer<typeof soloAssignmentSchema>;
