/**
 * The salvage, repair work and contract status of one battle, worked out before
 * it is applied or the campaign day advances: this battle applied first, then
 * the steps the day runs on the campaign (the battles that still wait, salvage,
 * repair queue). It returns only what belongs to this match. Nothing is
 * committed: no store write, publish or award.
 */

import type { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { ISalvageReport } from '@/types/campaign/Salvage';

import { logger } from '@/utils/logger';

import type { ICampaignWithSalvageState } from './salvageProcessor';

import { salvageReport } from '../salvage/storedSalvage';
import {
  planBattleOutcome,
  type IBattleOutcomePlan,
  type ICampaignWithBattleState,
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
 * The campaign after the day has applied each battle still waiting on it, in
 * order. One that cannot be worked out stays waiting, as on the day.
 */
function withWaitingBattles(
  input: IPlanBattleOutcomeInput,
  { campaign, pilotPatches }: IBattleOutcomePlan,
): ICampaignWithBattleState {
  const patched = (
    roster: IPlanBattleOutcomeInput['roster'],
    patches: IBattleOutcomePlan['pilotPatches'],
  ) => roster.map((entry) => ({ ...entry, ...patches.get(entry.pilotId) }));
  let working = campaign;
  let roster = patched(input.roster, pilotPatches);
  for (const outcome of campaign.pendingBattleOutcomes ?? []) {
    try {
      const plan = planBattleOutcome({
        ...input,
        campaign: working,
        outcome,
        roster,
      });
      working = plan.campaign;
      roster = patched(roster, plan.pilotPatches);
    } catch (error) {
      logger.warn(
        `Waiting battle ${outcome.matchId} is not in the preview`,
        error,
      );
    }
  }
  return working;
}

/**
 * Null when the battle cannot be worked out. An already applied battle is not
 * applied again. Wreck names and prices are those `loadWreckDesigns` has read
 * so far.
 */
export function previewBattleSettlement(
  input: IPlanBattleOutcomeInput,
): IBattleSettlementPreview | null {
  const { matchId } = input.outcome;
  try {
    const day = input.campaign.currentDate;
    const plan = planBattleOutcome(input);
    const salvaged = salvageProcessor.process(
      withWaitingBattles(input, plan),
      day,
    ).campaign;
    const settled = repairQueueBuilderProcessor.process(salvaged, day)
      .campaign as ICampaignWithSalvageState;
    return {
      salvageReport: salvageReport(settled, matchId) ?? null,
      repairTickets: (settled.repairQueue ?? []).filter(
        (ticket) => ticket.matchId === matchId,
      ),
      contractStatus:
        plan.campaign.missions.get(input.outcome.contractId ?? '')?.status ??
        null,
    };
  } catch (error) {
    logger.warn(`Could not preview the settlement of battle ${matchId}`, error);
    return null;
  }
}
