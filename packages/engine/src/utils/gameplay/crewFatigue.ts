/**
 * When a tired crew takes its +1 to piloting rolls and to hit: MegaMek
 * Crew.java:1529-1600 (TO:AR p.166). The count goes up at the start of a
 * round for a unit on the map (Entity.java:8224): it equals the round number
 * from the first round on, and a late unit with `fromArrival` starts at 0 in
 * the round it arrives.
 */
import type { IUnitGameState } from '@/types/gameplay';
import type { ICrewFatigue } from '@/types/gameplay/CrewFatigue';
import type { MechCrewType } from '@/types/pilot/MechCrewType';

import {
  CockpitType,
  getNativeCockpitType,
} from '@/types/construction/CockpitType';

import { infantryKind } from './infantry/identity';

type TiringUnit = Pick<
  IUnitGameState,
  'crewFatigue' | 'gunnery' | 'piloting' | 'unitType' | 'combatState'
>;

/**
 * The first fatigued round of each skill for a crew of this rating. Campaign
 * fatigue brings both sooner: (points - 1) / 4, held to 0..4 and divided by
 * the crew slots, all in whole numbers (Crew.java:1571-1579).
 */
export function crewFatigueTurns(
  rating: number,
  { points, slots = 1 }: ICrewFatigue,
): { readonly piloting: number; readonly gunnery: number } {
  const step = Math.min(4, Math.max(0, Math.trunc((points - 1) / 4)));
  const sooner = Math.trunc(step / slots);
  const [piloting, gunnery] =
    rating > 5
      ? [10, 14]
      : rating > 3
        ? [14, 17]
        : rating > 1
          ? [17, 20]
          : [20, Infinity];
  return { piloting: piloting - sooner, gunnery: gunnery - sooner };
}

/**
 * Whether the unit's crew is fatigued for a skill this round. The rating is
 * the piloting skill, for infantry the better of both (Crew.java:1582-1588).
 */
function isFatigued(unit: TiringUnit, skill: 'piloting' | 'gunnery'): boolean {
  const { crewFatigue } = unit;
  if (!crewFatigue) return false;
  const piloting = unit.piloting ?? 5;
  const rating = infantryKind({
    unitType: unit.unitType,
    combatStateKind: unit.combatState?.kind,
  })
    ? Math.min(unit.gunnery ?? 4, piloting)
    : piloting;
  return (
    (crewFatigue.round ?? 1) >= crewFatigueTurns(rating, crewFatigue)[skill]
  );
}

/** What fatigue adds to a piloting roll (Entity.java:8958). */
export function pilotingFatigueModifier(unit: TiringUnit): number {
  return isFatigued(unit, 'piloting') ? 1 : 0;
}

/** What fatigue adds to hit (ComputeAttackerToHitMods.java:418). */
export function gunneryFatigueModifier(unit: TiringUnit): number {
  return isFatigued(unit, 'gunnery') ? 1 : 0;
}

/**
 * The line a unit's details show once its crew is fatigued. Gunnery always
 * tires after piloting, so a gunnery penalty means both.
 */
export function crewFatigueStatus(unit: TiringUnit): string | undefined {
  if (!pilotingFatigueModifier(unit)) return undefined;
  const also = gunneryFatigueModifier(unit) ? ' and to hit' : '';
  return `Crew Fatigued: +1 piloting${also}`;
}

const COCKPIT_CREWS: ReadonlyMap<CockpitType, MechCrewType> = new Map([
  [CockpitType.DUAL, 'DUAL'],
  [CockpitType.COMMAND_CONSOLE, 'COMMAND_CONSOLE'],
  [CockpitType.SMALL_COMMAND_CONSOLE, 'COMMAND_CONSOLE'],
  [CockpitType.SUPER_HEAVY_COMMAND_CONSOLE, 'COMMAND_CONSOLE'],
]);

/**
 * The crew a Mek's cockpit seats (CrewType.java, Mek.java:420-442,
 * TripodMek.java:116, QuadVee.java:165); undefined for one pilot and for every
 * other unit.
 */
export function mekCrewType(
  chassis: string | undefined,
  tonnage: number,
  cockpit: unknown,
): MechCrewType | undefined {
  if (chassis === undefined) return undefined;
  if (chassis === 'tripod')
    return tonnage > 100 ? 'SUPERHEAVY_TRIPOD' : 'TRIPOD';
  if (chassis === 'quadvee') return 'QUADVEE';
  const type =
    typeof cockpit === 'string' ? getNativeCockpitType(cockpit) : undefined;
  return type && COCKPIT_CREWS.get(type);
}
