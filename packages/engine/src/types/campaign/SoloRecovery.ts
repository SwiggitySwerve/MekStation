/**
 * The player accepts one source quote. No client price, elapsed time, pilot
 * change or unit condition can enter the command.
 */
import { z } from 'zod';

import type { MissionReadinessUnitStatus } from './UnitReadiness';

import { soloHeadSchema } from './SoloCampaign';

export const soloRecoverySchema = z.strictObject({
  kind: z.literal('Recover'),
  expected: soloHeadSchema,
  quoteId: z.string().regex(/^[0-9a-f]{64}$/),
});
export type SoloRecovery = z.infer<typeof soloRecoverySchema>;

export interface ISoloRecoveryStock {
  readonly partId: string;
  readonly available: number;
  readonly use: number;
  readonly buy: number;
  readonly cost: number;
}

export interface ISoloRecoveryQuote {
  readonly id: string;
  readonly kind:
    | 'repair'
    | 'reload'
    | 'service'
    | 'care'
    | 'practice'
    | 'train'
    | 'rest';
  readonly unitId?: string;
  readonly pilotId?: string;
  readonly title: string;
  readonly details: readonly string[];
  /** A skill purchase spends campaign XP as well as company funds. */
  readonly training?: { readonly skill: string; readonly xpCost: number };
  /** The order's own price. */
  readonly cost: number;
  /** What the days themselves cost: pay, maintenance and loan repayment. */
  readonly upkeep: number;
  readonly days: number;
  readonly endsOn: string;
  readonly balanceAfter: number;
  readonly stock: readonly ISoloRecoveryStock[];
  readonly blocked?: string;
  /** Steps that run during the days. Their results are known only after the
   * order is accepted. */
  readonly checks?: {
    readonly lines: readonly string[];
    readonly balanceMayChange: boolean;
  };
  readonly readiness: readonly {
    readonly unitId: string;
    readonly status: MissionReadinessUnitStatus;
    readonly reason?: string;
  }[];
}
