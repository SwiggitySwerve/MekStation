import type { IRepairBayItem } from '@/types/campaign/CampaignInventory';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IMission } from '@/types/campaign/Mission';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { ParsedRosterUnitSource } from '@/types/campaign/RosterUnitSource';

import {
  type CanonicalCombatCatalogSnapshot,
  admitCanonicalExactReference,
} from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { isActiveRepairTicket } from '@/lib/campaign/repair/repairTicketLifecycle';
import { parseRosterUnitSource } from '@/types/campaign/RosterUnitSource';

import type { AirRefusals } from './airReadiness';

import { unstartedContractRefusal } from '../contracts/contractArrival';
import {
  type IAssignedDesignAdmissions,
  assignedDesignVerdictFor,
  hasPendingAssignedDesigns,
} from './assignedDesignVerdict';
import {
  selectUnitReadiness,
  readinessStatusFromReasons,
  type IMissionReadinessReason,
  type MissionReadinessUnitStatus,
  type ReadinessCampaignFacts,
  type ReadinessAuthority,
} from './selectUnitReadiness';
export type {
  IMissionReadinessReason,
  MissionReadinessUnitStatus,
  MissionReadinessReasonSeverity,
} from './selectUnitReadiness';

export interface IMissionReadinessUnitProjection {
  readonly unit: IRosterUnitProjection;
  readonly status: MissionReadinessUnitStatus;
  readonly selected: boolean;
  /** Already sent to this battle, so it cannot be taken off. */
  readonly committed?: boolean;
  readonly parsedSource: ParsedRosterUnitSource;
  readonly pilotName?: string;
  readonly pilotStatus?: ICampaignRosterEntry['status'];
  readonly repairTicketCount: number;
  readonly blockingRepairTicketCount: number;
  readonly reasons: readonly IMissionReadinessReason[];
}

export interface IMissionReadinessProjection {
  readonly campaignId: string;
  readonly missionId: string;
  readonly missionName: string;
  readonly selectedRosterUnitIds: readonly string[];
  readonly eligibleUnitIds: readonly string[];
  readonly riskyUnitIds: readonly string[];
  readonly blockedUnitIds: readonly string[];
  readonly units: readonly IMissionReadinessUnitProjection[];
  readonly selectedUnits: readonly IMissionReadinessUnitProjection[];
  readonly unresolvedBlockers: readonly IMissionReadinessReason[];
  readonly warnings: readonly IMissionReadinessReason[];
  readonly canLaunch: boolean;
  readonly loading?: boolean;
  readonly catalogStatus?: CanonicalCombatCatalogSnapshot['status'];
}

export interface BuildMissionReadinessProjectionInput {
  readonly campaignId: string;
  readonly mission: IMission | undefined;
  /** The campaign's day, on which a contract may not have started yet. */
  readonly today?: Date;
  readonly units: readonly IRosterUnitProjection[];
  readonly pilots?: readonly ICampaignRosterEntry[];
  readonly repairBay?: readonly IRepairBayItem[];
  readonly selectedRosterUnitIds?: readonly string[];
  /** Units at the battle from the start; only they are ticked beforehand. */
  readonly present?: ReadonlySet<string>;
  /** Units that cannot reach this battle, and why. */
  readonly unreachable?: ReadonlyMap<string, string>;
  /**
   * Units already sent to this battle. They cannot be taken off, and one that
   * can no longer fight stays behind.
   */
  readonly committed?: ReadonlySet<string>;
  readonly catalog?: CanonicalCombatCatalogSnapshot;
  /** Stored-copy verdicts for catalog misses (`useAssignedDesignAdmissions`). */
  readonly assignedDesigns?: IAssignedDesignAdmissions;
  readonly campaign?: ReadinessCampaignFacts | null;
  readonly authority?: ReadinessAuthority;
  /** Units the battle's air would kill; null while that is being read. */
  readonly airRefusals?: AirRefusals | null;
  readonly baseCampaignHref?: string;
}

const MIN_UNITS = 1;
/** A battle takes a company of the player's units; MekHQ has no limit. */
export const MISSION_UNIT_LIMIT = 12;
/** Units ticked before the player chooses: a lance. */
const PRESELECTED_UNITS = 4;

