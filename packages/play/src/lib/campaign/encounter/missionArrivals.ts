/**
 * Which units sent to a contract battle come as reinforcements, and on what
 * turn (MekHQ e7adc2c). The battle belongs to one lance; its whole company
 * starts on the map (MekHQ's own rule is the lance alone), and units from
 * anywhere else arrive with their force. A force that fails its reinforcement
 * roll (`StratConRulesManager.java:2491-2640`) is held up: it takes two or
 * three times as long. MekHQ can also have it intercepted or turned back,
 * which does not happen here. The roll belongs to the battle and the force, so
 * the launch page shows what will happen.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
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
  /** Its force failed the reinforcement roll. */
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
  /** How many times as long that force takes. */
  readonly delayOf: (group: string) => 1 | 2 | 3;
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
  const groups = new Map(
    [...campaign.forces.values()].flatMap(({ id, unitIds }) =>
      unitIds.map((unitId) => [unitId, id] as const),
    ),
  );
  return {
    present: new Set(getAllUnits(force, campaign.forces)),
    sooner:
      forceCommand(campaign.forces, force, roster).commander?.strategy ?? 0,
    groupOf: (unitId) => groups.get(unitId) ?? unitId,
    delayOf: (group) => {
      const random = createKeyedRandom(
        campaign,
        `reinforcements:${battle.id}:${group}`,
      );
      const die = () => Math.floor(random() * 6) + 1;
      const roll = die() + die();
      if (roll > 2 && roll >= target) return 1;
      return random() < 0.5 ? 2 : 3;
    },
  };
}

/**
 * The late units among those sent. A force comes with its slowest unit; one
 * whose speed is not known holds nobody up and starts on the map. When nobody
 * would start on the map, the first to arrive do.
 */
export function missionArrivals(
  terms: IReinforcementTerms | undefined,
  sent: readonly string[],
  speeds: ReadonlyMap<string, number>,
): MissionArrivals {
  if (!terms) return NO_ARRIVALS;
  const groups = new Map<string, string[]>();
  for (const id of sent) {
    if (terms.present.has(id) || !speeds.has(id)) continue;
    const group = terms.groupOf(id);
    groups.set(group, [...(groups.get(group) ?? []), id]);
  }
  const late = new Map<string, ILateArrival>();
  for (const [group, members] of groups) {
    const delay = terms.delayOf(group);
    const turn = arrivalTurn(
      members.map((id) => speeds.get(id) ?? 1),
      { sooner: terms.sooner, delay },
    );
    if (turn > 1)
      for (const id of members) late.set(id, { turn, delayed: delay > 1 });
  }
  const arrivalOf = arrivalsOfSide(
    sent,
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
export async function designArrivalSpeed({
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
