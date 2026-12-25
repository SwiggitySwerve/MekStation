/**
 * useCampaignDashboardSummary — derived state hook for the dashboard
 * (`add-campaign-command-center` Wave 6.1.B, task 2.1).
 *
 * Composes the 3 existing stores (campaign, roster, missions) into a
 * single `IDashboardSummary` shape that the 6 dashboard cards consume
 * directly. The cards see one cohesive object, never the raw stores,
 * which keeps each card decoupled from store layout drift and lets the
 * tests stub a fixture summary instead of standing up real stores.
 *
 * The hook subscribes to campaign and roster store slices through Zustand
 * selectors and memoizes the derived summary. Store updates to consumed
 * slices re-render the hook; deriving the summary has no other side effects.
 */

import { useMemo } from 'react';
import { useStore } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IDailyBattleAuditExtensions } from '@/types/campaign/IDailyBattleAuditEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { useStarMap } from '@/components/campaign/useStarMap';
import { canUseCampaignGmControls } from '@/lib/campaign/campaignAuthority';
import { campaignDaysBetween } from '@/lib/campaign/campaignCalendar';
import {
  selectActiveContract,
  selectBillablePilotCount,
} from '@/lib/campaign/campaignCommandSelectors';
import { campaignDay } from '@/lib/campaign/contracts/contractBattles';
import { selectDailyCostProjection } from '@/lib/campaign/dailyCostProjection';
import { battlesAwaitingAnswer } from '@/lib/campaign/dayWarnings';
import { useHostsCoopSession } from '@/lib/campaign/hooks/useHostsCoopSession';
import { isRosterPilotRecovering } from '@/lib/campaign/personnel/statusRules';
import { isActiveRepairTicket } from '@/lib/campaign/repair/repairTicketLifecycle';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { hasContractStarted } from '@/types/campaign/ContractLifecycleRules';
import { getAllUnits } from '@/types/campaign/Force';
import { plural } from '@/utils/formatting/plural';

// =============================================================================
// Summary shape
// =============================================================================

/**
 * Force snapshot card payload — counts that the <ForceSnapshotCard>
 * renders without recomputation. Each value links to the relevant
 * sub-route; the card owns the rendering, the hook owns the numbers.
 */
export interface IForceSnapshotSummary {
  readonly mechCount: number;
  readonly pilotCount: number;
  readonly injuredPilotCount: number;
  /** Open repair tickets. */
  readonly repairQueueDepth: number;
  /** Units with at least one open repair ticket. */
  readonly unitsInRepair: number;
}

/**
 * Active contract card payload — surfaces only what the dashboard card
 * needs (name + employer + deadline + completion). Detailed contract
 * data lives on the contract-market sub-route.
 */
export interface IActiveContractSummary {
  /** Null when no contract is active — card renders an empty state. */
  readonly contract: {
    readonly id: string;
    readonly name: string;
    readonly employer: string;
    readonly daysRemaining: number;
    /** Days until it starts; absent once it runs. */
    readonly startsInDays?: number;
    readonly battlesFought: number;
    readonly battlesTotal: number;
  } | null;
}

/**
 * Finances card payload — balance + daily cost projection + runway.
 * The "last 5 ledger entries" the spec calls for is sourced from the
 * activity log's `finances` category at render time (the dashboard
 * already has that data via this hook).
 */
export interface IFinancesSummary {
  /** Formatted balance string (the campaign's Money type formats itself). */
  readonly balanceFormatted: string;
  readonly dailySalariesAmount: number;
  readonly dailyMaintenanceAmount: number;
  readonly dailyLoanRepaymentAmount: number;
  readonly dailyTotalAmount: number;
  /** Floor of balance / dailyTotal; Infinity when daily total is zero. */
  readonly runwayDays: number;
}

export type CampaignOperationPriority =
  | 'critical'
  | 'warning'
  | 'ready'
  | 'routine';

export interface ICampaignOperationItem {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  /** Absent, with `ctaLabel`, when this browser has nothing to do about it. */
  readonly href?: string;
  readonly ctaLabel?: string;
  readonly priority: CampaignOperationPriority;
}

export interface ICampaignOperationsSummary {
  readonly unresolvedCount: number;
  readonly statusLabel: string;
  readonly items: readonly ICampaignOperationItem[];
}

/**
 * Aggregate summary the dashboard consumes.
 * Activity is intentionally absent — the FIFO must not type-check
 * back into Recent Activity.
 */
