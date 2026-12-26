/**
 * Which units sent to a contract battle come as reinforcements, and on what
 * turn (MekHQ e7adc2c). The battle belongs to one lance; its whole company
 * starts on the map (MekHQ's own rule is the lance alone), and units from
 * anywhere else arrive with their force. Each such force rolls once, at the
 * launch (`StratConRulesManager.java:2491-2650`): a 2 turns it back whatever
 * the target is, any other failure makes it take two or three times as long,
 * or the enemy catches it. Then its commander's Tactics may get it away, late;
 * otherwise it fights a battle of its own (`../contracts/interception.ts`). The
 * result is kept on the battle, and the dice belong to the battle and the
 * force, so another launch never rolls anew.
 */
import type { ReadCustomCombatDefinition } from '@/engine/InteractiveSession.recovery';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type {
  IContractBattle,
  IReinforcementResult,
} from '@/types/campaign/ContractBattle';
import type { IForce } from '@/types/campaign/Force';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { getAllUnits } from '@/types/campaign/Force';
import { type IContract, isContract } from '@/types/campaign/Mission';
import {
  AtBMoraleLevel,
  MORALE_VALUES,
} from '@/types/campaign/scenario/scenarioTypes';
import {
  arrivalsOfSide,
  arrivalSpeed,
  arrivalTurn,
} from '@/utils/gameplay/arrivalTurn';

import {
  forceCommand,
  type ICommandRoster,
  isCompany,
} from '../campaignForces';
import { brokeThrough, mayBreakThrough } from '../contracts/interception';
import { createKeyedRandom } from '../utils/campaignRng';

/** `REINFORCEMENT_TARGET_NUMBER`, CampaignOption.java:1133. */
const REINFORCEMENT_TARGET = 7;
/** Regular among the skill levels an enemy is rated in (`enemySkill`). */
const REGULAR = 2;

/**
 * The chance in percent that a late force is caught, before morale. Our own
 * number: MekHQ takes the odds of a battle in the sector, which we do not have.
 */
const INTERCEPTION_CHANCE = 20;
/** What the enemy's morale adds to it (`calculateScenarioOdds`, 4491). */
const INTERCEPTION_BY_MORALE: Readonly<Record<AtBMoraleLevel, number>> = {
  // A routed enemy catches nobody.
  [AtBMoraleLevel.ROUTED]: -INTERCEPTION_CHANCE,
  [AtBMoraleLevel.CRITICAL]: -10,
  [AtBMoraleLevel.WEAKENED]: -5,
  [AtBMoraleLevel.STALEMATE]: 0,
  [AtBMoraleLevel.ADVANCING]: 5,
  [AtBMoraleLevel.DOMINATING]: 20,
  [AtBMoraleLevel.OVERWHELMING]: 50,
};
/** Tactics at level 0 (`SkillType.createTactics`). */
const TACTICS_TARGET = 9;
/** Without the skill: 18 and 4, less 5 each for two average attributes. */
const UNTRAINED_TARGET = 12;

export interface ILateArrival {
  readonly turn: number;
  /** Its force rolled "late". */
  readonly delayed: boolean;
}

/** The late units of a selection, by roster unit id. */
export type MissionArrivals = ReadonlyMap<string, ILateArrival>;

export const NO_ARRIVALS: MissionArrivals = new Map();

export interface IReinforcementTerms {
  /** Units that start on the map. */
  readonly present: ReadonlySet<string>;
  /** Turns the commander's Strategy takes off. */
  readonly sooner: number;
  /** The force a unit comes with; a unit in none comes alone. */
  readonly groupOf: (unitId: string) => string;
  /** How a force's roll can end, in percent. */
  readonly chancesOf: (group: string) => IReinforcementChances;
  /** Why a unit cannot come to this battle, if it cannot. */
  readonly refusalOf: (unitId: string) => string | undefined;
  /** The force's result, or undefined while it has not rolled. */
  readonly resultOf: (group: string) => ReinforcementRoll | undefined;
  readonly roll: (group: string) => ReinforcementRoll;
}

export type ReinforcementRoll = Omit<IReinforcementResult, 'unitIds'>;

export interface IReinforcementChances {
  readonly onTime: number;
  readonly late: number;
  readonly caught: number;
  readonly turnedBack: number;
}

/** The share of two dice that reach `target` and are above `floor`. */
const reaching = (target: number, floor = 0): number =>
  [1, 2, 3, 4, 5, 6]
    .flatMap((a) => [1, 2, 3, 4, 5, 6].map((b) => a + b))
    .filter((total) => total > floor && total >= target).length / 36;

