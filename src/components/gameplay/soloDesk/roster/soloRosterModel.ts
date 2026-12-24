/**
 * Read-only view of the desk roster. Every value comes from the server desk;
 * a missing saved value stays "not recorded" and is never counted as damage.
 */
import type { MissionReadinessUnitStatus } from '@/lib/campaign/readiness/selectUnitReadiness';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { SerializedCampaignRosterEntry } from '@/types/campaign/SerializedCampaign';
import type {
  ISoloOperationDesk,
  ISoloRosterUnit,
} from '@/types/campaign/SoloOperations';

import {
  pilotStatusDisplayLabel,
  repairStatusDisplayLabel,
  repairWorkLabel,
  unitLocationDisplayLabel,
} from '@/components/campaign/campaignStatusLabels';
import { crewOf } from '@/lib/campaign/personnel/pilotSeats';
import { isActiveRepairTicket } from '@/lib/campaign/repair/repairTicketLifecycle';
import { formatTechHours } from '@/lib/campaign/repair/techHours';
import { plural } from '@/utils/formatting/plural';
import {
  isSmallUnitRecord,
  isTrooperLocation,
} from '@/utils/gameplay/infantry/smallUnitLocations';

export interface IConditionMeasure {
  readonly key: string;
  readonly label: string;
  readonly current: number | null;
  readonly limit: number | null;
}

export interface IConditionGroup {
  readonly rows: readonly IConditionMeasure[];
  readonly summary: string;
}

export type RosterCondition =
  | { readonly kind: 'unrecorded' }
  | {
      readonly kind: 'recorded';
      readonly armor: IConditionGroup;
      readonly structure: IConditionGroup;
      /** A platoon's or squad's structure is its troopers. */
      readonly structureLabel: 'Structure' | 'Troopers';
      readonly ammo: IConditionGroup;
      readonly destroyedLocations: readonly string[];
      readonly destroyedComponents: readonly string[];
      readonly heatEnd: number;
    };

export interface IRosterUnitView {
  readonly entry: ISoloRosterUnit;
  readonly pilotId?: string;
  readonly pilot?: SerializedCampaignRosterEntry;
  /** A vehicle's people besides its driver. */
  readonly crew: readonly SerializedCampaignRosterEntry[];
  readonly forces: readonly string[];
  readonly condition: RosterCondition;
  readonly repairs: readonly IRepairTicket[];
}

export interface IRosterView {
  readonly units: readonly IRosterUnitView[];
  readonly reserve: readonly SerializedCampaignRosterEntry[];
  readonly unlinkedRepairs: readonly IRepairTicket[];
  readonly counts: Readonly<Record<MissionReadinessUnitStatus, number>>;
  readonly activeRepairs: number;
}

export const ELIGIBILITY_LABEL: Record<MissionReadinessUnitStatus, string> = {
  eligible: 'Eligible',
  risky: 'Eligible With Risk',
  blocked: 'Not Eligible',
};

export function pilotStatusLabel(pilot: SerializedCampaignRosterEntry): string {
  return pilotStatusDisplayLabel(pilot.status);
}

/**
 * The chassis and variant to show after a unit's name, or empty when the name
 * already carries them. A nickname that differs keeps its chassis beside it.
 */
export function variantSuffix(
  unitName: string,
  chassisVariant: string,
): string {
  return unitName.includes(chassisVariant) ? '' : chassisVariant;
}

export { plural };

function measures(
  current: Readonly<Record<string, number>>,
  limits: Readonly<Record<string, number>> | undefined,
  label: (key: string) => string,
): IConditionMeasure[] {
  const keys = [...Object.keys(limits ?? {}), ...Object.keys(current)];
  return [...new Set(keys)].map((key) => ({
    key,
    label: label(key),
    current: Object.hasOwn(current, key) ? current[key] : null,
    limit: limits && Object.hasOwn(limits, key) ? limits[key] : null,
  }));
}

export function isBelowLimit(row: IConditionMeasure): boolean {
  return row.current !== null && row.limit !== null && row.current < row.limit;
}

