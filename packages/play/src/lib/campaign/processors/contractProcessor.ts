/**
 * Contract Processor — daily contract lifecycle management.
 *
 * Three responsibilities:
 *   1. Expire contracts whose `endDate` has passed (legacy behaviour
 *      from Phase 2; preserved via `processContracts`).
 *   2. Pay readable, unposted entries in the legacy fulfillment queue.
 *      Current battle outcomes already post their payments at apply time.
 *   3. Pay the installments of staged contracts and settle them at their end
 *      date (`advanceContract`).
 *
 * The processor reads two campaign-extension fields:
 *   - `pendingFulfilledContractIds`: legacy queue, possibly with repeats.
 *   - `processedFulfilledContractIds`: ledger of contracts already
 *     closed, so re-emitted bus events don't double-pay.
 *
 * A contract that ends here also moves faction standing
 * (`applyContractStanding` counts each contract once) and can lead to a
 * follow-up offer (`offerFollowUp`).
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { Transaction } from '@/types/campaign/Transaction';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { recordTransaction } from '@/lib/finances/FinanceService';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { isContract, type IMission } from '@/types/campaign/Mission';
import { logger } from '@/utils/logger';

import { processContracts } from '../contractProcessing';
import { advanceContract } from '../contracts/advanceContract';
import { offerFollowUp } from '../contracts/followUpContract';
import {
  type IDayProcessor,
  type IDayProcessorResult,
  DayPhase,
  type IDayEvent,
} from '../dayPipeline';
import {
  applyContractStanding,
  standingChangeEvents,
} from '../factionStanding/contractStanding';
import { salvageRepayment } from '../salvage/salvageRepayment';
import { asEventDataRecord } from '../utils/processorHelpers';
import { applyContractClosure } from './contractClosure';

// =============================================================================
// Extension Surface
// =============================================================================

interface IFulfillmentExtensions {
  readonly pendingBattleOutcomes?: readonly ICombatOutcome[];
  readonly pendingFulfilledContractIds?: readonly string[];
  readonly processedFulfilledContractIds?: readonly string[];
}

type ICampaignWithFulfillment = ICampaign & IFulfillmentExtensions;

// =============================================================================
// Day Processor
// =============================================================================

export const contractProcessor: IDayProcessor = {
  id: 'contracts',
  phase: DayPhase.MISSIONS,
  displayName: 'Contract Processing',

  process(campaign: ICampaign): IDayProcessorResult {
    const extended = campaign as ICampaignWithFulfillment;

    // -----------------------------------------------------------------
    // Step 1 — legacy expiration (endDate → SUCCESS).
    // -----------------------------------------------------------------
    const expirationResult = processContracts(extended);
    const workingMissions: Map<string, IMission> = expirationResult.missions;

    const events: IDayEvent[] = expirationResult.events.map((evt) => ({
      type: 'contract_expired',
      description: `Contract "${evt.contractName}" completed`,
      severity: 'info' as const,
      data: asEventDataRecord(evt),
    }));

    // -----------------------------------------------------------------
    // Step 2 — Wave 5 §9 fulfillment closure.
    // -----------------------------------------------------------------
    const pending = extended.pendingFulfilledContractIds ?? [];
    const alreadyClosed = new Set(extended.processedFulfilledContractIds ?? []);

    let balance = campaign.finances.balance;
    let transactions: Transaction[] = [...campaign.finances.transactions];
    const closedThisRun: string[] = [];
    const nowIso = new Date().toISOString();

    for (const contractId of pending) {
      if (alreadyClosed.has(contractId)) continue;
      const mission = workingMissions.get(contractId);
      if (!mission || !isContract(mission)) {
        logger.warn(
          `[contractProcessor] Pending fulfillment for "${contractId}" but mission is missing or not a contract — skipping.`,
        );
        continue;
      }
      // Never closed or paid by a build that cannot process it (S1b); it
      // stays queued for a build that can.
      if (isContractInert(mission)) continue;

      const closure = applyContractClosure(
        { ...campaign, finances: { balance, transactions } },
        mission,
        nowIso,
      );
      balance = closure.balance;
      transactions = closure.transactions;
      events.push(closure.event);
      // A legacy queue can repeat an ID within this same day. Only a
      // successful closure consumes it, so inert contracts stay pending.
      alreadyClosed.add(contractId);
      closedThisRun.push(contractId);
    }

    // -----------------------------------------------------------------
    // Step 3 — staged contracts: installments, then settlement.
    // -----------------------------------------------------------------
    const queued = extended.pendingBattleOutcomes ?? [];
    for (const [id, mission] of Array.from(workingMissions)) {
      if (!isContract(mission) || isContractInert(mission)) continue;
      const day = advanceContract(
        mission,
        campaign.currentDate,
        transactions,
        queued.filter((one) => one.contractId === id).map((one) => one.matchId),
      );
      workingMissions.set(id, day.contract);
      for (const payment of day.payments)
        ({ balance, transactions } = recordTransaction(
          { balance, transactions },
          payment,
        ));
      events.push(...day.events);
      // Salvage kept beyond the share is repaid at the final payment.
      const repaid =
        !mission.lifecycle?.settlement && day.contract.lifecycle?.settlement
          ? salvageRepayment(campaign, day.contract)
          : undefined;
      if (repaid) {
        ({ balance, transactions } = recordTransaction(
          { balance, transactions },
          repaid,
        ));
        events.push({
          type: 'salvage_repaid',
          description: `${repaid.description}: ${repaid.amount.format()}`,
          severity: 'warning',
          data: { contractId: id, payoutAmount: repaid.amount.amount },
        });
      }
    }

    // -----------------------------------------------------------------
    // Build the updated campaign object.
    // -----------------------------------------------------------------
    const remainingPending = pending.filter((id) => !alreadyClosed.has(id));
    const nextProcessedFulfilled = [
      ...(extended.processedFulfilledContractIds ?? []),
      ...closedThisRun,
    ];

    const updatedCampaign: ICampaign = {
      ...campaign,
      missions: workingMissions,
      finances: {
        ...campaign.finances,
        balance,
        transactions,
      },
    };

    // We always re-stamp the fulfillment ledger (even when no closures
    // happened this run) so the pending-set drains to empty and any
    // stale ids are normalized. Cast through the extension type for
    // the returned shape.
    const updatedExtended: ICampaign = {
      ...updatedCampaign,
      ...({
        pendingFulfilledContractIds: remainingPending,
        processedFulfilledContractIds: nextProcessedFulfilled,
      } satisfies IFulfillmentExtensions),
    } as ICampaign;

    // Contracts that ended today, by date, by settlement or from the queue.
    let ended = updatedExtended;
    const endedIds: string[] = [];
    for (const [id, mission] of Array.from(workingMissions)) {
      if (!isContract(mission)) continue;
      const before = campaign.missions.get(id)?.status;
      if (mission.status === before && !closedThisRun.includes(id)) continue;
      ended = applyContractStanding(ended, mission, campaign.currentDate);
      const followUp = offerFollowUp(ended, mission);
      ended = followUp.campaign;
      events.push(...followUp.events);
      endedIds.push(id);
    }
    events.push(
      ...standingChangeEvents(
        campaign,
        ended,
        endedIds.length === 1 ? endedIds[0] : undefined,
      ),
    );

    return { events, campaign: ended };
  },
};