/** What a force rolls against on its way. */
interface IRoadTerms {
  readonly target: number;
  /** The chance in percent that the enemy catches it when it is late. */
  readonly interception: number;
  /** What its commander must roll to get away; none without a commander. */
  readonly evasion: number | undefined;
}

/** The chances under `road`, in whole percent. */
export function reinforcementChances({
  target,
  interception,
  evasion,
}: IRoadTerms): IReinforcementChances {
  const success = reaching(target, 2);
  const met = ((1 - success - 1 / 36) * interception) / 100;
  // A caught force without a commander turns back.
  const fights = evasion === undefined ? 0 : met * (1 - reaching(evasion));
  const back = 1 / 36 + (evasion === undefined ? met : 0);
  const onTime = Math.round(100 * success);
  const caught = Math.round(100 * fights);
  const turnedBack = Math.round(100 * back);
  return {
    onTime,
    late: Math.max(0, 100 - onTime - caught - turnedBack),
    caught,
    turnedBack,
  };
}

const evasionTarget = ({ tactics }: ICampaignRosterEntry): number =>
  tactics === undefined ? UNTRAINED_TARGET : TACTICS_TARGET - tactics;

/** The company the battle's lance is in, or that force itself. */
function forceAtBattle(
  { forces }: Pick<ICampaign, 'forces'>,
  { forceId }: IContractBattle,
): IForce | undefined {
  const force = forces.get(forceId);
  const above = force?.parentForceId && forces.get(force.parentForceId);
  return above && isCompany(above) ? above : force;
}

/** What two dice must reach (`calculateReinforcementTargetNumber`, 2763). */
export function reinforcementTarget({
  moraleLevel = AtBMoraleLevel.STALEMATE,
  enemySkill = REGULAR,
  commandRights,
}: Pick<IContract, 'moraleLevel' | 'enemySkill' | 'commandRights'>): number {
  return (
    REINFORCEMENT_TARGET +
    MORALE_VALUES[moraleLevel] +
    (enemySkill - REGULAR) -
    (commandRights === 'Liaison' ? 1 : 0)
  );
}

/**
 * Whether forces from elsewhere arrive later in this battle of a co-op campaign:
 * the host chose it, or some have rolled already. Otherwise everybody starts on
 * the map, since a player whose only force is late would have to wait. The
 * battle of an intercepted force always has its terms: nobody else fights it.
 */
export const coopForcesArriveLater = (
  { interceptedFrom, reinforcements = {} }: IContractBattle,
  chosen: boolean,
): boolean =>
  chosen || !!interceptedFrom || Object.keys(reinforcements).length > 0;

/**
 * The terms the units of a contract battle arrive under, or undefined when
 * everybody starts on the map: the campaign does not use the rule, or the battle
 * belongs to no force, or it is a co-op battle whose host did not choose it.
 */
