/**
 * Fatigue as MekHQ keeps it, on only while `useFatigue` is set. People gain it
 * in battle and lose it each Monday; the tired can be put on leave. MekHQ also
 * gives it for StratCon patrols, training teams and a transit flaw, which this
 * app does not have. Line numbers are at e7adc2c;
 * `Fatigue.java` is in `mekhq/campaign/personnel/turnoverAndRetention`.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { ICrewFatigue } from '@/types/gameplay/CrewFatigue';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import {
  canReturnToDuty,
  isRosterPilotDeployable,
  isRosterPilotSalaryEligible,
} from '@/lib/campaign/personnel/statusRules';
import {
  EXPERIENCE_RANK,
  experienceRank,
} from '@/lib/campaign/personnel/supportSkills';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import {
  CampaignPersonnelRole,
  isCombatRole,
} from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';

import { addCampaignDays } from '../campaignCalendar';
import { selectActiveContracts } from '../campaignCommandSelectors';
import { isMonday } from '../dayPipeline';
import { capturingForce } from '../prisoners/fate';
import { isInUnfinishedBattle } from '../turnover/modifiers/companyModifiers';

/** `Person.java:214,219`. */
const FATIGUE_CAP = 30;
/** `CampaignOption.java:769-770`. */
const DEFAULT_FATIGUE_RATE = 1;

/** The names of `Fatigue.java:199-236`, least tired first. */
export type FatigueLevel = 'tired' | 'fatigued' | 'exhausted' | 'critical';

const LEVELS: readonly (readonly [number, FatigueLevel])[] = [
  [17, 'critical'],
  [12, 'exhausted'],
  [9, 'fatigued'],
  [5, 'tired'],
];

/**
 * The campaign's fatigue options (`CampaignOption.java:767-780`). A threshold
 * a campaign does not state is off, so one saved before it moves nobody.
 */
export function fatigueOptions({ options }: Pick<ICampaign, 'options'>): {
  readonly useFatigue: boolean;
  readonly fatigueRate: number;
  readonly leaveThreshold: number;
  readonly standDownThreshold: number;
  readonly kitchenCapacity: number;
  readonly kitchensIgnoreNonCombatants: boolean;
} {
  return {
    useFatigue: options.useFatigue === true,
    fatigueRate: options.fatigueRate ?? DEFAULT_FATIGUE_RATE,
    leaveThreshold: options.fatigueLeaveThreshold ?? 0,
    standDownThreshold: options.fatigueUndeploymentThreshold ?? 0,
    kitchenCapacity: options.fieldKitchenCapacity ?? 150,
    kitchensIgnoreNonCombatants:
      options.fieldKitchenIgnoreNonCombatants ?? true,
  };
}

const clampFatigue = (value: number) =>
  Math.min(FATIGUE_CAP, Math.max(0, value));

/**
 * What Glass Jaw and Toughness make of a battle's fatigue
 * (`Person.java:2849-2881`). That method also reads Fit and Unfit, which this
 * app does not record.
 */
function fatigueMultiplier({ traits }: ICampaignRosterEntry): number {
  const sum = 1 + (traits?.glassJaw ? 1 : 0) - (traits?.toughness ? 1 : 0);
  return sum === 0 ? 0.5 : sum;
}

/**
 * Someone's fatigue after a battle they fought: `rate` for each wound taken in
 * it, unscaled (`InjurySPAUtility.java:102-106`, on by default through
 * `useInjuryFatigue`), and, for a survivor, `rate` scaled by their traits and
 * at least 1 (`ResolveScenarioTracker.java:2275-2277`, `Person.java:2804-2814`).
 */
export function fatigueAfterBattle(
  entry: ICampaignRosterEntry,
  rate: number,
  newWounds: number,
  killed: boolean,
): number {
  const hurt = clampFatigue((entry.fatigue ?? 0) + rate * newWounds);
  if (killed || rate <= 0) return hurt;
  return clampFatigue(
    hurt + Math.max(1, Math.floor(rate * fatigueMultiplier(entry))),
  );
}

