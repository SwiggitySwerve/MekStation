/**
 * The salvage, repair work and contract status of one battle, worked out before
 * it is applied or the campaign day advances. It runs the steps the day runs (post-battle plan,
 * salvage, repair queue) on the campaign as it is and returns only what belongs
 * to this match. Nothing is committed: no store write, publish or award.
 */

import type { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { ISalvageReport } from '@/types/campaign/Salvage';

import { logger } from '@/utils/logger';

import type { ICampaignWithSalvageState } from './salvageProcessor';

import {
  planBattleOutcome,
  type IPlanBattleOutcomeInput,
} from './planBattleOutcome';
import { repairQueueBuilderProcessor } from './repairQueueBuilderProcessor';
import { salvageProcessor } from './salvageProcessor';

export interface IBattleSettlementPreview {
  /** Null when the day makes no report for this battle (inert contract). */
  readonly salvageReport: ISalvageReport | null;
  /** This battle's repair tickets; empty when it opens none. */
  readonly repairTickets: readonly IRepairTicket[];
  /** The contract's status once applied; null when the battle moves none. */
  readonly contractStatus: MissionStatus | null;
}

/**
 * Null when the battle cannot be worked out. An already applied battle is not
 * applied again. Other battles still waiting are left out, so one of them that
 * hits the same unit can change what the day finally gives. Wreck names and
 * prices are those `loadWreckDesigns` has read so far.
 */
export function previewBattleSettlement(
  input: IPlanBattleOutcomeInput,
): IBattleSettlementPreview | null {
  const { matchId } = input.outcome;
  try {
    const day = input.campaign.currentDate;
    const applied = {
      ...planBattleOutcome(input).campaign,
      pendingBattleOutcomes: [],
    };
    const salvaged = salvageProcessor.process(applied, day).campaign;
    const settled = repairQueueBuilderProcessor.process(salvaged, day)
      .campaign as ICampaignWithSalvageState;
    return {
      salvageReport: settled.salvageReports?.[matchId] ?? null,
      repairTickets: (settled.repairQueue ?? []).filter(
        (ticket) => ticket.matchId === matchId,
      ),
      contractStatus:
        applied.missions.get(input.outcome.contractId ?? '')?.status ?? null,
    };
  } catch (error) {
    logger.warn(`Could not preview the settlement of battle ${matchId}`, error);
    return null;
  }
}