export function reinforcementTerms(
  campaign: ICampaign,
  missionId: string | null,
  battle: IContractBattle | undefined,
  roster: ICommandRoster,
  /** Co-op: the host lets other forces arrive later in this battle. */
  chosen = false,
): IReinforcementTerms | undefined {
  const contract = missionId ? campaign.missions.get(missionId) : undefined;
  const force = battle && forceAtBattle(campaign, battle);
  if (
    !contract ||
    !isContract(contract) ||
    !battle ||
    !force ||
    (campaign.coopSession && !coopForcesArriveLater(battle, chosen))
  )
    return undefined;
  const { interceptedFrom } = battle;
  // Only the force that was caught fights here, also after the option is off.
  if (interceptedFrom) return interceptionTerms(interceptedFrom.unitIds);
  if (!campaign.options.reinforcementsArriveLater) return undefined;
  const { moraleLevel = AtBMoraleLevel.STALEMATE } = contract;
  const roadOf = (group: string): IRoadTerms => {
    const from = campaign.forces.get(group);
    const commander =
      from && forceCommand(campaign.forces, from, roster).commander;
    return {
      target: reinforcementTarget(contract),
      interception: INTERCEPTION_CHANCE + INTERCEPTION_BY_MORALE[moraleLevel],
      evasion: commander && evasionTarget(commander),
    };
  };
  const kept = battle.reinforcements;
  // A unit that was sent stays with the force it came with.
  const sent = Object.entries(kept ?? {}).flatMap(([id, { unitIds }]) =>
    unitIds.map((unitId) => [unitId, id] as const),
  );
  const groups = new Map([
    ...[...campaign.forces.values()].flatMap(({ id, unitIds }) =>
      unitIds.map((unitId) => [unitId, id] as const),
    ),
    ...sent,
  ]);
  const present = new Set(getAllUnits(force, campaign.forces));
  for (const [unitId] of sent) present.delete(unitId);
  // Launched before results were kept, when a 2 only delayed: the encounter
  // it opened holds these arrivals.
  const launchedBefore = !kept && battle.encounterId !== undefined;
  const roll = (group: string): ReinforcementRoll => {
    const random = createKeyedRandom(
      campaign,
      `reinforcements:${battle.id}:${group}`,
    );
    const die = () => Math.floor(random() * 6) + 1;
    const total = die() + die();
    if (total === 2 && !launchedBefore) return { result: 'turnedBack' };
    const { target, interception, evasion } = roadOf(group);
    if (total > 2 && total >= target) return { result: 'onTime' };
    const late = { result: 'late', delay: random() < 0.5 ? 2 : 3 } as const;
    if (launchedBefore || random() * 100 >= interception) return late;
    if (evasion === undefined) return { result: 'turnedBack' };
    return die() + die() >= evasion
      ? { ...late, evaded: true }
      : { result: 'intercepted' };
  };
  const groupOf = (unitId: string) => groups.get(unitId) ?? unitId;
  /** An intercepted force that won its own battle goes on without a roll. */
  const resultOf = (group: string): ReinforcementRoll | undefined => {
    if (launchedBefore) return roll(group);
    const result = kept?.[group];
    return result?.result === 'intercepted' &&
      brokeThrough(contract, battle, group)
      ? { result: 'onTime' }
      : result;
  };
  return {
    present,
    sooner:
      forceCommand(campaign.forces, force, roster).commander?.strategy ?? 0,
    groupOf,
    chancesOf: (group) => reinforcementChances(roadOf(group)),
    resultOf,
    refusalOf: (unitId) => {
      if (present.has(unitId)) return undefined;
      const group = groupOf(unitId);
      const result = resultOf(group)?.result;
      if (result === 'turnedBack')
        return 'Its force was turned back and cannot reach this battle.';
      const stored = kept?.[group];
      if (stored?.result !== 'intercepted') return undefined;
      if (!stored.unitIds.includes(unitId))
        return 'Its force was caught on the way. Only the units sent then can still join.';
      if (result !== 'intercepted') return undefined;
      return mayBreakThrough(contract, battle, group)
        ? 'Caught on the way. It can join after winning its own battle.'
        : 'Caught on the way and did not get through.';
    },
    roll,
  };
}

/** Nobody but the intercepted units fights their battle, and all start there. */
function interceptionTerms(unitIds: readonly string[]): IReinforcementTerms {
  const present = new Set(unitIds);
  return {
    present,
    sooner: 0,
    groupOf: (unitId) => unitId,
    chancesOf: () => ({ onTime: 100, late: 0, caught: 0, turnedBack: 0 }),
    resultOf: () => undefined,
    refusalOf: (unitId) =>
      present.has(unitId)
        ? undefined
        : 'Only the force that was caught fights this battle.',
    roll: () => ({ result: 'onTime' }),
  };
}

/** Whether an earlier roll keeps every one of these units out of the battle. */
export const forceStaysOut = (
  terms: IReinforcementTerms | undefined,
  unitIds: readonly string[],
): boolean =>
  !!terms &&
  unitIds.length > 0 &&
  unitIds.every((unitId) => terms.refusalOf(unitId));

export interface IEarlierLaunches {
  /** Units that cannot reach the battle, and why. */
  readonly unreachable: ReadonlyMap<string, string>;
  /** Units that were sent and are on their way: they cannot be taken off. */
  readonly committed: ReadonlySet<string>;
}

/** What earlier launches of the battle decided for these units. */
export function earlierLaunches(
  terms: IReinforcementTerms | undefined,
  battle: IContractBattle | undefined,
  unitIds: Iterable<string>,
): IEarlierLaunches {
  const unreachable = new Map<string, string>();
  const committed = new Set<string>();
  if (terms)
    for (const unitId of unitIds) {
      if (terms.present.has(unitId)) continue;
      const refusal = terms.refusalOf(unitId);
      const kept = battle?.reinforcements?.[terms.groupOf(unitId)];
      if (refusal) unreachable.set(unitId, refusal);
      // One that fought its way out may come, and does not have to.
      else if (kept?.result !== 'intercepted' && kept?.unitIds.includes(unitId))
        committed.add(unitId);
    }
  return { unreachable, committed };
}

/** The units of a selection that come from elsewhere, by force. */
function forcesSent(
  { present, groupOf }: IReinforcementTerms,
  sent: readonly string[],
): ReadonlyMap<string, readonly string[]> {
  const groups = new Map<string, readonly string[]>();
  for (const id of sent) {
    if (present.has(id)) continue;
    const group = groupOf(id);
    groups.set(group, [...(groups.get(group) ?? []), id]);
  }
  return groups;
}

