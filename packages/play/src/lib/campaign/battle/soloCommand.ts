/**
 * The closed set of requests a solo campaign's owner can send, and what the
 * server replies. The route validates with this schema and the browser
 * builds its requests from the same types.
 */
import { z } from 'zod';

import type { ISoloBattleView } from '@/lib/campaign/battle/soloBattleContract';
import type { SoloSettlementReceipt } from '@/types/campaign/SoloSettlement';

import { campaignActionSchema } from '@/lib/campaign/battle/campaignAction';
import {
  soloAssignmentSchema,
  soloReseatingSchema,
  soloUnassignmentSchema,
} from '@/types/campaign/SoloAssignment';
import {
  setHouseRulesSchema,
  soloRequestIdSchema,
} from '@/types/campaign/SoloCampaign';
import { soloLaunchSchema } from '@/types/campaign/SoloEncounter';
import { soloEnrollmentSchema } from '@/types/campaign/SoloEnrollment';
import { soloHeldPeopleSchema } from '@/types/campaign/SoloHeldPeople';
import { soloHiringSchema } from '@/types/campaign/SoloHiring';
import {
  soloOperationSchema,
  type ISoloOperationDesk,
} from '@/types/campaign/SoloOperations';
import { soloOptionsSchema } from '@/types/campaign/SoloOptions';
import { soloRecoverySchema } from '@/types/campaign/SoloRecovery';
import { soloUnitPurchaseSchema } from '@/types/campaign/SoloUnitPurchase';
import {
  soloUnitSaleSchema,
  soloWreckChoiceSchema,
} from '@/types/campaign/SoloUnitSale';

const position = {
  matchId: soloRequestIdSchema,
  expectedEvents: z.int().positive(),
};
export const soloCommandSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('Begin') }),
  // The owner's sign-in, for the recovery file, and signing in with that file.
  z.strictObject({ kind: z.literal('ReadSignIn') }),
  z.strictObject({ kind: z.literal('SignIn'), signIn: z.string().max(64) }),
  z.strictObject({
    kind: z.literal('Create'),
    enrollment: soloEnrollmentSchema,
  }),
  setHouseRulesSchema,
  soloAssignmentSchema,
  soloUnassignmentSchema,
  soloReseatingSchema,
  soloHiringSchema,
  soloHeldPeopleSchema,
  soloUnitPurchaseSchema,
  soloUnitSaleSchema,
  soloWreckChoiceSchema,
  soloOptionsSchema,
  soloRecoverySchema,
  z.strictObject({ kind: z.literal('Prepare'), input: soloOperationSchema }),
  z.strictObject({ kind: z.literal('Cancel'), launchId: soloRequestIdSchema }),
  z.strictObject({ kind: z.literal('Launch'), request: soloLaunchSchema }),
  z.strictObject({
    kind: z.literal('Action'),
    ...position,
    action: campaignActionSchema,
  }),
  z.strictObject({ kind: z.literal('StepOpponent'), ...position }),
  z.strictObject({ kind: z.literal('Simulate'), ...position }),
  z.strictObject({ kind: z.literal('Apply'), matchId: soloRequestIdSchema }),
]);
export type SoloCommand = z.infer<typeof soloCommandSchema>;
/** The requests that find or prove the owner and leave the campaign alone. */
export type SoloSignInKind = 'Begin' | 'ReadSignIn' | 'SignIn';
export type SoloScreen =
  | { desk: ISoloOperationDesk }
  | { battle: ISoloBattleView };
export type SoloReply = SoloScreen | { receipt: SoloSettlementReceipt };
