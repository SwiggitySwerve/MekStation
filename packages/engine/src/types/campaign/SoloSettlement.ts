/** @spec openspec/specs/campaign-combat-loop/spec.md */
import { z } from 'zod';

import { BATTLE_RESULTS } from '@/types/gameplay/BattleResult';

export const settlementReceiptSchema = z.strictObject({
  campaignId: z.string().min(1),
  matchId: z.string().min(1),
  appliedAt: z.iso.datetime(),
  result: z.enum(BATTLE_RESULTS),
  payment: z.number(),
  salvageValue: z.number(),
  repairTickets: z.int().nonnegative(),
  pilotIds: z.array(z.string().min(1)),
  unitIds: z.array(z.string().min(1)),
});
export type SoloSettlementReceipt = z.infer<typeof settlementReceiptSchema>;
