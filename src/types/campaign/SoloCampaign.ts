/** @spec openspec/specs/campaign-authority/spec.md */
import { z } from 'zod';

import {
  campaignHouseRulesSchema,
  houseRulesDraftSchema,
} from '@/types/gameplay/HouseRules';

/** Returned only to the local creator. Never serialize this with the campaign. */
export interface ISoloCampaignAccess {
  readonly campaignId: string;
  readonly credential: string;
}

export const soloHeadSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('snapshot'),
    version: z.int().nonnegative(),
  }),
  z.strictObject({
    kind: z.literal('head'),
    branchId: z.string().min(1),
    revision: z.int().nonnegative(),
    effectiveGeneration: z.int().positive(),
  }),
]);
export type SoloHead = z.infer<typeof soloHeadSchema>;

export const soloRequestIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/);
export const setHouseRulesSchema = z.strictObject({
  kind: z.literal('SetHouseRules'),
  commandId: soloRequestIdSchema,
  expected: soloHeadSchema,
  selection: houseRulesDraftSchema,
});
export type SetHouseRules = z.infer<typeof setHouseRulesSchema>;

export const ruleReceiptSchema = z.strictObject({
  campaignId: z.string().min(1),
  commandId: soloRequestIdSchema,
  head: soloHeadSchema,
  selection: campaignHouseRulesSchema,
});
export type RuleReceipt = z.infer<typeof ruleReceiptSchema>;
