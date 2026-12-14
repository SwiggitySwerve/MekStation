/**
 * Validated solo campaign creation intent.
 *
 * Carries only the creation wizard's own fields. The server owns pilot
 * statistics, funds, authority, the stored envelope, design data and history,
 * so a strict object rejects any of them before enrollment runs.
 *
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-presets/spec.md
 */
import { z } from 'zod';

import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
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

export const soloEnrollmentUnitSchema = z.strictObject({
  id: enrollmentIdSchema,
  unitRef: label(256),
  unitSource: z.enum(['canonical', 'custom']).optional(),
  sourceVersion: z.int().positive().optional(),
  name: label(120),
  tonnage: z.number().positive(),
});

export const soloEnrollmentPilotSchema = z.strictObject({
  id: enrollmentIdSchema,
  name: label(120),
});

export const soloEnrollmentSchema = z.strictObject({
  name: z
    .string()
    .max(120)
    .refine((value) => value.trim().length > 0, 'Name the campaign'),
  description: z.string().max(2000),
  campaignType: z.enum(CampaignType),
  selectedPreset: z.enum(CampaignPreset),
  selectedUnits: z.array(soloEnrollmentUnitSchema).min(1).max(64),
  selectedPilots: z.array(soloEnrollmentPilotSchema).min(1).max(128),
  pilotAssignments: z.record(enrollmentIdSchema, enrollmentIdSchema),
  selection: houseRulesDraftSchema,
});

export type SoloEnrollmentUnit = z.infer<typeof soloEnrollmentUnitSchema>;
export type SoloEnrollmentPilot = z.infer<typeof soloEnrollmentPilotSchema>;
export type SoloEnrollment = z.infer<typeof soloEnrollmentSchema>;
