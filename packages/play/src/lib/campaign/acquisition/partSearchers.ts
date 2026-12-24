/**
 * Who looks for parts, and how many searches each has a day. MekHQ e7adc2c6f
 * ForceHumanResources.java:1724-1788 (getLogisticsPersonnel) and
 * ProcurementPersonnelPick.java (who is allowed).
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import {
  administrationTarget,
  isAdministrator,
  isTechnician,
  negotiationTarget,
  technicianTarget,
} from '@/lib/campaign/personnel/supportSkills';

import { hiredTechnicians } from '../maintenance/technicians';

export interface IPartSearcher {
  /** Absent for the campaign as a whole, which rolls on the fixed tables. */
  readonly person?: {
    readonly name: string;
    /** What their skill needs on two dice, before any modifier. */
    readonly target: number;
  };
  /** Searches left today at the start of the day. */
  readonly searches: number;
}

const SKILLS = {
  anyTech: { has: isTechnician, target: technicianTarget },
  administration: { has: isAdministrator, target: administrationTarget },
  negotiation: { has: isAdministrator, target: negotiationTarget },
};

/**
 * The searchers of one day, in the order they search. With no skill chosen
 * ('nobody', or an older save) there is one unnamed searcher with
 * maxAcquisitions for each hired technician, at least one. Otherwise it is each
 * person on duty who has the skill and may look, the least skilled first, as
 * MekHQ sorts them; empty when there is none. 0 searches a day means no limit.
 *
 * 'support' and 'everyone' pick the same people: only support staff, by first
 * or second job, have these skills here.
 */
export function partSearchers(
  {
    partSearchSkill = 'nobody',
    partSearchPeople = 'support',
    maxAcquisitions = 0,
  }: ICampaignOptions,
  roster: readonly ICampaignRosterEntry[],
): readonly IPartSearcher[] {
  const searches =
    maxAcquisitions > 0 ? maxAcquisitions : Number.POSITIVE_INFINITY;
  if (partSearchSkill === 'nobody')
    return [
      { searches: searches * Math.max(1, hiredTechnicians(roster).length) },
    ];
  const skill = SKILLS[partSearchSkill];
  return roster
    .filter(
      (entry) =>
        isRosterPilotDeployable(entry) &&
        skill.has(entry) &&
        (partSearchPeople !== 'administrators' || isAdministrator(entry)),
    )
    .map((entry) => ({
      person: { name: entry.pilotName, target: skill.target(entry) },
      searches,
    }))
    .sort((a, b) => b.person.target - a.person.target);
}

/** What to tell a player whose force has nobody who can look. */
export function noSearcherAdvice({
  partSearchSkill,
  partSearchPeople,
}: ICampaignOptions): string {
  const who =
    partSearchSkill !== 'anyTech'
      ? 'an administrator'
      : partSearchPeople === 'administrators'
        ? 'a technician whose second job is administration'
        : 'a technician';
  return `No one can look for parts. Hire ${who}.`;
}