function uniqueIds(ids: readonly string[]): readonly string[] {
  return Array.from(new Set(ids));
}

function buildUnitProjection({
  unit,
  selected,
  pilot,
  repairTickets,
  catalog,
  assignedDesigns,
  campaignId,
  baseCampaignHref,
  campaign,
  authority,
  airRefusal,
  unreachable,
}: {
  readonly unit: IRosterUnitProjection;
  readonly selected: boolean;
  readonly pilot: ICampaignRosterEntry | undefined;
  readonly repairTickets: readonly IRepairBayItem[];
  readonly catalog?: CanonicalCombatCatalogSnapshot;
  readonly assignedDesigns?: IAssignedDesignAdmissions;
  readonly campaignId: string;
  readonly baseCampaignHref: string | undefined;
  readonly campaign?: ReadinessCampaignFacts | null;
  readonly authority?: ReadinessAuthority;
  readonly airRefusal?: string;
  readonly unreachable?: string;
}): IMissionReadinessUnitProjection {
  const reasons: IMissionReadinessReason[] = [];
  const parsedSource = parseRosterUnitSource(unit.unitSource);
  const admission = admitCanonicalExactReference({
    parsed: parsedSource,
    unitRef: unit.unitRef,
    catalog,
    unitId: unit.unitId,
    unitName: unit.unitName,
    assigned: assignedDesignVerdictFor(assignedDesigns, campaignId, unit),
  });
  if (!admission.admitted) reasons.push(admission.blocker);
  const readiness = selectUnitReadiness({
    unit,
    pilot,
    repairTickets,
    baseCampaignHref,
    campaign,
    authority,
  });
  reasons.push(...readiness.reasons);
  if (airRefusal)
    reasons.push({
      code: 'unsurvivable_air',
      severity: 'blocker',
      subjectId: unit.unitId,
      message: airRefusal,
    });

  if (unreachable)
    reasons.push({
      code: 'cannot_reach_battle',
      severity: 'blocker',
      subjectId: unit.unitId,
      message: unreachable,
    });

  return {
    unit: readiness.unit,
    selected,
    parsedSource,
    pilotName: pilot?.pilotName,
    pilotStatus: pilot?.status,
    repairTicketCount: readiness.repairTicketCount,
    blockingRepairTicketCount: readiness.blockingRepairTicketCount,
    reasons,
    status: readinessStatusFromReasons(reasons),
  };
}