function group(
  rows: readonly IConditionMeasure[],
  noun: string,
  limitsRecorded: boolean,
): IConditionGroup {
  const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
  const compared = rows.filter((r) => r.current !== null && r.limit !== null);
  const unlimited = rows.filter((r) => r.current !== null && r.limit === null);
  const unrecorded = rows.filter((r) => r.current === null);
  const below = compared.filter(isBelowLimit).length;
  const parts: string[] = [];
  if (compared.length > 0)
    parts.push(
      `${sum(compared.map((r) => r.current ?? 0))} of ${sum(compared.map((r) => r.limit ?? 0))}`,
    );
  if (below > 0) parts.push(`${plural(below, noun)} below limit`);
  if (unlimited.length > 0) {
    if (compared.length === 0)
      parts.push(String(sum(unlimited.map((r) => r.current ?? 0))));
    parts.push('limit not recorded');
  }
  if (unrecorded.length > 0 && parts.length > 0)
    parts.push(`${plural(unrecorded.length, noun)} not recorded`);
  const summary =
    parts.length > 0
      ? parts.join(' · ')
      : rows.length === 0 && limitsRecorded
        ? 'None'
        : 'Not recorded';
  return { rows, summary };
}

function condition(unit: ISoloRosterUnit): RosterCondition {
  const state = unit.condition;
  if (!state) return { kind: 'unrecorded' };
  // Limits for another roster id are not this unit's limits.
  const limits =
    unit.limits && unit.limits.unitId === state.unitId
      ? unit.limits
      : undefined;
  const recorded = limits !== undefined;
  return {
    kind: 'recorded',
    armor: group(
      measures(
        state.currentArmorPerLocation,
        limits?.maxArmorPerLocation,
        unitLocationDisplayLabel,
      ),
      'location',
      recorded,
    ),
    structureLabel: isSmallUnitRecord(state.currentStructurePerLocation)
      ? 'Troopers'
      : 'Structure',
    structure: group(
      measures(
        state.currentStructurePerLocation,
        limits?.maxStructurePerLocation,
        unitLocationDisplayLabel,
      ),
      'location',
      recorded,
    ),
    ammo: group(
      measures(state.ammoRemaining, limits?.maxAmmoPerBin, (key) => key),
      'bin',
      recorded,
    ),
    destroyedLocations: state.destroyedLocations.map(unitLocationDisplayLabel),
    destroyedComponents: state.destroyedComponents.map(
      (c) => `${c.name} (${unitLocationDisplayLabel(c.location)})`,
    ),
    heatEnd: state.heatEnd,
  };
}

export function repairKindLabel(ticket: IRepairTicket): string {
  return repairWorkLabel(ticket);
}

export function repairStatusLabel(ticket: IRepairTicket): string {
  return repairStatusDisplayLabel(ticket.status);
}

export function repairTarget(ticket: IRepairTicket): string {
  const parts: string[] = [];
  if (ticket.componentName) parts.push(ticket.componentName);
  if (ticket.location) parts.push(unitLocationDisplayLabel(ticket.location));
  if (ticket.ammoBinId) parts.push(`Bin ${ticket.ammoBinId}`);
  if (ticket.pointsToRestore !== undefined)
    parts.push(
      plural(
        ticket.pointsToRestore,
        ticket.kind === 'structure' && isTrooperLocation(ticket.location ?? '')
          ? 'trooper'
          : 'point',
      ),
    );
  return parts.join(' · ');
}

export function repairHours(ticket: IRepairTicket): string {
  const left = ticket.remainingHours ?? ticket.expectedHours;
  return `${formatTechHours(left)} of ${formatTechHours(ticket.expectedHours)} h left`;
}

export function unmatchedParts(ticket: IRepairTicket): number {
  return ticket.partsRequired
    .filter((part) => !part.matched)
    .reduce((sum, part) => sum + part.quantity, 0);
}

export function buildRosterView(desk: ISoloOperationDesk): IRosterView {
  const pilots = new Map(desk.pilots.map((p) => [p.pilotId, p]));
  const repairs = desk.repairs.filter(isActiveRepairTicket);
  const unitIds = new Set(desk.units.map((u) => u.unit.unitId));
  const assigned = new Set(desk.units.flatMap((u) => crewOf(u.unit)));
  const counts = { eligible: 0, risky: 0, blocked: 0 };
  const units = desk.units.map((entry) => {
    const { unitId, pilotId } = entry.unit;
    counts[entry.status] += 1;
    return {
      entry,
      pilotId,
      pilot: pilotId ? pilots.get(pilotId) : undefined,
      crew: (entry.unit.crewIds ?? []).flatMap((id) => pilots.get(id) ?? []),
      forces: desk.forces
        .filter((force) => force.unitIds.includes(unitId))
        .map((force) => force.name),
      condition: condition(entry),
      repairs: repairs.filter((ticket) => ticket.unitId === unitId),
    };
  });
  return {
    units,
    reserve: desk.pilots.filter((p) => !assigned.has(p.pilotId)),
    unlinkedRepairs: repairs.filter((t) => !unitIds.has(t.unitId)),
    counts,
    activeRepairs: repairs.length,
  };
}
