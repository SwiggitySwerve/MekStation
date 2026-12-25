import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ICampaignAuthoritativeState,
  ICampaignForceCommand,
  ICampaignRosterUnit,
} from '@/types/campaign/CampaignSync';
import type { IForce } from '@/types/campaign/Force';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { parseRosterUnitSource } from '@/types/campaign/RosterUnitSource';

import { campaignDaysBetween } from '../campaignCalendar';
import { isCompany } from '../campaignForces';

const READINESS_STATUS = {
  Ready: 'operational',
  Damaged: 'damaged',
  Destroyed: 'destroyed',
} as const;

export function buildCampaignAuthoritativeState(
  campaign: ICampaign,
  rosterUnits: readonly IRosterUnitProjection[] = [],
): ICampaignAuthoritativeState {
  const base = createEmptyCampaignState(campaign.id);
  const projected = projectRosterUnits(campaign.forces, rosterUnits);
  const forceCommand = projectForceCommand(campaign.forces);
  return {
    ...base,
    day: campaignDayFor(campaign),
    balance: readCampaignBalance(campaign),
    rosterUnits: projected,
    forceUnits: projectForceUnits(
      campaign.forces,
      new Set(Object.keys(projected)),
    ),
    ...(Object.keys(forceCommand).length > 0 && { forceCommand }),
    factionStanding: buildFactionStanding(campaign),
  };
}

/**
 * The chosen commander and the company of each force that has one, in force
 * id order. Empty when no force has either.
 */
export function projectForceCommand(
  forces: ReadonlyMap<string, IForce>,
): Readonly<Record<string, ICampaignForceCommand>> {
  const command: Record<string, ICampaignForceCommand> = {};
  const ordered = Array.from(forces.values()).sort((left, right) =>
    left.id.localeCompare(right.id),
  );
  for (const { id, commanderId, parentForceId } of ordered) {
    const parent = parentForceId ? forces.get(parentForceId) : undefined;
    const inCompany = parent !== undefined && isCompany(parent);
    if (commanderId === undefined && !inCompany) continue;
    command[id] = {
      ...(commanderId !== undefined && { commanderId }),
      ...(inCompany && { parentForceId }),
    };
  }
  return command;
}

/**
 * The roster as campaign events carry it. Without projections each unit a
 * force names stands in for itself; a projection needs a valid source and a
 * catalog reference.
 */
export function projectRosterUnits(
  forces: ReadonlyMap<string, IForce>,
  rosterUnits: readonly IRosterUnitProjection[],
): Readonly<Record<string, ICampaignRosterUnit>> {
  const units: Record<string, ICampaignRosterUnit> = {};
  if (rosterUnits.length === 0) {
    for (const force of Array.from(forces.values())) {
      for (const unitId of force.unitIds) {
        units[unitId] = { unitId, designation: unitId, status: 'operational' };
      }
    }
    return units;
  }
  const ordered = [...rosterUnits].sort((left, right) =>
    left.unitId.localeCompare(right.unitId),
  );
  for (const unit of ordered) {
    const parsed = parseRosterUnitSource(unit.unitSource);
    if (parsed.kind === 'invalid') {
      throw new Error(`${unit.unitName} has an invalid roster source`);
    }
    if (!unit.unitRef) {
      throw new Error(`${unit.unitName} is missing a catalog reference`);
    }
    units[unit.unitId] = {
      unitId: unit.unitId,
      designation: unit.unitName,
      status: READINESS_STATUS[unit.readiness],
      unitRef: unit.unitRef,
      unitSource: parsed.source,
      ...(unit.sourceVersion !== undefined
        ? { sourceVersion: unit.sourceVersion }
        : {}),
    };
  }
  return units;
}

/**
 * Unit ids by force, both in id order. Throws when a force names a unit
 * outside `rosterIds` or two forces name the same one.
 */
export function projectForceUnits(
  forces: ReadonlyMap<string, IForce>,
  rosterIds: ReadonlySet<string>,
): Readonly<Record<string, readonly string[]>> {
  const claimed = new Set<string>();
  const forceUnits: Record<string, readonly string[]> = {};
  const ordered = Array.from(forces.values()).sort((left, right) =>
    left.id.localeCompare(right.id),
  );
  for (const force of ordered) {
    const unitIds = [...force.unitIds].sort((left, right) =>
      left.localeCompare(right),
    );
    for (const unitId of unitIds) {
      if (!rosterIds.has(unitId)) {
        throw new Error(
          `Force ${force.id} references absent roster unit ${unitId}`,
        );
      }
      if (claimed.has(unitId)) {
        throw new Error(`Roster unit ${unitId} is in more than one force`);
      }
      claimed.add(unitId);
    }
    forceUnits[force.id] = unitIds;
  }
  return forceUnits;
}

function campaignDayFor(campaign: ICampaign): number {
  const currentTime = dateTimeFor(campaign.currentDate);
  const startTime = dateTimeFor(campaign.campaignStartDate) ?? currentTime;
  if (currentTime === null || startTime === null) {
    return 0;
  }
  return campaignDaysBetween(new Date(startTime), new Date(currentTime));
}

function dateTimeFor(value: Date | string | undefined): number | null {
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isFinite(time) ? time : null;
  }
  if (typeof value === 'string') {
    const time = new Date(value).getTime();
    return Number.isFinite(time) ? time : null;
  }
  return null;
}

function readCampaignBalance(campaign: ICampaign): number {
  const balance = campaign.finances.balance as unknown;
  if (
    typeof balance === 'object' &&
    balance !== null &&
    'amount' in balance &&
    typeof (balance as { amount: unknown }).amount === 'number'
  ) {
    return (balance as { amount: number }).amount;
  }
  return typeof balance === 'number' && Number.isFinite(balance) ? balance : 0;
}

function buildFactionStanding(
  campaign: ICampaign,
): Readonly<Record<string, number>> {
  const standing: Record<string, number> = {};
  for (const [factionId, value] of Object.entries(campaign.factionStandings)) {
    standing[factionId] = value.regard;
  }
  return standing;
}