/**
 * The fatigue that counts: veterans feel 1 point less and elites 2
 * (`Fatigue.java:368-385,400-403`). Clan personnel feel 2 less again: here
 * everyone in a Clan company, and bondsmen, who are captured Clan warriors.
 * MekHQ also adds Dobrowski Syndrome and permanent implant fatigue, which this
 * app does not record.
 */
export function effectiveFatigue(
  entry: FatiguePerson,
  pilot: IPilot | null,
  campaign: Pick<ICampaign, 'factionId' | 'campaignType'>,
): number {
  const isClan =
    entry.isBondsman || capturingForce(campaign) === CampaignType.CLAN;
  const rank = experienceRank(entry, pilot);
  const relief = Math.max(
    0,
    rank - EXPERIENCE_RANK[MarketExperienceLevel.REGULAR],
  );
  return clampFatigue(entry.fatigue ?? 0) - relief - (isClan ? 2 : 0);
}

/**
 * What a unit takes into battle (MekHQ `Unit.java:5948-5964`): its crew's
 * effective fatigue, never below 0. A unit here has one person aboard, and one
 * with no record, such as an opponent, is rested. Undefined with fatigue off.
 */
export function battleCrewFatigue(
  campaign: Pick<ICampaign, 'options' | 'factionId' | 'campaignType'>,
  entry: ICampaignRosterEntry | undefined,
  pilot: IPilot | null,
  crewSlots: number | undefined,
): ICrewFatigue | undefined {
  if (!fatigueOptions(campaign).useFatigue) return undefined;
  const effective = entry ? effectiveFatigue(entry, pilot, campaign) : 0;
  return {
    points: Math.max(0, effective),
    ...(crewSlots && { slots: crewSlots }),
  };
}

export function fatigueLevel(effective: number): FatigueLevel | null {
  return LEVELS.find(([from]) => effective >= from)?.[1] ?? null;
}

/** `Fatigue.java:280-282`. */
export function fatigueTurnoverModifier(effective: number): number {
  return Math.min(3, Math.max(0, Math.trunc((effective - 1) / 4) - 1));
}

/** The wording of MekHQ `Fatigue.properties` (e7adc2c). */
const NEWS: Readonly<Record<FatigueLevel, string>> = {
  tired: 'is tired and in need of a break.',
  fatigued: 'is badly fatigued and in need of rest.',
  exhausted: 'is exhausted and in desperate need of rest.',
  critical:
    'is critically fatigued and should be immediately removed from active duty.',
};

/** The day report's sentence for someone who is at least tired, else null. */
export function fatigueNewsText(
  entry: FatiguePerson,
  pilot: IPilot | null,
  campaign: Pick<ICampaign, 'factionId' | 'campaignType'>,
): string | null {
  const level = fatigueLevel(effectiveFatigue(entry, pilot, campaign));
  return level && `${entry.pilotName} ${NEWS[level]}`;
}

/** The people and units of the company. */
export interface IFatigueCompany {
  readonly units: readonly IRosterUnitProjection[];
  readonly pilots: readonly Omit<
    ICampaignRosterEntry,
    'hireDate' | 'lastPromotionDate' | 'salary'
  >[];
  /** The vault record that holds a player character's skills. */
  readonly vaultPilot?: (pilotId: string) => IPilot | null;
}

/** What fatigue reads and changes on a person. */
type FatiguePerson = IFatigueCompany['pilots'][number];

/** Whether the company is on contract and not on the road. */
function onContractPlanetside(campaign: ICampaign): boolean {
  if (selectActiveContracts(campaign).length === 0) return false;
  return !(
    campaign.arrivesOn !== undefined &&
    campaign.currentDate < new Date(campaign.arrivesOn)
  );
}

