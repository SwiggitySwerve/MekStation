/**
 * The one owner of "campaign record to battle unit": the condition a roster
 * unit starts its next battle in. Every campaign launch records it on the
 * unit in the battle's opening, and `applyUnitDelta` turns the finished
 * battle back into the record. See battleCondition.RULES.md.
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { IPreparedBattleData } from '@/lib/battle-session/preBattleSessionBuilder';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';
import type { IBombLoad, IGameUnit } from '@/types/gameplay';
import type { CampaignCondition } from '@/types/gameplay/CampaignCondition';
import type { ICrewFatigue } from '@/types/gameplay/CrewFatigue';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { hasLeftoverWounds } from '@/lib/campaign/personnel/statusRules';
import {
  fightingCrew,
  launchCrewSkills,
  mostTired,
} from '@/lib/campaign/personnel/vehicleCrew';
import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';
import { whyUnitStaysHome } from '@/types/campaign/unitStaysHome';
import { GameSide } from '@/types/gameplay';
import { PILOT_DEATH_WOUND_THRESHOLD } from '@/utils/gameplay/damage/constants';

import { battleCrewFatigue } from '../fatigue/fatigue';
import { unitMaxStateFromAdapted } from '../maxState/unitMaxStateResolver';
import { battleToughness, type WithToughness } from '../personnel/toughness';
import { blownOffLimbs } from '../repair/blownOffLimb';
import { storedBombs } from './bombStores';

/** What the record holds at each place the design has, never above its limit. */
function pointsLeft(
  maximum: Readonly<Record<string, number>>,
  recorded: Readonly<Record<string, number>> | undefined,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(maximum).map(([place, max]) => {
      const left = recorded?.[place];
      return [
        place,
        typeof left === 'number' && Number.isFinite(left)
          ? Math.min(max, Math.max(0, Math.ceil(left)))
          : max,
      ];
    }),
  );
}

export interface ICampaignUnitRecord {
  /** Names the unit when it cannot deploy. */
  readonly name: string;
  readonly state: IUnitCombatState | null | undefined;
  readonly pilotWounds: number;
  /** Only where the campaign clock cools machines (Solo); otherwise zero. */
  readonly heat?: number;
  /** What the stores hold for its bombs (`storedBombs`). */
  readonly bombs?: IBombLoad;
}

/**
 * A unit with no record yet starts whole. Damaged parts from records older
 * than `IDestroyedComponent.hits` stay on the repair list but name no slot,
 * so they do not reach the battle. An encounter can be older than the battle
 * that destroyed or disabled its unit or killed its pilot, so a destroyed
 * unit, one that must stay home and a dead pilot are refused here as well.
 */
export function battleCondition(
  design: IAdaptedUnit,
  record: ICampaignUnitRecord,
): CampaignCondition {
  const { name, state, pilotWounds } = record;
  const limits = unitMaxStateFromAdapted(state?.unitId ?? design.id, design);
  if (state && deriveRosterReadiness(state, limits) === 'Destroyed')
    throw new Error(`${name} is destroyed and cannot deploy.`);
  const staysHome = state && whyUnitStaysHome(state, limits);
  if (staysHome) throw new Error(`${name} cannot deploy. ${staysHome}`);
  if (pilotWounds >= PILOT_DEATH_WOUND_THRESHOLD)
    throw new Error(`The pilot of ${name} is dead and cannot deploy.`);
  return recordedCondition(design, record);
}

/**
 * The record as a battle's opening holds it, without asking whether the unit
 * may go out. A settlement compares this with the opening of a battle that is
 * already fought, perhaps from before a rule that would refuse the unit today.
 */
export function recordedCondition(
  design: IAdaptedUnit,
  { state, pilotWounds, heat = 0, bombs }: Omit<ICampaignUnitRecord, 'name'>,
): CampaignCondition {
  const limits = unitMaxStateFromAdapted(state?.unitId ?? design.id, design);
  const armor = pointsLeft(
    limits.maxArmorPerLocation,
    state?.currentArmorPerLocation,
  );
  const structure = pointsLeft(
    limits.maxStructurePerLocation,
    state?.currentStructurePerLocation,
  );
  const [lost, ...alsoLost] = Object.entries(limits.maxStructurePerLocation)
    .filter(
      ([place, max]) =>
        state?.destroyedLocations.includes(place) ||
        (structure[place] === 0 && max > 0),
    )
    .map(([place]) => place);
  // A blown-off limb stays in the workshop with the points it has.
  for (const limb of state ? blownOffLimbs(state) : [])
    for (const points of [armor, structure])
      if (limb in points) points[limb] = 0;
  const [hit, ...otherHits] = (state?.destroyedComponents ?? [])
    .flatMap((component) => component.hits ?? [])
    // An aircraft is hit in an arc, which has armor and no structure.
    .filter(({ location }) =>
      Object.hasOwn(design.aerospaceInit ? armor : structure, location),
    );
  return {
    pilotWounds,
    heat,
    armor,
    structure,
    ammo: pointsLeft(limits.maxAmmoPerBin, state?.ammoRemaining),
    ...(lost && { destroyedLocations: [lost, ...alsoLost] }),
    ...(hit && { criticalHits: [hit, ...otherHits] }),
    ...(bombs &&
      (design.aerospaceInit?.bombCapacity ||
        design.aerospaceInit?.bayCapacity) && { bombs }),
  };
}

