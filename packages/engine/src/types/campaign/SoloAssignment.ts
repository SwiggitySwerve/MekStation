/**
 * Owner proposals to seat a pilot in an existing roster unit, or to take one
 * of a vehicle's crew out. The server reads every pilot, unit and eligibility
 * fact from the campaign.
 */
import { z } from 'zod';

import { soloHeadSchema, soloRequestIdSchema } from './SoloCampaign';

export const soloAssignmentSchema = z.strictObject({
  kind: z.literal('AssignPilot'),
  expected: soloHeadSchema,
  unitId: soloRequestIdSchema,
  pilotId: soloRequestIdSchema,
});

export const soloUnassignmentSchema = z.strictObject({
  kind: z.literal('UnassignPilot'),
  expected: soloHeadSchema,
  pilotId: soloRequestIdSchema,
});
