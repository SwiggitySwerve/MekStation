/**
 * Adding lances and companies to a campaign, moving units and lances between
 * them, who commands each force, and the rules a force is held to. A force
 * that breaks them is warned about; with formation rules enforced a lance
 * also takes no further unit and a company no further lance. Units put in the
 * top-level force (bought, salvaged) are in no lance and are not limited.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IForce } from '@/types/campaign/Force';
import type { IPilot } from '@/types/pilot';

import { crewOf } from '@/lib/campaign/personnel/pilotSeats';
import { isRosterPilotSalaryEligible } from '@/lib/campaign/personnel/statusRules';
import { experienceRank } from '@/lib/campaign/personnel/supportSkills';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { getAllUnits } from '@/types/campaign/Force';
import { mixesStatedTechBases } from '@/utils/techBase';

type CampaignForces = Pick<ICampaign, 'forces' | 'rootForceId'>;
type ForceRuleCampaign = Pick<ICampaign, 'options' | 'campaignType'>;

/**
 * The option states an Inner Sphere lance, four by default. A Clan star holds
 * one more and a ComStar Level II two more. A company has the same limit of
 * lances everywhere; the Clan and ComStar names are MekHQ's
 * (FormationLevel.properties at e7adc2c).
 */
const FORMATIONS: Partial<
  Record<
    CampaignType,
    { readonly lance: string; readonly extra: number; readonly company: string }
  >
> = {
  [CampaignType.CLAN]: {
    lance: 'star',
    extra: 1,
    company: 'Binary or Trinary',
  },
  [CampaignType.COMSTAR]: {
    lance: 'Level II',
    extra: 2,
    company: 'Level III',
  },
};

const formationOf = (campaignType: CampaignType) =>
  FORMATIONS[campaignType] ?? { lance: 'lance', extra: 0, company: 'company' };

/** What this campaign calls a company, as a label. */
export function companyTitle(campaignType: CampaignType): string {
  const { company } = formationOf(campaignType);
  return company === 'company' ? 'Company' : company;
}

/** A company made under another force; a top-level force is never one. */
export function isCompany(force: IForce): boolean {
  return (
    force.formationLevel === FormationLevel.COMPANY &&
    force.parentForceId !== undefined
  );
}

/** The people of a campaign and the units they sit in. */
export interface ICommandRoster {
  readonly units: readonly {
    readonly unitId: string;
    readonly pilotId?: string;
    readonly crewIds?: readonly string[];
  }[];
  readonly pilots: readonly ICampaignRosterEntry[];
  /** The vault record that holds a player character's skills. */
  readonly vaultPilot?: (pilotId: string) => IPilot | null;
}

export interface IForceCommand {
  /** Who may be chosen to command the force. */
  readonly eligible: readonly ICampaignRosterEntry[];
  /** Who commands it now; nobody when no one is eligible. */
  readonly commander?: ICampaignRosterEntry;
}

/** The dead, the missing and the departed command nothing. */
const canCommand = (entry: ICampaignRosterEntry): boolean =>
  entry.status !== CampaignPilotStatus.MIA &&
  isRosterPilotSalaryEligible(entry);

/**
 * Who commands a force and who else could. The senior person of each of the
 * force's own units is eligible (Unit.java:5867-5896), or the one of its crew
 * the player chose, so that a crewmate's promotion takes no command away. When
 * nobody is, the commanders of its sub-forces are (MekHQ
 * Formation.java:851-875 at e7adc2c). The player's choice stands while it is
 * eligible (Formation.java:1018-1028). Otherwise the higher rank commands,
 * then the more experienced (Person.java:5837-5858). MekHQ picks at random
 * between full equals; here the first in unit order commands, so the screen
 * and the rules always agree.
 */
