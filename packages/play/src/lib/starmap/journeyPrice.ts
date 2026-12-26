/**
 * What a journey costs under the option Real Journey Costs: the ships a
 * company hires, after MekHQ e7adc2c TransportCostCalculations.java (rates
 * :62-104). The crew of a hired ship is a regular one. Stores are not weighed,
 * so MekHQ's price for cargo (83 C-bills a ton each month) is left out. A
 * DropShip of the company's own costs a bay like other units; MekHQ gives it a
 * collar and lets it carry the rest.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { isRosterPilotPresent } from '@/lib/campaign/personnel/statusRules';
import { isBeyondRepair } from '@/lib/finances/beyondRepair';
import { Money } from '@/types/campaign/Money';

const DAYS_A_MONTH = 30.436875;
/** A DropShip's place on a JumpShip, a week. */
const COLLAR_A_WEEK = 100_000;
const COLLARS_PER_JUMPSHIP = 4;
const JUMP = 100_000;
const BAYS_PER_DROPSHIP = 14;
const PEOPLE_PER_BAY = 15;
const PASSENGER_BAY = 100_000;

/** A kind of bay: C-bills a month, and how many units share one. */
interface IBay {
  readonly rate: number;
  readonly holds: number;
}
const bay = (rate: number, holds = 1): IBay => ({ rate, holds });

const MECH = bay(50_000);
const LIGHT_VEHICLE = bay(25_000);
const HEAVY_VEHICLE = bay(50_000);
const SUPER_HEAVY_VEHICLE = bay(100_000);
/** Also a unit whose saved record does not say what it is. */
const OTHER = bay(50_000);
const BAYS: Readonly<Record<string, IBay>> = {
  mech: MECH,
  fighter: bay(50_000),
  smallCraft: bay(100_000),
  protoMech: bay(100_000, 5),
  battleArmor: bay(100_000, 4),
  infantry: bay(100_000, 4),
};

function bayOf(group = '', tons = 0): IBay {
  const kind = group.split('/')[0] ?? '';
  if (kind === 'vehicle' || kind === 'supportVehicle') {
    if (tons > 100) return SUPER_HEAVY_VEHICLE;
    return tons > 50 ? HEAVY_VEHICLE : LIGHT_VEHICLE;
  }
  return BAYS[kind] ?? OTHER;
}

/** Who and what goes along. */
export interface ITravellers {
  readonly units: readonly Pick<IRosterUnitProjection, 'unitId'>[];
  readonly pilots: readonly ICampaignRosterEntry[];
}

/**
 * The price of a journey of these jumps and days for the whole company: every
 * unit that is not beyond repair, and everyone who is here. In whole C-bills.
 */
export function realJourneyPrice(
  { unitCombatStates, unitMaxStates }: ICampaign,
  { units, pilots }: ITravellers,
  { jumps, days }: { readonly jumps: number; readonly days: number },
): Money {
  const counts = new Map<IBay, number>();
  for (const { unitId } of units) {
    const state = unitCombatStates[unitId];
    const limits = unitMaxStates?.[unitId];
    if (state && isBeyondRepair(state, limits)) continue;
    const { priceGroup, upkeep } = limits?.newPrice ?? {};
    const kind = bayOf(priceGroup, upkeep?.tons);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const hired = [...counts].map(
    ([{ rate, holds }, count]) => [rate, Math.ceil(count / holds)] as const,
  );
  const people = pilots.filter(isRosterPilotPresent).length;
  hired.push([PASSENGER_BAY, Math.ceil(people / PEOPLE_PER_BAY)]);

  const bays = hired.reduce((sum, [, count]) => sum + count, 0);
  const dropShips = Math.ceil(bays / BAYS_PER_DROPSHIP);
  const jumpShips = Math.ceil(dropShips / COLLARS_PER_JUMPSHIP);
  const aDay =
    hired.reduce(
      (sum, [rate, count]) => sum + Math.round((count * rate) / DAYS_A_MONTH),
      0,
    ) + Math.round((dropShips * COLLAR_A_WEEK) / 7);
  return new Money(aDay * days + JUMP * jumpShips * jumps);
}
