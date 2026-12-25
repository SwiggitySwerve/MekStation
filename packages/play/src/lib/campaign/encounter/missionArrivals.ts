/**
 * Which units sent to a contract battle come as reinforcements, and on what
 * turn (MekHQ e7adc2c). The battle belongs to one lance; its whole company
 * starts on the map (MekHQ's own rule is the lance alone), and units from
 * anywhere else arrive with their force. Each such force rolls once, at the
 * launch (`StratConRulesManager.java:2491-2650`): a 2 turns it back whatever
 * the target is, any other failure makes it take two or three times as long.
 * MekHQ can also have it intercepted, which counts as late here. The result is
 * kept on the battle, and the dice belong to the battle and the force, so
 * another launch never rolls anew.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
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
import { createKeyedRandom } from '../utils/campaignRng';

/** `REINFORCEMENT_TARGET_NUMBER`, CampaignOption.java:1133. */
const REINFORCEMENT_TARGET = 7;
/** Regular among the skill levels an enemy is rated in (`enemySkill`). */
const REGULAR = 2;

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
  /** How the roll can end, in percent. */
  readonly chances: IReinforcementChances;
  /** The force's result, or undefined while it has not rolled. */
  readonly resultOf: (group: string) => ReinforcementRoll | undefined;
  readonly roll: (group: string) => ReinforcementRoll;
}

export type ReinforcementRoll = Omit<IReinforcementResult, 'unitIds'>;

export interface IReinforcementChances {
  readonly onTime: number;
  readonly late: number;
  readonly turnedBack: number;
}

/** The chances of two dice against `target`, in whole percent. */
export function reinforcementChances(target: number): IReinforcementChances {
  const totals = [1, 2, 3, 4, 5, 6].flatMap((a) =>
    [1, 2, 3, 4, 5, 6].map((b) => a + b),
  );
  const percent = (count: number) => Math.round((100 * count) / totals.length);
  const onTime = percent(
    totals.filter((total) => total > 2 && total >= target).length,
  );
  const turnedBack = percent(1);
  return { onTime, late: 100 - onTime - turnedBack, turnedBack };
}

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
 * The terms the units of a contract battle arrive under, or undefined when
 * everybody starts on the map: the campaign does not use the rule, the battle
 * belongs to no force, or several players share it, since one of them could
 * have to wait.
 */
export function reinforcementTerms(
  campaign: ICampaign,
  missionId: string | null,
  battle: IContractBattle | undefined,
  roster: ICommandRoster,
): IReinforcementTerms | undefined {
  const contract = missionId ? campaign.missions.get(missionId) : undefined;
  const force = battle && forceAtBattle(campaign, battle);
  if (
    !campaign.options.reinforcementsArriveLater ||
    campaign.coopSession ||
    !contract ||
    !isContract(contract) ||
    !battle ||
    !force
  )
    return undefined;
  const target = reinforcementTarget(contract);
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
    if (total > 2 && total >= target) return { result: 'onTime' };
    return { result: 'late', delay: random() < 0.5 ? 2 : 3 };
  };
  return {
    present,
    sooner:
      forceCommand(campaign.forces, force, roster).commander?.strategy ?? 0,
    groupOf: (unitId) => groups.get(unitId) ?? unitId,
    chances: reinforcementChances(target),
    resultOf: launchedBefore ? roll : (group) => kept?.[group],
    roll,
  };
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

/** Whether a launch with these units still has a force to roll for. */
export const rollsOpen = (
  terms: IReinforcementTerms,
  sent: readonly string[],
): boolean =>
  Array.from(forcesSent(terms, sent).keys()).some(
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
 * counts as on time, and one that was turned back is not among the units.
 */
export function missionArrivals(
  terms: IReinforcementTerms | undefined,
  sent: readonly string[],
  speeds: ReadonlyMap<string, number>,
): MissionArrivals {
  if (!terms) return NO_ARRIVALS;
  const coming = sent.filter(
    (id) =>
      terms.present.has(id) ||
      terms.resultOf(terms.groupOf(id))?.result !== 'turnedBack',
  );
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

/** How fast a design comes to a battle. */
async function designArrivalSpeed({
  unitRef,
  sourceVersion,
}: {
  readonly unitRef: string;
  readonly sourceVersion?: number;
}): Promise<number | undefined> {
  // The rule comes with the battle engine, which a page loads on demand.
  const [{ adaptUnit }, { customCombatVersionReader }] = await Promise.all([
    import('@/engine/adapters/CompendiumAdapter'),
    import('@/services/units/customCombatVersionReader'),
  ]);
  const unit = await adaptUnit(
    unitRef,
    {},
    sourceVersion === undefined
      ? undefined
      : customCombatVersionReader(sourceVersion),
  );
  return unit ? arrivalSpeed(unit) : undefined;
}

export async function readArrivalSpeeds(
  units: readonly Pick<
    IRosterUnitProjection,
    'unitId' | 'unitRef' | 'sourceVersion'
  >[],
): Promise<ReadonlyMap<string, number>> {
  const rows = await Promise.all(
    units.map(async ({ unitId, unitRef, sourceVersion }) => {
      const speed =
        unitRef && (await designArrivalSpeed({ unitRef, sourceVersion }));
      return speed === undefined || speed === ''
        ? []
        : [[unitId, speed] as const];
    }),
  );
  return new Map(rows.flat());
}