/**
 * Whether the field kitchens feed everyone. A kitchen counts when its unit is
 * in a force, whole, crewed and not in a battle (`Fatigue.java:78-97`). People
 * on active duty eat, combatants only unless the option says otherwise, and
 * not those aboard their own vessel (`Fatigue.java:112-162`). Rented kitchens
 * do not exist here.
 */
export function kitchensFeedEveryone(
  campaign: ICampaign,
  { units, pilots }: IFatigueCompany,
): boolean {
  const { kitchenCapacity, kitchensIgnoreNonCombatants } =
    fatigueOptions(campaign);
  const forces = Array.from(campaign.forces.values());
  const serving = pilots.filter(isRosterPilotDeployable);
  let kitchens = 0;
  for (const unit of units) {
    const limits = campaign.unitMaxStates?.[unit.unitId];
    if (!limits?.fieldKitchens) continue;
    const crew = serving.find((entry) => entry.pilotId === unit.pilotId);
    const state = campaign.unitCombatStates?.[unit.unitId];
    const readiness = state
      ? deriveRosterReadiness(state, limits)
      : unit.readiness;
    if (
      crew &&
      readiness === 'Ready' &&
      !isInUnfinishedBattle(crew, campaign) &&
      forces.some((force) => force.unitIds.includes(unit.unitId))
    )
      kitchens += limits.fieldKitchens;
  }
  const hungry = serving.filter((entry) => {
    const combatant =
      isCombatRole(entry.primaryRole) ||
      (!!entry.secondaryRole && isCombatRole(entry.secondaryRole));
    const unitId = entry.assignedUnitId;
    const aboard =
      unitId !== undefined &&
      campaign.unitMaxStates?.[unitId]?.crewRole ===
        CampaignPersonnelRole.VESSEL_PILOT;
    return !aboard && (combatant || !kitchensIgnoreNonCombatants);
  }).length;
  return kitchens * kitchenCapacity >= hungry;
}

/**
 * The points a person loses on a Monday (`Fatigue.java:423-437`): 1, 1 more
 * when on leave or with no active contract, and 1 more when fed: always,
 * except on contract and planetside, where the field kitchens must feed
 * everyone (`CampaignNewDayManager.java:866-878,1018-1020`). Without
 * `company` nobody is fed there.
 */
export function weeklyFatigueRecovery(
  campaign: ICampaign,
  { onLeave = false, company }: IRecoveryCircumstances = {},
): number {
  const noContract = selectActiveContracts(campaign).length === 0;
  const fed =
    !onContractPlanetside(campaign) ||
    (company !== undefined &&
      fatigueOptions(campaign).useFatigue &&
      kitchensFeedEveryone(campaign, company));
  return 1 + (onLeave || noContract ? 1 : 0) + (fed ? 1 : 0);
}

interface IRecoveryCircumstances {
  readonly onLeave?: boolean;
  readonly company?: IFatigueCompany;
}

/** Why this person cannot be sent on leave now, or undefined when they can. */
export function leaveRefusal(
  entry: FatiguePerson,
  campaign: ICampaign,
): string | undefined {
  if (!fatigueOptions(campaign).useFatigue) return 'Fatigue is off.';
  if (!isRosterPilotDeployable(entry))
    return 'Only someone on active duty can go on leave.';
  if (isInUnfinishedBattle(entry, campaign))
    return 'They are in a battle that is not finished.';
  return undefined;
}

export interface IFatigueActions<T> {
  /** The person afterwards; the one given when nothing changed. */
  readonly entry: T;
  /** Sentences for the day report. */
  readonly news: readonly string[];
}

/** Put someone on leave who has reached the threshold (`Fatigue.java:242-259`). */
function exhaustedLeave<T extends FatiguePerson>(
  entry: T,
  pilot: IPilot | null,
  campaign: ICampaign,
): IFatigueActions<T> {
  const { leaveThreshold } = fatigueOptions(campaign);
  const goes =
    leaveThreshold > 0 &&
    effectiveFatigue(entry, pilot, campaign) >= leaveThreshold &&
    !leaveRefusal(entry, campaign) &&
    canReturnToDuty(entry.injuries, entry.recoveryTime);
  return goes
    ? {
        entry: { ...entry, status: CampaignPilotStatus.OnLeave },
        news: [`${entry.pilotName} has gone on leave.`],
      }
    : { entry, news: [] };
}

