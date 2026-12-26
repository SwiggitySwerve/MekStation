/**
 * Owner proposals to seat a pilot in an existing roster unit, to take one of a
 * unit's crew out, or to give its crew other seats. The server reads every pilot, unit and eligibility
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

/** The whole crew in its new order, so that a request sent twice changes nothing. */
export const soloReseatingSchema = z.strictObject({
  kind: z.literal('ReseatCrew'),
  expected: soloHeadSchema,
  unitId: soloRequestIdSchema,
  crew: z.array(soloRequestIdSchema).min(2),
});
