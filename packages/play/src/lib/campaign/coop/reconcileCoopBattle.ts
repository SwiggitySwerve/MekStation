/**
 * Co-op post-battle reconciliation (CO2).
 *
 * When a co-op encounter resolves its campaign-level
 * consequences — salvage, funds change, roster change, pilot XP — are
 * reconciled into the shared campaign by emitting CO1 campaign events
 * (`SalvageAllocated`, `FundsChanged`, `RosterUnitChanged`, …) through
 * the `CampaignMatchHost`.
 *
 * Because both players' campaign views are CO1 mirrors fed by the same
 * event log, the deploying player and the `command-hq` player converge
 * on the same post-battle campaign state (spec scenario
 * "Both players converge on the post-battle state").
 *
 * The co-op combat event log (from `ServerMatchHost`) and the campaign
 * event log stay SEPARATE — they are linked only by id. This module
 * never merges combat events into the campaign log: it derives a small
 * set of campaign intents from the `ICombatOutcome` and commits them
 * through the host's authoritative path (spec scenario
 * "Combat and campaign logs stay separate").
 *
 * @module lib/campaign/coop/reconcileCoopBattle
 */

import type { ICampaignHostBatchDoors } from '@/lib/multiplayer/server/campaignHostDoors';
import type { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';
import type {
  ICoopBattleConsequences,
  ICoopRosterChange,
} from '@/types/campaign/CoopBattleConsequences';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { isSalvageFor } from '@/lib/battle-session/outcome/deltaExitReason';
import {
  squadWreckIsLost,
  type SalvageDiceCampaign,
} from '@/lib/campaign/salvage/salvageEngine';
import { UnitFinalStatus } from '@/types/combat/CombatOutcome';

/**
 * The outcome of reconciling a co-op battle into the shared campaign.
 */
export interface ICoopReconciliationResult {
  /** True when every derived campaign event committed. */
  readonly ok: boolean;
  /** The CO1 campaign events committed and broadcast, in order. */
  readonly events: readonly ICampaignEvent[];
  /** The first failure reason, when `ok` is false. */
  readonly error?: string;
  /** A later outcome version never replaces the accepted one here. */
  readonly conflict?: {
    readonly kind: 'outcome-version-conflict';
    readonly outcomeId: string;
    readonly acceptedVersion: number;
    readonly receivedVersion: number;
  };
}

/**
 * Reconcile a resolved co-op encounter into the shared campaign.
 *
 * Derives a small ordered set of CO1 campaign intents from the battle
 * consequences and commits them as one batch through the host's
 * `runBatchExclusive` door. The three doors describe one battle; walked
 * through the public doors they were three critical sections with two
 * gaps, and a racing writer landed between funds and salvage — a mirror
 * then saw the payout applied and the salvage still missing. The batch
 * door takes the write lock once and hands this walk the unlocked
 * bodies, so the events stay contiguous on the shared campaign log and
 * both players' mirrors converge.
 *
 * The commit order is deterministic: funds, then salvage, then roster
 * changes. A `command-hq` player and a deploying player both receive
 * exactly these events through their mirror, so they converge.
 *
 * @param host - the campaign host owning the shared campaign event log
 * @param consequences - the battle's campaign-facing consequences
 */
export async function reconcileCoopBattle(
  host: CampaignMatchHost,
  consequences: ICoopBattleConsequences,
): Promise<ICoopReconciliationResult> {
  if (host.hasCombatOutcomeInbox()) {
    const result = await host.commitCombatOutcomeConsequences(consequences);
    if (result.kind === 'committed' || result.kind === 'duplicate') {
      return { ok: true, events: result.events };
    }
    if (result.kind === 'outcome-version-conflict') {
      return {
        ok: false,
        events: [],
        error: 'outcome-version-conflict',
        conflict: result,
      };
    }
    return { ok: false, events: [], error: result.reason };
  }

  return host.runBatchExclusive((doors) =>
    walkReconciliationDoors(doors, consequences),
  );
}

/**
 * The funds -> salvage -> roster walk, already inside the host's write
 * lock. Extracted so the ordering has one home and the batch door has
 * one body; the order is deterministic so both players' mirrors receive
 * exactly these events, in this order, and converge.
 */
async function walkReconciliationDoors(
  host: ICampaignHostBatchDoors,
  consequences: ICoopBattleConsequences,
): Promise<ICoopReconciliationResult> {
  const committed: ICampaignEvent[] = [];

  // 1. Funds: a debit uses `SpendFunds`, which only debits. A credit is
  //    added to the salvage pool below.
  if (consequences.fundsDelta < 0) {
    const result = await host.applyHostIntent({
      kind: 'SpendFunds',
      campaignId: consequences.campaignId,
      intentId: `coop-recon-funds-${consequences.matchId}`,
      payload: {
        amount: Math.abs(consequences.fundsDelta),
        reason: consequences.fundsReason,
      },
    });
    if (!result.ok) {
      return {
        ok: false,
        events: committed,
        error: `Funds reconciliation rejected: ${result.reason}`,
      };
    }
    committed.push(...result.events);
  }

  // 2. Salvage — the battle's salvage value plus any positive funds
  //    delta (a mission payout). Both feed the campaign salvage pool so
  //    the players allocate them through CO1's `AllocateSalvage` flow.
  //    The host has a dedicated salvage-credit path; reconciliation uses
  //    it so the pool grows before any allocation intent runs.
  const salvageCredit =
    consequences.salvageValue + Math.max(0, consequences.fundsDelta);
  if (salvageCredit > 0) {
    const result = await host.creditSalvagePool(salvageCredit);
    if (!result.ok) {
      return {
        ok: false,
        events: committed,
        error: `Salvage reconciliation rejected: ${result.reason}`,
      };
    }
    committed.push(...result.events);
  }

  // 3. Roster changes — each damaged / destroyed unit is committed as a
  //    `RosterUnitChanged` status change so both mirrors converge on the
  //    post-battle roster. A destroyed unit is kept with status destroyed,
  //    not removed, as the production outcome inbox records it.
  for (const change of consequences.rosterChanges) {
    const result = await host.applyRosterUnitChange(
      consequences.campaignId,
      'repaired',
      {
        unitId: change.unitId,
        designation: change.designation,
        status: change.status,
      },
    );
    if (!result.ok) {
      return {
        ok: false,
        events: committed,
        error: `Roster reconciliation rejected: ${result.reason}`,
      };
    }
    committed.push(...result.events);
  }

  return { ok: true, events: committed };
}

/**
 * Derive a default `ICoopBattleConsequences` from a resolved
 * `ICombatOutcome`. A richer campaign loop may compute its own (mission
 * payout, contract terms); this default covers the salvage/roster facts
 * that are directly readable from the per-unit combat deltas.
 *
 * Only the PLAYER side's units are considered for roster changes — the
 * OpFor is not on the campaign roster.
 *
 * @param outcome - the resolved co-op combat outcome
 * @param campaign - the shared campaign, whose seed decides which wiped-out
 *   squads left a wreck, the same as when its salvage is settled
 * @param playerSide - the `GameSide` both co-op forces fought on
 * @param missionPayout - net C-bill mission payout (caller-supplied)
 * @param designations - unit id → display designation lookup
 */
export function deriveCoopBattleConsequences(input: {
  readonly outcome: ICombatOutcome;
  readonly campaign: SalvageDiceCampaign;
  readonly playerSide: GameSide;
  readonly missionPayout: number;
  readonly designations: Readonly<Record<string, string>>;
}): ICoopBattleConsequences {
  const { outcome, campaign, playerSide, missionPayout, designations } = input;

  // Roster changes — every player-side unit that took damage or was
  // destroyed. An intact unit produces no change event.
  const rosterChanges: ICoopRosterChange[] = [];
  // Salvage — a coarse estimate from what the OpFor left on the field. A richer
  // loop computes BV-weighted salvage; the default credits a flat
  // per-wreck value so the pool reflects the battle.
  let salvageValue = 0;
  const PER_WRECK_SALVAGE = 50_000;

  for (const delta of outcome.unitDeltas) {
    if (delta.side === playerSide) {
      if (delta.finalStatus === UnitFinalStatus.Intact) {
        continue;
      }
      rosterChanges.push({
        unitId: delta.unitId,
        designation: designations[delta.unitId] ?? delta.unitId,
        status:
          delta.finalStatus === UnitFinalStatus.Destroyed
            ? 'destroyed'
            : 'damaged',
      });
    } else if (
      isSalvageFor(playerSide, outcome, delta) &&
      !squadWreckIsLost(delta, outcome.matchId, campaign)
    ) {
      salvageValue += PER_WRECK_SALVAGE;
    }
  }

  return {
    campaignId: campaign.id,
    matchId: outcome.matchId,
    outcomeVersion: outcome.version,
    fundsDelta: missionPayout,
    fundsReason: `Co-op mission resolution (${outcome.matchId})`,
    salvageValue,
    rosterChanges,
  };
}