export interface IDashboardSummary {
  readonly campaignId: string;
  readonly campaignName: string;
  readonly forceSnapshot: IForceSnapshotSummary;
  readonly activeContract: IActiveContractSummary;
  readonly finances: IFinancesSummary;
  readonly operations: ICampaignOperationsSummary;
}

// =============================================================================
// Helpers
// =============================================================================

/**
 * Battles applied to the campaign for this contract, each counted once. The
 * audit keeps every battle a day advance applied; the recent outcomes also
 * hold those applied by hand, for a month.
 */
function countBattlesFought(
  campaign: ICampaign & IDailyBattleAuditExtensions,
  contractId: string,
): number {
  const battles = [
    ...(campaign.recentlyAppliedOutcomes ?? []),
    ...(campaign.dailyBattleAudit ?? []).flatMap((day) => day.matches),
  ];
  return new Set(
    battles
      .filter((battle) => battle.contractId === contractId)
      .map((battle) => battle.matchId),
  ).size;
}

/**
 * Extract the active contract's days-remaining count. The Wave-4
 * campaign-command extensions store the contract list on the campaign
 * object — the dashboard reads it through a defensive cast so this hook
 * remains decoupled from the exact extension shape.
 */
function extractActiveContractSummary(
  campaign: ICampaign | null,
): IActiveContractSummary {
  const contract = selectActiveContract(campaign);
  if (!campaign || !contract) {
    return { contract: null };
  }
  // The campaign-command extensions live in
  // packages/engine/src/types/campaign/CampaignCommandExtensions.ts; rather than couple this
  // hook to the full extension shape, we read defensively. The
  // <ActiveContractCard> only needs name/employer/deadline/completion.
  const endDate = contract.endDate ? new Date(contract.endDate) : null;
  // Surface the campaign's stored `deadlineDay` (already day-of-campaign).
  // The dashboard's "days remaining" is `max(0, deadline - currentDay)`.
  // currentDay is sourced from the day-advance summary; we approximate
  // here by reading campaign.currentDate against startedDate. For Wave
  // 6.1 the deadlineDay is treated as days-remaining directly.
  const daysRemaining =
    endDate && !Number.isNaN(endDate.getTime())
      ? Math.max(
          0,
          Math.ceil(
            (endDate.getTime() - campaign.currentDate.getTime()) /
              (24 * 60 * 60 * 1000),
          ),
        )
      : 0;
  const battlesFought = countBattlesFought(campaign, contract.id);
  return {
    contract: {
      id: contract.id,
      name: contract.name,
      employer: contract.employerId,
      daysRemaining,
      ...(contract.startDate &&
        !hasContractStarted(contract, campaign.currentDate) && {
          startsInDays: campaignDaysBetween(
            campaign.currentDate,
            new Date(contract.startDate),
          ),
        }),
      battlesFought,
      battlesTotal: Math.max(contract.scenarioIds.length, battlesFought),
    },
  };
}

/**
 * Compute the finances snapshot. Reads the campaign's Money balance and
 * estimates daily costs from the existing defaults shipped by
 * `dayReportTypes` (Wave 4) — salaries + maintenance + loan repayment.
 * The full daily-cost engine lives in `dailyCostsProcessor`; this hook
 * surfaces a quick estimate so the dashboard's "runway in days" lines
 * up roughly with the day-report breakdown.
 */
function extractFinancesSummary(
  campaign: ICampaign,
  pilotCount: number,
): IFinancesSummary {
  const balanceFormatted = campaign.finances.balance.format();
  const balanceAmount = campaign.finances.balance.amount;

  // Quick daily-cost estimate — the day-pipeline's dailyCostsProcessor
  // (see packages/play/src/lib/campaign/dayReportTypes.ts) uses
  // DEFAULT_DAILY_SALARY = 50 per pilot and
  // DEFAULT_DAILY_MAINTENANCE = 100 per unit. The dashboard surfaces
  // those numbers as a quick projection; the authoritative figures
  // come from the day report after an advance.
  const dailyCost = selectDailyCostProjection(campaign, pilotCount);
  const dailySalariesAmount = dailyCost.salaries;
  const dailyMaintenanceAmount = dailyCost.maintenance;
  // Loan repayment is part of `dailyCostsProcessor` output; quick-estimate
  // it as zero here — the dashboard's day-advance card surfaces the
  // authoritative number after the next advance.
  const dailyLoanRepaymentAmount = dailyCost.loanRepayment;
  const dailyTotalAmount = dailyCost.total;
  const runwayDays =
    dailyTotalAmount === 0
      ? Number.POSITIVE_INFINITY
      : Math.max(0, Math.floor(balanceAmount / dailyTotalAmount));

  return {
    balanceFormatted,
    dailySalariesAmount,
    dailyMaintenanceAmount,
    dailyLoanRepaymentAmount,
    dailyTotalAmount,
    runwayDays,
  };
}