export function buildMissionReadinessProjection({
  campaignId,
  mission,
  today,
  units,
  pilots = [],
  repairBay = [],
  campaign,
  authority,
  selectedRosterUnitIds,
  present,
  unreachable,
  committed,
  catalog,
  assignedDesigns,
  airRefusals,
  baseCampaignHref,
}: BuildMissionReadinessProjectionInput): IMissionReadinessProjection {
  const pilotById = new Map(pilots.map((pilot) => [pilot.pilotId, pilot]));
  const repairTicketsByUnit = new Map<string, IRepairBayItem[]>();
  for (const ticket of repairBay.filter(isActiveRepairTicket)) {
    const bucket = repairTicketsByUnit.get(ticket.unitId);
    if (bucket) {
      bucket.push(ticket);
    } else {
      repairTicketsByUnit.set(ticket.unitId, [ticket]);
    }
  }

  const projected = units.map((unit) =>
    buildUnitProjection({
      unit,
      selected: false,
      pilot: unit.pilotId ? pilotById.get(unit.pilotId) : undefined,
      repairTickets: repairTicketsByUnit.get(unit.unitId) ?? [],
      catalog,
      assignedDesigns,
      campaignId,
      baseCampaignHref,
      campaign,
      authority,
      airRefusal: airRefusals?.get(unit.unitId),
      unreachable: unreachable?.get(unit.unitId),
    }),
  );
  const ready = projected.filter((unit) => unit.status !== 'blocked');
  const atBattle = ready.filter(({ unit }) => present?.has(unit.unitId));
  const chosenIds =
    selectedRosterUnitIds ??
    (atBattle.length > 0 ? atBattle : ready)
      .slice(0, PRESELECTED_UNITS)
      .map((unit) => unit.unit.unitId);
  const committedIds = ready
    .map(({ unit }) => unit.unitId)
    .filter((unitId) => committed?.has(unitId));
  const staysBehind = new Set(
    projected
      .filter(
        ({ unit, status }) =>
          status === 'blocked' && committed?.has(unit.unitId),
      )
      .map(({ unit }) => unit.unitId),
  );
  const selectedIds = uniqueIds([...chosenIds, ...committedIds]).filter(
    (unitId) => !unreachable?.has(unitId) && !staysBehind.has(unitId),
  );
  const selectedIdSet = new Set(selectedIds);
  const unitProjections = projected.map((unit) => ({
    ...unit,
    selected: selectedIdSet.has(unit.unit.unitId),
    ...(committedIds.includes(unit.unit.unitId) && { committed: true }),
  }));
  const unitById = new Map(
    unitProjections.map((projection) => [projection.unit.unitId, projection]),
  );
  const selectedUnits = selectedIds
    .map((unitId) => unitById.get(unitId))
    .filter(
      (projection): projection is IMissionReadinessUnitProjection =>
        projection !== undefined,
    );

  const unresolvedBlockers: IMissionReadinessReason[] = [];
  const unstarted = today && unstartedContractRefusal(mission, today);
  if (unstarted)
    unresolvedBlockers.push({
      code: 'contract_not_started',
      severity: 'blocker',
      message: unstarted,
    });
  const unknownSelectedUnitIds = selectedIds.filter(
    (unitId) => !unitById.has(unitId),
  );
  for (const unitId of unknownSelectedUnitIds) {
    unresolvedBlockers.push({
      code: 'selected_unit_missing',
      severity: 'blocker',
      subjectId: unitId,
      message: `Selected unit ${unitId} is missing from the campaign roster.`,
    });
  }
  if (selectedIds.length < MIN_UNITS) {
    unresolvedBlockers.push({
      code: 'roster_minimum',
      severity: 'blocker',
      message: `Select at least ${MIN_UNITS} deployable unit before launch.`,
    });
  }
  if (selectedIds.length > MISSION_UNIT_LIMIT) {
    unresolvedBlockers.push({
      code: 'roster_maximum',
      severity: 'blocker',
      message: `A battle takes at most ${MISSION_UNIT_LIMIT} of your units. Take ${selectedIds.length - MISSION_UNIT_LIMIT} off.`,
    });
  }
  for (const selectedUnit of selectedUnits) {
    unresolvedBlockers.push(
      ...selectedUnit.reasons.filter((reason) => reason.severity === 'blocker'),
    );
  }

  const warnings = selectedUnits.flatMap((unit) =>
    unit.reasons.filter((reason) => reason.severity === 'warning'),
  );
  const eligibleUnitIds = unitProjections
    .filter((unit) => unit.status === 'eligible')
    .map((unit) => unit.unit.unitId);
  const riskyUnitIds = unitProjections
    .filter((unit) => unit.status === 'risky')
    .map((unit) => unit.unit.unitId);
  const blockedUnitIds = unitProjections
    .filter((unit) => unit.status === 'blocked')
    .map((unit) => unit.unit.unitId);
  const canLaunch = unresolvedBlockers.length === 0 && airRefusals !== null;

  return {
    campaignId,
    missionId: mission?.id ?? 'mission-pending',
    missionName: mission?.name ?? 'Mission',
    selectedRosterUnitIds: selectedIds,
    eligibleUnitIds,
    riskyUnitIds,
    blockedUnitIds,
    units: unitProjections,
    selectedUnits,
    unresolvedBlockers,
    warnings,
    canLaunch,
    loading:
      airRefusals === null ||
      catalog?.status === 'loading' ||
      authority?.kind === 'loading' ||
      hasPendingAssignedDesigns(assignedDesigns),
    catalogStatus: catalog?.status,
  };
}

export function selectedRosterUnitsForLaunch(
  projection: IMissionReadinessProjection,
): readonly IRosterUnitProjection[] {
  return projection.selectedUnits.map((unit) => unit.unit);
}