/**
 * What follows from how tired someone is (`Fatigue.java:189-240`): from
 * "tired" up, the report and the mark that they are recovering; at the
 * threshold, leave.
 */
export function fatigueActions<T extends FatiguePerson>(
  entry: T,
  pilot: IPilot | null,
  campaign: ICampaign,
): IFatigueActions<T> {
  const text = fatigueNewsText(entry, pilot, campaign);
  const marked =
    text && !entry.recoveringFromFatigue
      ? { ...entry, recoveringFromFatigue: true }
      : entry;
  const leave = exhaustedLeave(marked, pilot, campaign);
  return {
    entry: leave.entry,
    news: text ? [text, ...leave.news] : leave.news,
  };
}

/**
 * One Monday for one person (`Fatigue.java:413-466`): the points come off;
 * then, with fatigue on, those still serving are checked for leave (and first
 * reported if not yet known to be tired), and one who has recovered to 0 is
 * reported and, with a leave threshold set, called back. The missing are
 * passed over (`CampaignNewDayManager.java:1017`).
 */
export function fatigueMonday<T extends FatiguePerson>(
  entry: T,
  campaign: ICampaign,
  company?: IFatigueCompany,
): IFatigueActions<T> {
  if (entry.status === CampaignPilotStatus.MIA) return { entry, news: [] };
  let next = entry;
  if (next.fatigue) {
    const points = weeklyFatigueRecovery(campaign, {
      onLeave: next.status === CampaignPilotStatus.OnLeave,
      company,
    });
    next = { ...next, fatigue: Math.max(0, next.fatigue - points) };
  }
  const { useFatigue, leaveThreshold } = fatigueOptions(campaign);
  if (!useFatigue || !isRosterPilotSalaryEligible(next))
    return { entry: next, news: [] };
  const news: string[] = [];
  if (next.status !== CampaignPilotStatus.OnLeave) {
    const pilot = company?.vaultPilot?.(next.pilotId) ?? null;
    const actions = next.recoveringFromFatigue
      ? exhaustedLeave(next, pilot, campaign)
      : fatigueActions(next, pilot, campaign);
    next = actions.entry;
    news.push(...actions.news);
  }
  if (next.recoveringFromFatigue && !next.fatigue) {
    news.push(`${next.pilotName} is no longer fatigued.`);
    next = { ...next, recoveringFromFatigue: false };
    if (leaveThreshold > 0 && next.status === CampaignPilotStatus.OnLeave) {
      news.push(`${next.pilotName} has returned from leave.`);
      next = { ...next, status: CampaignPilotStatus.Active };
    }
  }
  return { entry: next, news };
}

/**
 * The person after `days` days from the campaign's date: `fatigueMonday` for
 * each Monday among them, while there is anything left to recover. Neither
 * needs the option still on (`CampaignNewDayManager.java:1017-1021`). Returns
 * `entry` itself when nothing changes.
 */
export function fatigueAfterDays<T extends FatiguePerson>(
  entry: T,
  campaign: ICampaign,
  days: number,
  company?: IFatigueCompany,
): T {
  if (entry.status === CampaignPilotStatus.MIA) return entry;
  const reports =
    fatigueOptions(campaign).useFatigue && isRosterPilotSalaryEligible(entry);
  let next = entry;
  for (
    let day = 0;
    day < days && (next.fatigue || (reports && next.recoveringFromFatigue));
    day += 1
  ) {
    const currentDate = addCampaignDays(campaign.currentDate, day);
    if (isMonday(currentDate))
      next = fatigueMonday(next, { ...campaign, currentDate }, company).entry;
  }
  return next;
}