/** The forces a launch with these units still has to roll for. */
export const forcesToRoll = (
  terms: IReinforcementTerms,
  sent: readonly string[],
): readonly string[] =>
  Array.from(forcesSent(terms, sent).keys()).filter(
    (group) => !terms.resultOf(group),
  );

/**
 * The battle as a launch with these units leaves it: every force sent has a
 * result, a kept one unchanged. A battle launched before results were kept
 * stays without them.
 */
export function withReinforcementRolls(
  battle: IContractBattle,
  terms: IReinforcementTerms | undefined,
  sent: readonly string[],
): IContractBattle {
  const kept = battle.reinforcements;
  if (!terms || (!kept && battle.encounterId !== undefined)) return battle;
  const reinforcements: Record<string, IReinforcementResult> = { ...kept };
  for (const [group, unitIds] of forcesSent(terms, sent)) {
    const before = kept?.[group];
    reinforcements[group] = {
      ...(before ?? terms.roll(group)),
      unitIds: Array.from(new Set([...(before?.unitIds ?? []), ...unitIds])),
    };
  }
  return { ...battle, reinforcements };
}

/**
 * The late units among those sent. A force comes with its slowest unit; one
 * whose speed is not known holds nobody up and starts on the map. When nobody
 * would start on the map, the first to arrive do. A force that has not rolled
 * counts as on time, and one that cannot come is not among the units.
 */
export function missionArrivals(
  terms: IReinforcementTerms | undefined,
  sent: readonly string[],
  speeds: ReadonlyMap<string, number>,
): MissionArrivals {
  if (!terms) return NO_ARRIVALS;
  const coming = sent.filter((id) => !terms.refusalOf(id));
  const groups = forcesSent(
    terms,
    coming.filter((id) => speeds.has(id)),
  );
  const late = new Map<string, ILateArrival>();
  for (const [group, members] of groups) {
    const { delay = 1 } = terms.resultOf(group) ?? {};
    const turn = arrivalTurn(
      members.map((id) => speeds.get(id) ?? 1),
      { sooner: terms.sooner, delay },
    );
    if (turn > 1)
      for (const id of members) late.set(id, { turn, delayed: delay > 1 });
  }
  const arrivalOf = arrivalsOfSide(
    coming,
    Object.fromEntries([...late].map(([id, { turn }]) => [id, turn])),
  );
  return new Map([...late].filter(([id]) => arrivalOf(id).arrivesOnTurn));
}

/** The units whose speed decides when they arrive. */
export const reinforcementsAmong = <T extends { readonly unitId: string }>(
  terms: IReinforcementTerms | undefined,
  units: readonly T[],
): readonly T[] =>
  terms ? units.filter(({ unitId }) => !terms.present.has(unitId)) : [];

/** Reads a custom design in this version, or as it is now. */
type CustomDesignReader = (
  version: number | undefined,
) => ReadCustomCombatDefinition;

/** How fast a design comes to a battle. */
async function designArrivalSpeed(
  {
    unitRef,
    sourceVersion,
  }: {
    readonly unitRef: string;
    readonly sourceVersion?: number;
  },
  readCustom?: CustomDesignReader,
): Promise<number | undefined> {
  // The rule comes with the battle engine, which a page loads on demand.
  const [{ adaptUnit }, { customCombatVersionReader }] = await Promise.all([
    import('@/engine/adapters/CompendiumAdapter'),
    import('@/services/units/customCombatVersionReader'),
  ]);
  const unit = await adaptUnit(
    unitRef,
    {},
    readCustom
      ? readCustom(sourceVersion)
      : sourceVersion === undefined
        ? undefined
        : customCombatVersionReader(sourceVersion),
  );
  return unit ? arrivalSpeed(unit) : undefined;
}

/** `readCustom`: where a server keeps custom designs; a page asks the server. */
export async function readArrivalSpeeds(
  units: readonly Pick<
    IRosterUnitProjection,
    'unitId' | 'unitRef' | 'sourceVersion'
  >[],
  readCustom?: CustomDesignReader,
): Promise<ReadonlyMap<string, number>> {
  const rows = await Promise.all(
    units.map(async ({ unitId, unitRef, sourceVersion }) => {
      const speed =
        unitRef &&
        (await designArrivalSpeed({ unitRef, sourceVersion }, readCustom));
      return speed === undefined || speed === ''
        ? []
        : [[unitId, speed] as const];
    }),
  );
  return new Map(rows.flat());
}
