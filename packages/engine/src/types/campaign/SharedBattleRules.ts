/**
 * The shared lobby receives only saved battle settings or the proposed
 * defaults for an unresolved campaign. Only its GM sees an edit head.
 * @spec openspec/specs/coop-campaign-sync/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { z } from 'zod';

import { campaignHouseRulesSchema } from '@/types/gameplay/HouseRules';

import { setHouseRulesSchema, soloHeadSchema } from './SoloCampaign';

const offerId = z.uuid();
export const battleRulesRequestSchema = z.union([
  z.strictObject({ kind: z.literal('ReviewHouseRules') }),
  z.strictObject({
    kind: z.literal('AcknowledgeHouseRules'),
    offerId,
    digest: z.string().min(1),
  }),
  setHouseRulesSchema,
]);

export const sharedRulesViewSchema = z.strictObject({
  campaignId: z.string().min(1),
  sessionId: z.string().min(1),
  /** A non-null head is issued only to the GM of this session. */
  editHead: soloHeadSchema.nullable(),
  selection: campaignHouseRulesSchema,
  status: z.enum(['active', 'equivalent', 'different', 'unknown']),
  offerId: offerId.nullable(),
  reviewed: z.boolean(),
  awaitingCount: z.int().nonnegative(),
});

export type SharedRulesView = z.infer<typeof sharedRulesViewSchema>;
export type BattleRulesRequest = z.infer<typeof battleRulesRequestSchema>;

/** A host frame uses the existing intent id as its command identity. */
export const sharedRulesIntentSchema = z.strictObject({
  kind: setHouseRulesSchema.shape.kind,
  campaignId: z.string().min(1),
  intentId: setHouseRulesSchema.shape.commandId,
  payload: setHouseRulesSchema.pick({ expected: true, selection: true }),
});
export type SharedRulesIntent = z.infer<typeof sharedRulesIntentSchema>;