export function forceCommand(
  forces: ICampaign['forces'],
  force: IForce,
  roster: ICommandRoster,
): IForceCommand {
  const experience = (entry: ICampaignRosterEntry): number =>
    experienceRank(entry, roster.vaultPilot?.(entry.pilotId) ?? null);
  const senior = (
    people: readonly ICampaignRosterEntry[],
  ): ICampaignRosterEntry | undefined =>
    [...people].sort(
      (left, right) =>
        right.rankIndex - left.rankIndex ||
        experience(right) - experience(left),
    )[0];
  let eligible = force.unitIds.flatMap((unitId) => {
    const unit = roster.units.find((one) => one.unitId === unitId);
    const crew = unit ? crewOf(unit) : [];
    const able = crew.flatMap(
      (id) =>
        roster.pilots.find(
          (pilot) => pilot.pilotId === id && canCommand(pilot),
        ) ?? [],
    );
    return (
      able.find(({ pilotId }) => pilotId === force.commanderId) ??
      senior(able) ??
      []
    );
  });
  if (eligible.length === 0)
    eligible = force.subForceIds.flatMap((id) => {
      const sub = forces.get(id);
      return sub ? (forceCommand(forces, sub, roster).commander ?? []) : [];
    });
  const commander =
    eligible.find((entry) => entry.pilotId === force.commanderId) ??
    senior(eligible);
  return { eligible, commander };
}

/**
 * The forces with every chosen commander who is no longer eligible forgotten
 * (MekHQ Formation.java:1028 at e7adc2c). Run wherever the forces, a person's
 * status or a seat changes. The same map when nothing lapsed.
 */
export function withoutLapsedCommanders(
  forces: ICampaign['forces'],
  roster: ICommandRoster,
  at: string,
): ICampaign['forces'] {
  let next = forces;
  for (const force of Array.from(forces.values())) {
    const { commanderId, ...rest } = force;
    if (commanderId === undefined) continue;
    const { eligible } = forceCommand(forces, force, roster);
    if (eligible.some((entry) => entry.pilotId === commanderId)) continue;
    next = new Map(next).set(force.id, { ...rest, updatedAt: at });
  }
  return next;
}

/**
 * The forces with this person chosen to command one, or with the choice left
 * to rank when no person is named. Gives the reason when it cannot be done.
 */
export function withForceCommander(
  campaign: CampaignForces,
  {
    forceId,
    pilotId,
    at,
  }: { forceId: string; pilotId: string | undefined; at: string },
  roster: ICommandRoster,
): Map<string, IForce> | string {
  const force = campaign.forces.get(forceId);
  if (!force) return 'That force is no longer in the campaign.';
  const { commanderId: _chosen, ...rest } = force;
  if (pilotId === undefined)
    return new Map(campaign.forces).set(forceId, { ...rest, updatedAt: at });
  const { eligible } = forceCommand(campaign.forces, force, roster);
  if (!eligible.some((entry) => entry.pilotId === pilotId))
    return 'That person cannot command this force.';
  return new Map(campaign.forces).set(forceId, {
    ...rest,
    commanderId: pilotId,
    updatedAt: at,
  });
}

/**
 * The rules this force breaks, one sentence each. A lance is held to its
 * units, a company to its lances. `techBaseOf` gives the technology a unit's
 * design states, or nothing when it is not known, and such a unit is not
 * counted as mixing. A force that lacks a required commander is named only
 * when `command` says who is where.
 */
export function forceRuleBreaches(
  { options, campaignType }: ForceRuleCampaign,
  force: IForce,
  techBaseOf: (unitId: string) => string | undefined,
  command?: {
    readonly forces: ICampaign['forces'];
    readonly roster: ICommandRoster;
  },
): string[] {
  const { lance, extra, company } = formationOf(campaignType);
  const breaches: string[] = [];
  if (force.formationLevel === FormationLevel.LANCE) {
    const limit = options.maxUnitsPerLance + extra;
    if (force.unitIds.length > limit)
      breaches.push(
        `${force.name}: ${force.unitIds.length} units, and a ${lance} holds at most ${limit}.`,
      );
    if (
      options.allowMixedFormations === false &&
      mixesStatedTechBases(
        force.unitIds.flatMap((unitId) => techBaseOf(unitId) ?? []),
      )
    )
      breaches.push(
        `${force.name}: a ${lance} may not mix Inner Sphere and Clan technology.`,
      );
  }
  if (isCompany(force)) {
    const limit = options.maxLancesPerCompany;
    if (force.subForceIds.length > limit)
      breaches.push(
        `${force.name}: ${force.subForceIds.length} ${lance}s, and a ${company} holds at most ${limit}.`,
      );
  }
  if (
    options.requireForceCommanders &&
    command &&
    getAllUnits(force, command.forces).length > 0 &&
    !forceCommand(command.forces, force, command.roster).commander
  )
    breaches.push(`${force.name}: nobody in it can command it.`);
  return breaches;
}

/**
 * The campaign's forces with an empty lance or company added under the
 * top-level force, or the reason it cannot be added.
 */