/** The wounds a roster pilot brings along. One back on duty has recovered. */
export function pilotBattleWounds(
  pilot:
    | Pick<
        ICampaignRosterEntry,
        'status' | 'departureReason' | 'wounds' | 'recoveryTime' | 'injuries'
      >
    | undefined,
): number {
  return !pilot || hasLeftoverWounds(pilot) ? 0 : pilot.wounds;
}

/** What a campaign's launch needs to tell how tired and how good each crew is. */
export interface IBattleFatigueSource {
  readonly campaign: Pick<
    ICampaign,
    'options' | 'factionId' | 'campaignType' | 'unitMaxStates'
  >;
  /** The pilots' own records, before `withCrewSkills`. */
  readonly crew: readonly IPilot[];
}

/**
 * A unit's fatigue: that of the most tired person aboard, its driver or a
 * fit member of its crew. Undefined with fatigue off.
 */
export function unitCrewFatigue(
  { campaign, crew }: IBattleFatigueSource,
  unit: Pick<IRosterUnitProjection, 'crewIds'> | undefined,
  driver: ICampaignRosterEntry | undefined,
  entries: readonly ICampaignRosterEntry[],
  crewSlots: number | undefined,
): ICrewFatigue | undefined {
  return mostTired(
    [driver, ...fightingCrew(unit, entries)].map((entry) =>
      battleCrewFatigue(
        campaign,
        entry,
        crew.find(({ id }) => id === entry?.pilotId) ?? null,
        crewSlots,
      ),
    ),
  );
}

/**
 * Each seat's own skills, for a 'Mech with somebody named besides its pilot.
 * Empty for every other unit, whose battle then carries nothing new.
 */
export function namedSeatSkills(
  { campaign, crew }: IBattleFatigueSource,
  unit: IRosterUnitProjection | undefined,
  entries: readonly ICampaignRosterEntry[],
): Pick<IGameUnit, 'crewSkills'> {
  const crewSkills = launchCrewSkills(
    unit,
    unit && campaign.unitMaxStates?.[unit.unitId],
    entries,
    ({ pilotId, statblockData }) =>
      crew.find(({ id }) => id === pilotId)?.skills ?? statblockData,
    campaign.options,
  )?.crewSkills;
  return crewSkills ? { crewSkills } : {};
}

/**
 * The prepared battle units, each roster-linked player unit in its recorded
 * condition. Opponents are made for one mission and the campaign keeps no
 * record of them. Heat is not carried: machines cool between missions. The
 * campaign in `source` tells what bombs the stores hold, how tough each pilot
 * is, who sits where and, with campaign fatigue on, how tired every crew is.
 */
export function withCampaignConditions(
  prepared: Pick<
    IPreparedBattleData,
    'gameUnits' | 'playerAdapted' | 'opponentAdapted' | 'unitManifest'
  >,
  unitCombatStates: Readonly<Record<string, IUnitCombatState>> | undefined,
  pilots: readonly ICampaignRosterEntry[],
  source?: IBattleFatigueSource & {
    readonly campaign: Parameters<typeof storedBombs>[0] & WithToughness;
  },
  units: readonly IRosterUnitProjection[] = [],
): IGameUnit[] {
  const designs = [...prepared.playerAdapted, ...prepared.opponentAdapted];
  const bombs = source && storedBombs(source.campaign);
  return prepared.gameUnits.map((unit) => {
    const entry =
      unit.side === GameSide.Player
        ? prepared.unitManifest[unit.id]
        : undefined;
    const linked = entry && 'rosterUnitId' in entry ? entry : undefined;
    const pilot = linked
      ? pilots.find(({ pilotId }) => pilotId === unit.pilotRef)
      : undefined;
    const design = designs.find(({ id }) => id === unit.id);
    const rosterUnit = units.find(
      ({ unitId }) => unitId === linked?.rosterUnitId,
    );
    const crewFatigue =
      source &&
      unitCrewFatigue(source, rosterUnit, pilot, pilots, design?.crewSlots);
    const tired = crewFatigue
      ? {
          ...unit,
          crewFatigue:
            unit.arrivesOnTurn === undefined
              ? crewFatigue
              : { ...crewFatigue, fromArrival: true as const },
        }
      : unit;
    if (!linked) return tired;
    if (!design) throw new Error(`No construction for unit '${unit.id}'`);
    return {
      ...tired,
      ...(source && {
        ...namedSeatSkills(source, rosterUnit, pilots),
        ...battleToughness(source.campaign, unit.pilotRef),
      }),
      campaignCondition: battleCondition(design, {
        name: unit.name,
        state: unitCombatStates?.[linked.rosterUnitId],
        pilotWounds: pilotBattleWounds(pilot),
        bombs,
      }),
    };
  });
}
