/**
 * The planets a force can order a part from: its own, and those within the
 * campaign's search radius in jumps. MekHQ e7adc2c6f Systems.java:220-241 (which
 * and in what order) and Campaign.java:5589-5616 (how long one takes to send).
 * Needs the star map (loadStarMap).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { starMap } from '@/lib/starmap/starMap';

import type { IAcquisitionModifier } from './acquisitionRoll';

import { roll1d6 } from '../utils/campaignDice';
import { type RandomFn, type TransitUnit } from './deliveryTime';
import { acquisitionModifiers } from './planetaryModifiers';

/** One jump, in light years, as MekHQ counts it here (Systems.java:221-229). */
const JUMP_LY = 30;

export interface ISupplyPlanet {
  readonly systemId: string;
  readonly name: string;
  /** Straight-line distance in jumps; 0 for the force's own planet. */
  readonly jumps: number;
  /** Everything that changes the roll to find `partId` there. */
  modifiers(partId: string): readonly IAcquisitionModifier[];
  /** Days until a part sent from there arrives. */
  deliveryDays(random: RandomFn): number;
}

/** The sum of `count` six-sided dice (MegaMek Compute.d6(int)). */
function dice(count: number, random: RandomFn): number {
  let sum = 0;
  for (let die = 0; die < count; die++) sum += roll1d6(random);
  return sum;
}

/** The part of the delivery time left to chance, Campaign.java:5610-5614. */
function handlingDays(
  unit: TransitUnit,
  jumps: number,
  random: RandomFn,
): number {
  switch (unit) {
    case 'month':
      return 30 + dice(14 * (1 + jumps), random);
    case 'week':
      return 7 + dice(4 * (1 + jumps), random);
    case 'day':
      return dice(1 + jumps, random);
  }
}

/**
 * Days to send a part `jumps` jumps to the force: a week's recharge after each
 * jump but the first, the way to the jump point at both ends, and handling.
 */
function transitDays(
  unit: TransitUnit,
  fromId: string,
  toId: string,
  jumps: number,
  random: RandomFn,
): number {
  const inSystem = (id: string): number =>
    jumps > 0 ? Math.ceil(starMap().daysToJumpPoint(id) ?? 0) : 0;
  return (
    Math.max(jumps - 1, 0) * 7 +
    inSystem(toId) +
    inSystem(fromId) +
    handlingDays(unit, jumps, random)
  );
}

/** Somebody holds the system and lives there (Planet.java:854-867). */
function trades({ isAbandoned, population }: IStarSystem): boolean {
  return !isAbandoned && population !== 0;
}

/**
 * The force's own planet first, then every planet within `partSearchJumps` that
 * trades, by jumps and then by the way to its jump point. A campaign without
 * the number searches its own planet only. A system whose star has no jump
 * point (class O) sends nothing.
 */
export function supplyPlanets(campaign: ICampaign): readonly ISupplyPlanet[] {
  const { currentDate, options } = campaign;
  const map = starMap();
  const homeId = campaign.currentSystemId ?? 'terra';
  const home = map.findSystem(homeId, currentDate);
  const radius = (options.partSearchJumps ?? 0) * JUMP_LY;
  const nearby =
    home && radius > 0
      ? map
          .systemsOn(currentDate)
          .flatMap((system) => {
            const distance = Math.hypot(
              system.position.x - home.position.x,
              system.position.y - home.position.y,
            );
            const toPoint = map.daysToJumpPoint(system.id) ?? Infinity;
            return system.id !== homeId &&
              distance <= radius &&
              trades(system) &&
              Number.isFinite(toPoint)
              ? [{ system, distance, toPoint }]
              : [];
          })
          .sort(
            (a, b) =>
              Math.ceil(a.distance / JUMP_LY) -
                Math.ceil(b.distance / JUMP_LY) ||
              a.toPoint - b.toPoint ||
              a.distance - b.distance,
          )
      : [];

  const planet = (
    systemId: string,
    name: string,
    jumps: number,
  ): ISupplyPlanet => ({
    systemId,
    name,
    jumps,
    modifiers: (partId) =>
      acquisitionModifiers({ ...campaign, currentSystemId: systemId }, partId),
    deliveryDays: (random) =>
      transitDays(
        options.acquisitionTransitUnit ?? 'month',
        systemId,
        homeId,
        jumps,
        random,
      ),
  });
  return [
    planet(homeId, home?.name ?? homeId, 0),
    ...nearby.map(({ system, distance }) =>
      planet(system.id, system.name, Math.ceil(distance / JUMP_LY)),
    ),
  ];
}
