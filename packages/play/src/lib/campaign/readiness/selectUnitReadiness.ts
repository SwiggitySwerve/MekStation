import type { CampaignAuthorityMode } from '@/lib/campaign/authority/campaignAuthorityMode';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRepairBayItem } from '@/types/campaign/CampaignInventory';
import type { ICampaignInventory } from '@/types/campaign/CampaignInventory';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { ICampaignRosterUnit } from '@/types/campaign/CampaignSync';
import type { IRefitOrder } from '@/types/campaign/Refit';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';
import type {
  IMissionReadinessReason,
  IUnitReadiness,
  MissionReadinessReasonSeverity,
  MissionReadinessUnitStatus,
} from '@/types/campaign/UnitReadiness';

import { projectRepairBay } from '@/lib/campaign/inventory/projectCampaignInventory';
import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import { guardUnitIds } from '@/lib/campaign/prisoners/guardDuty';
import { isActiveRefitOrder } from '@/lib/campaign/refit/refitPipeline';
import { isActiveRepairTicket } from '@/lib/campaign/repair/repairTicketLifecycle';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';
import { whyUnitStaysHome } from '@/types/campaign/unitStaysHome';

export type {
  IMissionReadinessReason,
  IUnitReadiness,
  MissionReadinessReasonSeverity,
  MissionReadinessUnitStatus,
};

export type ReadinessPilot = Pick<
  ICampaignRosterEntry,
  'pilotId' | 'pilotName' | 'status' | 'departureReason'
>;

export type ReadinessAuthority =
  | { readonly kind: 'snapshot' }
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'journal';
      readonly units: Readonly<Record<string, ICampaignRosterUnit['status']>>;
    }
  | { readonly kind: 'blocked'; readonly reason: string };

/** Transport only the public unit statuses from an already-resolved authority. */
export function projectReadinessAuthority(
  mode: CampaignAuthorityMode,
  units: Readonly<Record<string, Pick<ICampaignRosterUnit, 'status'>>> = {},
): ReadinessAuthority {
  return mode.kind === 'journal'
    ? {
        kind: 'journal',
        units: Object.fromEntries(
          Object.entries(units).map(([id, unit]) => [id, unit.status]),
        ),
      }
    : mode;
}

export const SNAPSHOT_READINESS_AUTHORITY: ReadinessAuthority = Object.freeze({
  kind: 'snapshot',
});

export type ReadinessCampaignFacts = Partial<
  Pick<ICampaign, 'unitCombatStates' | 'unitMaxStates' | 'repairQueue'>
> & {
  readonly refitOrders?: readonly Pick<IRefitOrder, 'unitId' | 'status'>[];
  readonly campaignInventory?: Pick<ICampaignInventory, 'repairBay'>;
  /** The campaign's forces, or the pairs of its saved body. */
  readonly forces?: Parameters<typeof guardUnitIds>[0];
};

export interface ISelectUnitReadinessInput {
  readonly unit: IRosterUnitProjection;
  readonly pilot?: ReadinessPilot;
  readonly pilots?: readonly ReadinessPilot[];
  readonly campaign?: ReadinessCampaignFacts | null;
  readonly combatState?: IUnitCombatState;
  readonly maxState?: IUnitMaxState;
  readonly authority?: ReadinessAuthority;
  readonly repairTickets?: readonly IRepairBayItem[];
  readonly baseCampaignHref?: string;
}

function repairDetailHref(
  baseCampaignHref: string | undefined,
  unitId: string,
): string | undefined {
  if (!baseCampaignHref) return undefined;
  return `${baseCampaignHref}/repair-bay?unit=${encodeURIComponent(unitId)}`;
}

/** Opens the Personnel page with this unit's seats on top. */
export function pilotAssignmentHref(
  baseCampaignHref: string | undefined,
  unitId: string,
): string | undefined {
  if (!baseCampaignHref) return undefined;
  return `${baseCampaignHref}/personnel?intent=assign-pilot&unit=${encodeURIComponent(unitId)}`;
}