export function withNewForce(
  campaign: CampaignForces,
  {
    id,
    name,
    at,
    level = FormationLevel.LANCE,
  }: {
    id: string;
    name: string;
    at: string;
    level?: FormationLevel.LANCE | FormationLevel.COMPANY;
  },
): Map<string, IForce> | string {
  const root = campaign.forces.get(campaign.rootForceId);
  if (!root) return 'This campaign has no top-level force.';
  const trimmed = name.trim();
  if (!trimmed) return 'Give the force a name.';
  const taken = Array.from(campaign.forces.values()).some(
    (force) => force.name.toLowerCase() === trimmed.toLowerCase(),
  );
  if (taken) return 'Another force already has this name.';
  return new Map(campaign.forces)
    .set(root.id, {
      ...root,
      subForceIds: [...root.subForceIds, id],
      updatedAt: at,
    })
    .set(id, {
      id,
      name: trimmed,
      parentForceId: root.id,
      subForceIds: [],
      unitIds: [],
      forceType: ForceRole.STANDARD,
      formationLevel: level,
      createdAt: at,
      updatedAt: at,
    });
}

/**
 * The campaign's forces with a lance in the given company, or back under the
 * top-level force, or the reason it cannot move. With formation rules
 * enforced, a full company refuses the lance.
 */
export function withLanceUnder(
  campaign: CampaignForces & ForceRuleCampaign,
  { forceId, parentId, at }: { forceId: string; parentId: string; at: string },
): Map<string, IForce> | string {
  const lance = campaign.forces.get(forceId);
  const parent = campaign.forces.get(parentId);
  if (!lance || !parent) return 'That force is no longer in the campaign.';
  if (
    lance.formationLevel !== FormationLevel.LANCE ||
    lance.parentForceId === undefined
  )
    return 'Only a lance can be moved.';
  if (parentId !== campaign.rootForceId && !isCompany(parent))
    return `A lance goes in a ${formationOf(campaign.campaignType).company} or under the top-level force.`;
  const forces = new Map(campaign.forces);
  if (lance.parentForceId === parentId) return forces;
  const joined = {
    ...parent,
    subForceIds: [...parent.subForceIds, forceId],
    updatedAt: at,
  };
  if (campaign.options.enforceFormationRules) {
    const breaches = forceRuleBreaches(campaign, joined, () => undefined);
    if (breaches.length > 0) return breaches.join(' ');
  }
  const left = campaign.forces.get(lance.parentForceId);
  if (left)
    forces.set(left.id, {
      ...left,
      subForceIds: left.subForceIds.filter((id) => id !== forceId),
      updatedAt: at,
    });
  return forces
    .set(parentId, joined)
    .set(forceId, { ...lance, parentForceId: parentId, updatedAt: at });
}

/**
 * The campaign's forces with a unit in the given force and in no other, or
 * the reason it cannot move. With formation rules enforced, a lance that
 * would break one refuses the unit; a unit already in it stays.
 */
export function withUnitInForce(
  campaign: CampaignForces & ForceRuleCampaign,
  { unitId, forceId, at }: { unitId: string; forceId: string; at: string },
  techBaseOf: (unitId: string) => string | undefined = () => undefined,
): Map<string, IForce> | string {
  const target = campaign.forces.get(forceId);
  if (!target) return 'That force is no longer in the campaign.';
  // A company with units of its own would meet the enemy beside its lances.
  if (isCompany(target) && !target.unitIds.includes(unitId))
    return `Put the unit in a lance; a ${formationOf(campaign.campaignType).company} holds lances.`;
  if (
    campaign.options.enforceFormationRules &&
    !target.unitIds.includes(unitId)
  ) {
    const breaches = forceRuleBreaches(
      campaign,
      { ...target, unitIds: [...target.unitIds, unitId] },
      techBaseOf,
    );
    if (breaches.length > 0) return breaches.join(' ');
  }
  const forces = new Map(campaign.forces);
  for (const force of Array.from(campaign.forces.values()))
    if (force.id !== forceId && force.unitIds.includes(unitId))
      forces.set(force.id, {
        ...force,
        unitIds: force.unitIds.filter((id) => id !== unitId),
        updatedAt: at,
      });
  if (!target.unitIds.includes(unitId))
    forces.set(forceId, {
      ...target,
      unitIds: [...target.unitIds, unitId],
      updatedAt: at,
    });
  return forces;
}
