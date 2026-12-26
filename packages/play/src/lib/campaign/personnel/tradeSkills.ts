/**
 * How good somebody is in each of their trades, as in MekHQ, where every trade
 * has skills of its own (`Person.getSkill`). Only with the campaign option
 * Skills For Each Trade; without it the pilot record counts for every trade.
 *
 * The record holds the skills of the first trade. The roster entry holds those
 * of later trades (`tradeSkills`), so another campaign with the same pilot does
 * not see them. A skill without a value there is the record's: nothing is
 * written when a campaign is opened or the option is switched on, only when the
 * person learns a trade or trains.
 */
import type { CampaignSkillTerms } from '@/lib/campaign/progression/combatSkillUpgrade';
import type { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';
import type { IPilotSkills } from '@/types/pilot/PilotInterfaces';

import { MIN_SKILL_VALUE } from '@/constants/PilotConstants';
import { calculateTraitMultiplier } from '@/lib/campaign/progression/skillCostTraits';
import { skillLevelCost } from '@/lib/campaign/progression/skillLevelCosts';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { type SeatTrade, tradeList } from './crewTrade';
import {
  type ITradeSkill,
  knownTrades,
  missingSkills,
  TRADE_SKILLS,
  type Trained,
  type TradeSkillRule,
} from './tradeTraining';

const RATINGS = ['gunnery', 'piloting'] as const;

const skillsOf = (trade: Role | undefined): readonly ITradeSkill[] =>
  (trade && TRADE_SKILLS.get(trade)) ?? [];

/** The skills the trade fights with: the first of each rating, so not a LAM's Aero. */
const foughtWith = (trade: Role | undefined): readonly ITradeSkill[] =>
  RATINGS.flatMap(
    (rating) => skillsOf(trade).find((one) => one.rating === rating) ?? [],
  );

/**
 * What the person fights with in a seat of this trade: the one place every
 * launch and screen asks. `record` are the skills of their pilot record. Where
 * the seat takes several trades, the first one the person has counts.
 */
export function skillsInTrade(
  person: Partial<Trained>,
  trade: SeatTrade | undefined,
  record: IPilotSkills,
  { useTradeSkills }: TradeSkillRule,
): IPilotSkills {
  const { primaryRole, secondaryRole, tradeSkills } = person;
  if (!useTradeSkills || !tradeSkills || !trade) return record;
  const trades = tradeList(trade);
  const held =
    [primaryRole, secondaryRole].find(
      (role) => role && trades.includes(role),
    ) ?? trades[0];
  const own = (rating: keyof IPilotSkills): number => {
    const skill = foughtWith(held).find((one) => one.rating === rating);
    return (skill && tradeSkills[skill.name]) ?? record[rating];
  };
  return { gunnery: own('gunnery'), piloting: own('piloting') };
}

/** The skills the pilot record stands for: the first trade's without a value of their own. */
const recordSkills = (person: Trained): readonly string[] =>
  skillsOf(person.primaryRole)
    .map(({ name }) => name)
    .filter((name) => person.tradeSkills?.[name] === undefined);

/** The trade the pilot record is trained as. People of old saves were all 'Mech pilots. */
export const recordTrade = (person: Trained): Role =>
  recordSkills(person).length > 0
    ? person.primaryRole
    : CampaignPersonnelRole.PILOT;

/** What a new trade adds to the roster entry: its new skills at level 0. */
export function learnedSkills(
  person: Trained,
  trade: Role,
  { useTradeSkills }: TradeSkillRule,
): Pick<Trained, 'tradeSkills'> {
  const missing = missingSkills(person, trade);
  return useTradeSkills && missing.length > 0
    ? {
        tradeSkills: {
          ...person.tradeSkills,
          ...Object.fromEntries(missing.map(({ name, base }) => [name, base])),
        },
      }
    : {};
}

/**
 * What the roster entry has to hold before the record's `rating` is trained:
 * today's value for every later trade that has none, so that only the first
 * trade gets better. Empty when there is nothing to hold.
 */
export function keptSkills(
  person: Trained,
  rating: keyof IPilotSkills,
  record: IPilotSkills,
  { useTradeSkills }: TradeSkillRule,
): Pick<Trained, 'tradeSkills'> {
  if (!useTradeSkills) return {};
  const first = recordSkills(person);
  const kept = knownTrades(person)
    .flatMap(skillsOf)
    .filter(
      (skill) =>
        skill.rating === rating &&
        !first.includes(skill.name) &&
        person.tradeSkills?.[skill.name] === undefined,
    )
    .map(({ name }) => [name, record[rating]] as const);
  return kept.length > 0
    ? { tradeSkills: { ...person.tradeSkills, ...Object.fromEntries(kept) } }
    : {};
}

export interface ITradeSkillStep {
  /** MekHQ's name, by which it is stored. */
  readonly name: string;
  readonly rating: keyof IPilotSkills;
  readonly value: number;
  /** Experience the next level costs; absent when there is none. */
  readonly cost?: number;
}

export interface ITradeProgress {
  readonly trade: Role;
  readonly skills: IPilotSkills;
  /** The skills that are trained as this trade's. */
  readonly steps: readonly ITradeSkillStep[];
}

/**
 * The person's trades with skills apart from the pilot record, each with the
 * skills it fights with. One two trades share is listed with the first. Empty
 * while the option is off.
 */
export function laterTrades(
  person: Trained,
  record: IPilotSkills,
  terms: CampaignSkillTerms & TradeSkillRule,
): readonly ITradeProgress[] {
  if (!terms.useTradeSkills) return [];
  const listed = new Set(recordSkills(person));
  return Array.from(new Set(knownTrades(person))).flatMap((trade) => {
    if (!trade || !TRADE_SKILLS.has(trade)) return [];
    const steps = foughtWith(trade).flatMap(({ name, rating, base }) => {
      if (listed.has(name)) return [];
      listed.add(name);
      const value = person.tradeSkills?.[name] ?? record[rating];
      return [
        { name, rating, value, cost: stepCost(rating, base, value, terms) },
      ];
    });
    return trade === person.primaryRole && steps.length === 0
      ? []
      : [{ trade, skills: skillsInTrade(person, trade, record, terms), steps }];
  });
}

/** MekHQ's price of the level that takes one from `value`. */
function stepCost(
  rating: keyof IPilotSkills,
  base: number,
  value: number,
  { traits, xpCostMultiplier = 1 }: CampaignSkillTerms,
): number | undefined {
  const price =
    value > MIN_SKILL_VALUE ? skillLevelCost(base - value + 1) : undefined;
  return price === undefined
    ? undefined
    : Math.max(
        1,
        Math.round(
          price *
            calculateTraitMultiplier({ traits }, rating) *
            xpCostMultiplier,
        ),
      );
}

/** The step of one later skill, or undefined when the person has no such skill. */
export const tradeSkillStep = (
  person: Trained,
  name: string,
  record: IPilotSkills,
  terms: CampaignSkillTerms & TradeSkillRule,
): ITradeSkillStep | undefined =>
  laterTrades(person, record, terms)
    .flatMap(({ steps }) => steps)
    .find((step) => step.name === name);

/** Whether two skill pairs are the same. */
export const sameSkills = (a: IPilotSkills, b: IPilotSkills): boolean =>
  RATINGS.every((rating) => a[rating] === b[rating]);