/**
 * Force snapshot — counts only. Detailed roster + mech bay state stay
 * on the relevant sub-routes; this just shows the headline numbers.
 */
export function extractForceSnapshot(
  campaign: ICampaign | null,
  _rosterUnits: readonly IRosterUnitProjection[] = [],
  rosterPilots: readonly ICampaignRosterEntry[] = [],
): IForceSnapshotSummary {
  if (!campaign) {
    return {
      mechCount: 0,
      pilotCount: 0,
      injuredPilotCount: 0,
      repairQueueDepth: 0,
      unitsInRepair: 0,
    };
  }
  const extended = campaign as ICampaign & {
    repairBay?: { tickets?: readonly { readonly unitId: string }[] };
  };
  const rootForce = campaign.forces.get(campaign.rootForceId);
  const openTickets =
    campaign.repairQueue?.filter(isActiveRepairTicket) ??
    extended.repairBay?.tickets ??
    [];
  return {
    mechCount: rootForce ? getAllUnits(rootForce, campaign.forces).length : 0,
    pilotCount: rosterPilots.length,
    injuredPilotCount: rosterPilots.filter(isRosterPilotRecovering).length,
    repairQueueDepth: openTickets.length,
    unitsInRepair: new Set(openTickets.map(({ unitId }) => unitId)).size,
  };
}

function countOpenSalvageAllocations(campaign: ICampaign | null): number {
  if (!campaign?.salvageAllocations) {
    return 0;
  }

  return Object.values(campaign.salvageAllocations).filter(
    (allocation) => allocation && !allocation.processed,
  ).length;
}

function buildCampaignOperationsSummary(
  campaign: ICampaign,
  forceSnapshot: IForceSnapshotSummary,
  activeContract: IActiveContractSummary,
  finances: IFinancesSummary,
  queuedOutcomes: readonly ICombatOutcome[],
  canUseGmControls: boolean,
): ICampaignOperationsSummary {
  const pendingBattleCount = queuedOutcomes.length;
  const campaignHref = `/gameplay/campaigns/${campaign.id}`;
  const salvageCount = countOpenSalvageAllocations(campaign);
  const gmEventCount = campaign.gmInterventionEvents?.length ?? 0;
  const items: ICampaignOperationItem[] = [];

  if (pendingBattleCount > 0) {
    items.push({
      id: 'pending-battle-outcomes',
      title: 'Battle Outcome Waiting',
      ...(canUseGmControls
        ? {
            detail:
              pendingBattleCount === 1
                ? '1 battle result is applied when the day advances.'
                : `${pendingBattleCount} battle results are applied when the day advances.`,
            href: `${campaignHref}/gm-ledger`,
            ctaLabel: 'Open GM Ledger',
          }
        : {
            detail:
              pendingBattleCount === 1
                ? '1 result waits for the host to apply it.'
                : `${pendingBattleCount} results wait for the host to apply them.`,
          }),
      priority: 'critical',
    });
  }

  const waiting = battlesAwaitingAnswer(campaign, queuedOutcomes)
    .flatMap(({ contract, open }) =>
      open.map(({ dueOn }) => ({ name: contract.name, dueOn })),
    )
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  if (waiting.length > 0) {
    const [{ name, dueOn }] = waiting;
    items.push({
      id: 'contract-battle',
      title: 'Contract Battle Waiting',
      detail: `${name}: the last day to fight is ${dueOn}${
        waiting.length === 1 ? '' : ` (${waiting.length} battles open)`
      }.`,
      href: `${campaignHref}/missions`,
      ctaLabel: 'Open Missions',
      priority:
        dueOn <= campaignDay(campaign.currentDate) ? 'critical' : 'warning',
    });
  }

  if (salvageCount > 0) {
    items.push({
      id: 'salvage-review',
      title: 'Salvage Review',
      detail: `${salvageCount} allocation${
        salvageCount === 1 ? '' : 's'
      } still need accept, decline, or GM correction.`,
      href: `${campaignHref}/salvage`,
      ctaLabel: 'Review Salvage',
      priority: 'warning',
    });
  }

  if (forceSnapshot.repairQueueDepth > 0) {
    items.push({
      id: 'repair-queue',
      title: 'Repair Queue Active',
      detail: `${forceSnapshot.repairQueueDepth} repair ticket${
        forceSnapshot.repairQueueDepth === 1 ? '' : 's'
      } can affect mission readiness and operating cost.`,
      href: `${campaignHref}/repair-bay`,
      ctaLabel: 'Open Repair Bay',
      priority: 'warning',
    });
  }

  if (forceSnapshot.injuredPilotCount > 0) {
    items.push({
      id: 'medical-attention',
      title: 'Pilots Need Medical Attention',
      detail: `${forceSnapshot.injuredPilotCount} injured pilot${
        forceSnapshot.injuredPilotCount === 1 ? '' : 's'
      } may block assignments or require recovery time.`,
      href: `${campaignHref}/medical-bay`,
      ctaLabel: 'Open Medical Bay',
      priority: 'warning',
    });
  }

  if (Number.isFinite(finances.runwayDays) && finances.runwayDays <= 14) {
    items.push({
      id: 'finance-runway',
      title: 'Funds Running Low',
      detail: `${plural(finances.runwayDays, 'day')} of money left at the current daily costs.`,
      href: `${campaignHref}/finances`,
      ctaLabel: 'Review Finances',
      priority: finances.runwayDays <= 7 ? 'critical' : 'warning',
    });
  }

  if (!activeContract.contract) {
    items.push({
      id: 'choose-contract',
      title: 'Choose a Contract',
      detail: 'A contract brings battles and pay.',
      href: `${campaignHref}/contract-market`,
      ctaLabel: 'Browse Contracts',
      priority: 'ready',
    });
  }

  if (gmEventCount > 0) {
    items.push({
      id: 'gm-audit-review',
      title: 'GM Corrections',
      detail: `${gmEventCount} approved correction${
        gmEventCount === 1 ? '' : 's'
      } can be reviewed without exposing private GM reasoning.`,
      href: `${campaignHref}/gm-ledger`,
      ctaLabel: 'Review Ledger',
      priority: 'routine',
    });
  }

  const unresolvedCount = items.filter(
    (item) => item.priority === 'critical' || item.priority === 'warning',
  ).length;

  return {
    unresolvedCount,
    statusLabel:
      unresolvedCount === 0
        ? 'No blockers'
        : `${unresolvedCount} attention item${unresolvedCount === 1 ? '' : 's'}`,
    items,
  };
}

