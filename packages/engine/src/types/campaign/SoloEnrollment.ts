/**
 * Validated solo campaign creation intent.
 *
 * Carries only the creation wizard's own fields. The server owns pilot
 * statistics, funds, authority, the stored envelope, design data and history,
 * so a strict object rejects any of them before enrollment runs.
 */
import { z } from 'zod';

import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { campaignStartProblem } from '@/types/campaign/campaignStart';
import {
  CampaignType,
  isCampaignType,
  servesFaction,
} from '@/types/campaign/CampaignType';
import {
  CampaignPersonnelRole,
  isCombatRole,
} from '@/types/campaign/enums/CampaignPersonnelRole';
import { soloRequestIdSchema } from '@/types/campaign/SoloCampaign';
import { houseRulesDraftSchema } from '@/types/gameplay/HouseRules';

/** Roster unit and wizard pilot ids share the solo request id grammar. */
const enrollmentIdSchema = soloRequestIdSchema;

/** A label the reader sees as typed; leading or trailing space is refused, not trimmed. */
function label(max: number) {
  return z
    .string()
    .min(1)
    .max(max)
    .refine((value) => value.trim() === value, 'Remove surrounding spaces');
}

const soloEnrollmentUnitSchema = z.strictObject({
  id: enrollmentIdSchema,
  unitRef: label(256),
  unitSource: z.enum(['canonical', 'custom']).optional(),
  sourceVersion: z.int().positive().optional(),
  name: label(120),
  /** 0 for a platoon: its design states no tons and enrollment weighs it. */
  tonnage: z.number().nonnegative(),
});

const soloEnrollmentPilotSchema = z.strictObject({
  id: enrollmentIdSchema,
  name: label(120),
  /** The trade of a reserve; absent means 'Mech pilot. */
  trade: z
    .enum(CampaignPersonnelRole)
    .refine(isCombatRole, 'Not a crew trade')
    .optional(),
});

const soloEnrollmentFields = z.strictObject({
  name: z
    .string()
    .max(120)
    .refine((value) => value.trim().length > 0, 'Name the campaign'),
  description: z.string().max(2000),
  /** `YYYY-MM-DD`; 1 January 3025 when absent. */
  startDate: z.string().optional(),
  campaignType: z.enum(CampaignType),
  /** The House or Clan a House or Clan force serves, when one was chosen. */
  homeFaction: label(120).optional(),
  selectedPreset: z.enum(CampaignPreset),
  selectedUnits: z.array(soloEnrollmentUnitSchema).min(1).max(64),
  selectedPilots: z.array(soloEnrollmentPilotSchema).min(1).max(128),
  pilotAssignments: z.record(enrollmentIdSchema, enrollmentIdSchema),
  selection: houseRulesDraftSchema,
});

export const soloEnrollmentSchema = soloEnrollmentFields.superRefine(
  ({ startDate, campaignType, homeFaction }, context) => {
    if (
      homeFaction !== undefined &&
      (!servesFaction(campaignType) || isCampaignType(homeFaction))
    )
      context.addIssue({
        code: 'custom',
        path: ['homeFaction'],
        message: 'Only a House or Clan force serves a faction',
      });
    const problem =
      startDate === undefined
        ? null
        : campaignStartProblem(startDate, campaignType);
    if (problem)
      context.addIssue({
        code: 'custom',
        path: ['startDate'],
        message: problem,
      });
  },
);

export type SoloEnrollmentUnit = z.infer<typeof soloEnrollmentUnitSchema>;

export type SoloEnrollment = z.infer<typeof soloEnrollmentSchema>;
