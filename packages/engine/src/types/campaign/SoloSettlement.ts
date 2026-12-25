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
  /** A vehicle's other crew who fought, besides `pilotIds`; absent when none. */
  crewIds: z.array(z.string().min(1)).optional(),
  unitIds: z.array(z.string().min(1)),
  /** Awards this battle earned; absent when none. */
  awards: z
    .array(
      z.strictObject({
        awardId: z.string().min(1),
        personName: z.string(),
      }),
    )
    .optional(),
});
export type SoloSettlementReceipt = z.infer<typeof settlementReceiptSchema>;