export function readinessStatusFromReasons(
  reasons: readonly IMissionReadinessReason[],
): MissionReadinessUnitStatus {
  if (reasons.some((reason) => reason.severity === 'blocker')) {
    return 'blocked';
  }
  if (reasons.some((reason) => reason.severity === 'warning')) {
    return 'risky';
  }
  return 'eligible';
}

const WEAR = { Ready: 0, Damaged: 1, Destroyed: 2 } as const;

/**
 * A battle fought in the browser is written to the combat state and not to the
 * journal, whose status can lag it. Neither revives what the other lost.
 */
function worse(
  journal: IRosterUnitProjection['readiness'],
  condition: IRosterUnitProjection['readiness'] = 'Ready',
): IRosterUnitProjection['readiness'] {
  return WEAR[condition] > WEAR[journal] ? condition : journal;
}

/** Per-unit campaign readiness; catalog and mission limits belong to the caller. */
export function selectUnitReadiness({
  unit,
  pilot: assignedPilot,
  pilots = [],
  campaign,
  combatState,
  maxState,
  repairTickets: tickets,
  authority = SNAPSHOT_READINESS_AUTHORITY,
  baseCampaignHref,
}: ISelectUnitReadinessInput): IUnitReadiness {
  const reasons: IMissionReadinessReason[] = [];
  const pilot =
    assignedPilot ?? pilots.find((entry) => entry.pilotId === unit.pilotId);
  const state = combatState ?? campaign?.unitCombatStates?.[unit.unitId];
  const maxima = maxState ?? campaign?.unitMaxStates?.[unit.unitId];
  const journalStatus =
    authority.kind === 'journal' ? authority.units[unit.unitId] : undefined;
  const journalReadiness =
    journalStatus === 'operational'
      ? 'Ready'
      : journalStatus === 'damaged'
        ? 'Damaged'
        : 'Destroyed';
  const condition = state && deriveRosterReadiness(state, maxima);
  let readiness =
    authority.kind === 'journal'
      ? worse(journalReadiness, condition)
      : (condition ?? unit.readiness);
  // With no maxima, an old armor-only damage cache cannot be disproved.
  if (
    authority.kind !== 'journal' &&
    state &&
    !maxima &&
    readiness === 'Ready' &&
    unit.readiness === 'Damaged'
  )
    readiness = 'Damaged';
  const bay =
    campaign?.repairQueue !== undefined
      ? projectRepairBay(campaign.repairQueue)
      : (tickets ?? campaign?.campaignInventory?.repairBay ?? []);
  const repairTickets = bay.filter(
    (ticket) => ticket.unitId === unit.unitId && isActiveRepairTicket(ticket),
  );
  if (authority.kind === 'loading')
    reasons.push({
      code: 'readiness_authority_loading',
      severity: 'blocker',
      subjectId: unit.unitId,
      message: 'Readiness authority is loading.',
    });
  if (authority.kind === 'blocked')
    reasons.push({
      code: 'readiness_authority_unavailable',
      severity: 'blocker',
      subjectId: unit.unitId,
      message: 'Readiness authority is unavailable.',
    });
  if (authority.kind === 'journal' && journalStatus === undefined)
    reasons.push({
      code: 'unit_record_missing',
      severity: 'blocker',
      subjectId: unit.unitId,
      message: "This unit is no longer in the campaign's roster.",
    });
  const blockingRepairTickets = repairTickets.filter(
    (ticket) => ticket.status === 'in-progress',
  );
  const staysHome = state && whyUnitStaysHome(state, maxima);
  if (readiness === 'Destroyed') {
    reasons.push({
      code: 'unit_destroyed',
      severity: 'blocker',
      subjectId: unit.unitId,
      ...(state?.leftOnField
        ? { message: 'Unit was left on the battlefield and is lost.' }
        : {
            message: 'Unit is destroyed and cannot deploy.',
            actionLabel: 'Open Repair Detail',
            actionHref: repairDetailHref(baseCampaignHref, unit.unitId),
          }),
    });
  } else if (staysHome) {
    reasons.push({
      code: 'unit_stays_home',
      severity: 'blocker',
      subjectId: unit.unitId,
      message: staysHome,
      actionLabel: 'Open Repair Detail',
      actionHref: repairDetailHref(baseCampaignHref, unit.unitId),
    });
  } else if (readiness === 'Damaged') {
    reasons.push({
      code: 'unit_damaged',
      severity: 'warning',
      subjectId: unit.unitId,
      message: 'Unit is damaged; launch is allowed but carries risk.',
      actionLabel: 'Review Repair Detail',
      actionHref: repairDetailHref(baseCampaignHref, unit.unitId),
    });
  }

  if (unit.pilotId) {
    if (!pilot) {
      reasons.push({
        code: 'pilot_record_missing',
        severity: 'blocker',
        subjectId: unit.unitId,
        message: `Assigned pilot ${unit.pilotId} is missing from the campaign roster.`,
      });
    } else if (!isRosterPilotDeployable(pilot)) {
      reasons.push({
        code: 'pilot_unavailable',
        severity: 'blocker',
        subjectId: unit.unitId,
        message: `${pilot.pilotName} ${pilot.departureReason ? `has ${pilot.departureReason}` : `is ${pilot.status === CampaignPilotStatus.OnLeave ? 'on leave' : pilot.status}`} and cannot deploy.`,
      });
    }
  } else {
    reasons.push({
      code: 'pilot_unassigned',
      severity: 'blocker',
      subjectId: unit.unitId,
      // Direct imperative — the old "if pilot rules apply" hedge read as the
      // app being unsure of its own rules (re-audit DC-06).
      message: 'No pilot assigned. Assign one before launch.',
      actionLabel: 'Assign Pilot',
      actionHref: pilotAssignmentHref(baseCampaignHref, unit.unitId),
    });
  }

  if (guardUnitIds(campaign?.forces).has(unit.unitId)) {
    reasons.push({
      code: 'guard_duty',
      severity: 'blocker',
      subjectId: unit.unitId,
      message: 'Unit is on guard duty with a security force and cannot deploy.',
    });
  }

  if (
    campaign?.refitOrders?.some(
      (order) => order.unitId === unit.unitId && isActiveRefitOrder(order),
    )
  ) {
    reasons.push({
      code: 'refit_in_progress',
      severity: 'blocker',
      subjectId: unit.unitId,
      message: 'Unit is being refit and cannot deploy.',
    });
  }

  if (blockingRepairTickets.length > 0) {
    reasons.push({
      code: 'repair_blocking',
      severity: 'blocker',
      subjectId: unit.unitId,
      message: `${blockingRepairTickets.length} repair ticket${
        blockingRepairTickets.length === 1 ? '' : 's'
      } must be resolved before deployment.`,
      actionLabel: 'Open Repair Detail',
      actionHref: repairDetailHref(baseCampaignHref, unit.unitId),
    });
  } else if (repairTickets.length > 0) {
    reasons.push({
      code: 'repair_queued',
      severity: 'warning',
      subjectId: unit.unitId,
      message: `${repairTickets.length} repair ticket${
        repairTickets.length === 1 ? '' : 's'
      } remain queued for this unit.`,
      actionLabel: 'Review Repair Detail',
      actionHref: repairDetailHref(baseCampaignHref, unit.unitId),
    });
  }

  // "Launch is allowed" is untrue while anything blocks the unit.
  const blocked = reasons.some(({ severity }) => severity === 'blocker');
  const shown = blocked
    ? reasons.filter(({ code }) => code !== 'unit_damaged')
    : reasons;
  return {
    unit: readiness === unit.readiness ? unit : { ...unit, readiness },
    readiness,
    status: readinessStatusFromReasons(shown),
    reasons: shown,
    repairTicketCount: repairTickets.length,
    blockingRepairTicketCount: blockingRepairTickets.length,
  };
}