// =============================================================================
// Hook
// =============================================================================

/**
 * Public selector — returns the aggregated summary for the active
 * campaign. The hook reads from the campaign store synchronously and
 * memoizes by the campaign's identity so re-renders that don't change
 * the relevant slice are no-ops downstream.
 *
 * Activity rows are not on this snapshot. The card reads
 * `useCampaignActivityFeed` so the browser FIFO cannot type-check
 * back into Recent Activity.
 */
export function useCampaignDashboardSummary(): IDashboardSummary | null {
  const store = useCampaignStore();
  const campaign = useStore(store, (state) => state.campaign);
  const pendingBattleOutcomes = useStore(
    store,
    (state) => state.pendingBattleOutcomes,
  );
  const rosterUnits = useCampaignRosterStore((state) => state.units);
  const rosterPilots = useCampaignRosterStore((state) => state.pilots);
  const hostsSession = useHostsCoopSession(campaign?.coopSession);
  // A planet's cost reduction in the daily costs is read from the star map.
  const { map } = useStarMap(
    campaign?.options.usePlanetaryCostReductions === true,
  );

  return useMemo<IDashboardSummary | null>(() => {
    // The maintenance forecast reads the star map, so a loaded map redoes it.
    void map;
    if (!campaign) return null;
    const forceSnapshot = extractForceSnapshot(
      campaign,
      rosterUnits,
      rosterPilots,
    );
    const activeContract = extractActiveContractSummary(campaign);
    const finances = extractFinancesSummary(
      campaign,
      selectBillablePilotCount(rosterPilots),
    );

    return {
      campaignId: campaign.id,
      campaignName: campaign.name,
      forceSnapshot,
      activeContract,
      finances,
      operations: buildCampaignOperationsSummary(
        campaign,
        forceSnapshot,
        activeContract,
        finances,
        pendingBattleOutcomes,
        canUseCampaignGmControls(campaign.coopSession, hostsSession),
      ),
    };
    // Campaign identity plus the slices the other cards read. Activity
    // is no longer a summary dependency — the feed hook owns that slice.
  }, [
    campaign,
    map,
    hostsSession,
    pendingBattleOutcomes,
    rosterPilots,
    rosterUnits,
  ]);
}
