/**
 * The monthly base of a new offer's pay, after MekHQ e7adc2c
 * finances/Accountant.java:1038-1113 (getContractBase).
 *
 * MekHQ's CamOps pay is this base times the contract's pay multiplier a month
 * (CamOpsContractDeterminationPay.java:70-73), paid for each month
 * (LegacyContractConverter.java:368-376). So an offer's whole pay is months x
 * base; the market then applies standing, the pay term and the campaign's pay
 * multiplier, once each, as it does to its own base.
 *
 * MekHQ has no floor: a company with nothing priced has a base of 0. An offer
 * here must not pay nothing, so 0 comes back as undefined and the market keeps
 * its own pay by kind of work. A unit without a known price adds nothing.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { unitPriceMultiplier } from '@/lib/finances/equipmentPrice';
import { monthlyPeacetimeCosts } from '@/lib/finances/peacetimeCost';
import {
  isEligibleForSalary,
  monthlySalary,
} from '@/lib/finances/salaryService';
import { unitSaleValue } from '@/lib/finances/unitSaleValue';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { ForceRole } from '@/types/campaign/enums/ForceRole';
import { getAllSubForces, getAllUnits } from '@/types/campaign/Force';

import { unitTypeContractValue } from './unitTypeValues';

/** The people a company pays; a campaign record does not hold them itself. */
export interface IContractCrew {
  readonly entries: readonly ICampaignRosterEntry[];
  readonly pilots: ReadonlyMap<string, IPilot>;
}

export const NO_CREW: IContractCrew = { entries: [], pilots: new Map() };

/** MekHQ counts standard combat formations only (Accountant.java:777-783). */
const NOT_COMBAT: ReadonlySet<ForceRole> = new Set([
  ForceRole.SUPPORT,
  ForceRole.CONVOY,
  ForceRole.SECURITY,
]);

/**
 * Diminishing pay (AlternatePaymentModelValues.java:120-122, 426-471): from the
 * unit after two Inner Sphere battalions (72; a campaign has no faction of its
 * own), the cheapest last.
 */
const FULL_VALUE_UNITS = 72;
const SLOPE = 0.1233;
const LEAST_SHARE = 0.1;

function combatUnitIds({ forces, rootForceId }: ICampaign): string[] {
  const root = forces.get(rootForceId);
  if (!root) return [];
  const ids = [root, ...getAllSubForces(root, forces)]
    .filter((force) => !NOT_COMBAT.has(force.forceType))
    .flatMap((force) => force.unitIds);
  return Array.from(new Set(ids));
}

/**
 * The percent of its price a unit of this group pays a month, or 0 when it is
 * left out (Accountant.java:796-833 and 1145-1167). A small craft counts when
 * DropShips do, at the share of other units.
 */
function sharePercent({ options }: ICampaign, group = ''): number {
  const kind = group.split('/')[0];
  const dropShip = options.contractDropShipPercent ?? 1;
  if (kind === 'infantry' && options.contractPayWithoutInfantry) return 0;
  if (kind === 'dropShip') return dropShip;
  if (kind === 'warShip') return options.contractWarShipPercent ?? 0;
  if (kind === 'jumpShip' || kind === 'spaceStation')
    return options.contractJumpShipPercent ?? 0;
  if (kind === 'smallCraft' && !dropShip) return 0;
  return options.contractEquipmentPercent ?? 5;
}

/** The share of the combat units' new or selling prices (getForceValue). */
function forceValue(campaign: ICampaign, unitIds: readonly string[]): number {
  const { options } = campaign;
  const values = unitIds.flatMap((unitId) => {
    const price = campaign.unitMaxStates?.[unitId]?.newPrice;
    if (!price) return [];
    const percent = sharePercent(campaign, price.priceGroup);
    if (!percent) return [];
    const value = options.contractPayBySaleValue
      ? unitSaleValue(campaign, unitId, price, price.cBills).price
      : price.cBills * unitPriceMultiplier(options, price);
    return [(value * percent) / 100];
  });
  return totalValue(campaign, values);
}

/** The sum of unit values, the diminishing pay taken off the cheapest. */
function totalValue({ options }: ICampaign, values: number[]): number {
  values.sort((a, b) => b - a);
  return values.reduce((total, value, index) => {
    const past = index - FULL_VALUE_UNITS + 1;
    if (!options.contractPayDiminishing || past <= 0) return total + value;
    const divisor = 1 + SLOPE * past;
    return total + value * Math.max(LEAST_SHARE, 1 / (divisor * divisor));
  }, 0);
}

/**
 * MekHQ's set values in place of prices (Accountant.java:1052-1068); selling
 * prices halve them.
 */
function typeValue(campaign: ICampaign, unitIds: readonly string[]): number {
  const total = totalValue(
    campaign,
    unitIds.map((unitId) => unitTypeContractValue(campaign, unitId)),
  );
  return campaign.options.contractPayBySaleValue ? total / 2 : total;
}

/** A month of these people's salaries (getSalaryTotal, Accountant.java:279). */
function salaries(
  { options }: ICampaign,
  entries: readonly ICampaignRosterEntry[],
  pilots: IContractCrew['pilots'],
): number {
  return entries
    .filter(
      (entry) =>
        isEligibleForSalary(entry) &&
        !(
          options.contractPayWithoutInfantry &&
          entry.primaryRole === CampaignPersonnelRole.SOLDIER
        ),
    )
    .reduce(
      (total, entry) =>
        total +
        monthlySalary(entry, pilots.get(entry.pilotId) ?? null, options).amount,
      0,
    );
}

/**
 * With running costs on, both price bases are MekHQ's peacetime base
 * (Accountant.java:1076-1094): three quarters of a month of spare parts,
 * ammunition, fuel and, when salaries are paid, the salaries of the people
 * assigned to units in any formation (118-138), plus the share of unit prices.
 */
function peacetimeBase(
  campaign: ICampaign,
  { entries, pilots }: IContractCrew,
): number {
  const root = campaign.forces.get(campaign.rootForceId);
  const inForce = new Set(root ? getAllUnits(root, campaign.forces) : []);
  const crews = entries.filter(
    (entry) => entry.assignedUnitId && inForce.has(entry.assignedUnitId),
  );
  const running =
    monthlyPeacetimeCosts(campaign).total +
    (campaign.options.payForSalaries ? salaries(campaign, crews, pilots) : 0);
  return 0.75 * running + forceValue(campaign, combatUnitIds(campaign));
}

/**
 * C-bills a month the campaign's basis pays before multipliers; undefined for
 * the old rule (absent or 'work') and when the base comes to nothing. Pay by
 * unit type takes the place of every basis.
 */
export function monthlyContractBase(
  campaign: ICampaign,
  crew: IContractCrew = NO_CREW,
): number | undefined {
  const basis = campaign.options.contractPayBasis ?? 'work';
  const byType = campaign.options.contractPayByUnitType === true;
  if (basis === 'work' && !byType) return;
  const base = byType
    ? typeValue(campaign, combatUnitIds(campaign))
    : campaign.options.peacetimeCosts
      ? peacetimeBase(campaign, crew)
      : basis === 'equipment'
        ? forceValue(campaign, combatUnitIds(campaign))
        : salaries(campaign, crew.entries, crew.pilots);
  return base > 0 ? base : undefined;
}
