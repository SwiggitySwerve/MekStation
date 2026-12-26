/**
 * Learning a further crew trade. MekHQ lets a person take a second role once
 * they have its skills (`Person.canPerformRole`, Person.java:1521-1625 at
 * e7adc2c), and a skill is bought with experience. With the option Skills For
 * Each Trade a new skill starts at level 0. Without it a person has one gunnery
 * and one piloting value for every trade, so a new trade costs what MekHQ asks
 * to bring its skills to those values.
 */
import type { CampaignSkillTerms } from '@/lib/campaign/progression/combatSkillUpgrade';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilotSkills } from '@/types/pilot/PilotInterfaces';

import { calculateTraitMultiplier } from '@/lib/campaign/progression/skillCostTraits';
import { newSkillCost } from '@/lib/campaign/progression/skillLevelCosts';
import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';

/** Whether each trade has skills of its own. */
export type TradeSkillRule = Pick<ICampaignOptions, 'useTradeSkills'>;

export interface ITradeSkill {
  readonly name: string;
  /** The value the skill is judged by here. */
  readonly rating: keyof IPilotSkills;
  /** The target number at level 0, from which each level takes one. */
  readonly base: number;
}

const gun = (name: string): ITradeSkill => ({
  name: `Gunnery/${name}`,
  rating: 'gunnery',
  base: 8,
});
const drive = (name: string, base = 8): ITradeSkill => ({
  name: `Piloting/${name}`,
  rating: 'piloting',
  base,
});

/**
 * `PersonnelRole.getSkillsForProfession`, enums/PersonnelRole.java:634-683.
 * Battle armor asks for its gunnery alone (Person.java:1593).
 */
export const TRADE_SKILLS: ReadonlyMap<Role, readonly ITradeSkill[]> = new Map([
  [Role.PILOT, [gun('Mek'), drive('Mek')]],
  [Role.LAM_PILOT, [gun('Mek'), drive('Mek'), gun('Aero'), drive('Aero')]],
  [Role.VEHICLE_DRIVER, [drive('Ground'), gun('Vehicle')]],
  [Role.VEHICLE_CREW_NAVAL, [drive('Naval'), gun('Vehicle')]],
  [Role.VEHICLE_CREW_VTOL, [drive('VTOL'), gun('Vehicle')]],
  [Role.AEROSPACE_PILOT, [gun('Aero'), drive('Aero')]],
  [Role.CONVENTIONAL_AIRCRAFT_PILOT, [gun('Jet'), drive('Jet')]],
  [Role.PROTOMEK_PILOT, [gun('Proto'), drive('Proto', 7)]],
  [Role.BATTLE_ARMOUR, [gun('Battle Armor')]],
  [Role.SOLDIER, [gun('Small Arms')]],
  // Vessel crew is hired only: its skill, Tech/Vessel, has no value here.
  [Role.VESSEL_PILOT, [drive('Spacecraft')]],
  [Role.VESSEL_GUNNER, [gun('Spacecraft')]],
]);

/** Every trade that crews a unit. */
export const CREW_TRADES: readonly Role[] = Array.from(TRADE_SKILLS.keys());

export type Trained = Pick<
  ICampaignRosterEntry,
  'primaryRole' | 'secondaryRole' | 'trades' | 'tradeSkills'
>;

export const knownTrades = ({
  primaryRole,
  secondaryRole,
  trades = [],
}: Trained): readonly (Role | undefined)[] => [
  primaryRole,
  secondaryRole,
  ...trades,
];

/** The crew trades this person could still learn; none for support staff. */
export function learnableTrades(person: Trained): readonly Role[] {
  const known = knownTrades(person);
  return TRADE_SKILLS.has(person.primaryRole)
    ? CREW_TRADES.filter((trade) => !known.includes(trade))
    : [];
}

/** The skills of `trade` that none of the person's other trades use. */
export function missingSkills(
  person: Trained,
  trade: Role,
): readonly ITradeSkill[] {
  const known = new Set([
    ...Object.keys(person.tradeSkills ?? {}),
    ...knownTrades(person)
      .flatMap((role) => (role && TRADE_SKILLS.get(role)) ?? [])
      .map(({ name }) => name),
  ]);
  return (TRADE_SKILLS.get(trade) ?? []).filter(({ name }) => !known.has(name));
}

/**
 * Experience `trade` costs this person, with their traits and the campaign's
 * cost multiplier. A skill their other trades use is not paid for again.
 */
export function tradeCost(
  person: Trained,
  trade: Role,
  skills: IPilotSkills,
  {
    traits,
    xpCostMultiplier = 1,
    useTradeSkills,
  }: CampaignSkillTerms & TradeSkillRule,
): number {
  const cost = missingSkills(person, trade).reduce(
    (sum, { rating, base }) =>
      sum +
      newSkillCost(useTradeSkills ? 0 : base - skills[rating]) *
        calculateTraitMultiplier({ traits }, rating),
    0,
  );
  return Math.max(1, Math.round(cost * xpCostMultiplier));
}
