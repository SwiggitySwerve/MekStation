/**
 * MekHQ e7adc2c6f's monthly peacetime operating costs of a force
 * (finances/Accountant.java:884-975), from the running costs kept with each
 * unit's upkeep facts.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { Transaction } from '@/types/campaign/Transaction';
import type { IUnitRunningTechnology } from '@/types/campaign/UnitCombatState';

import { CampaignType } from '@/types/campaign/CampaignType';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { getAllUnits } from '@/types/campaign/Force';
import { Money } from '@/types/campaign/Money';
import {
  campaignUnitQuirks,
  yearsObsolete,
} from '@/utils/gameplay/quirkModifiers/campaignQuirks';
import { hasQuirk } from '@/utils/gameplay/quirkModifiers/catalog';

export interface IPeacetimeCosts {
  /** C-bills a month. */
  readonly spareParts: number;
  readonly ammunition: number;
  readonly fuel: number;
  readonly total: number;
  /** Units whose running costs are not known; they add nothing. */
  readonly unknown: number;
}

/** Unit.java:9296. */
const C_BILLS_PER_HYDROGEN_TON = 15_000;

/** SparePartsQuirkMultiplier.java:55-91. */
function sparePartsQuirkMultiplier(
  quirks: readonly string[],
  year: number,
): number {
  const has = (id: string) => hasQuirk(quirks, id);
  const rugged = has('easy_maintain') || has('rugged_1') || has('rugged_2');
  const ubiquitous = has('ubiquitous_is') || has('ubiquitous_clan');
  // x1.1 once obsolete, and 0.1 more for every full 20 years since.
  const since = yearsObsolete(quirks, year);
  return (
    (rugged ? 0.8 : 1) *
    (has('difficult_maintain') ? 1.25 : 1) *
    (has('non_standard') ? 2 : 1) *
    (since === undefined ? 1 : 1.1 + 0.1 * Math.floor(since / 20)) *
    (ubiquitous ? 0.75 : 1)
  );
}

/**
 * What the parts-by-technology option multiplies a unit's spare parts by
 * (Unit.java:9056-9105): 1 while it is off.
 */
function technologyMultiplier(
  campaign: ICampaign,
  technology: IUnitRunningTechnology = {},
): number {
  if (campaign.options.runningCostsByTechnology !== true) return 1;
  const { rating, engine, clan } = technology;
  const year = campaign.currentDate.getUTCFullYear();
  const keepsOldTechnology =
    campaign.campaignType === CampaignType.CLAN ||
    campaign.campaignType === CampaignType.COMSTAR ||
    campaign.factionId === 'comstar';
  // Ratings E and F are better than D.
  const scarce = rating && year >= 2860 && year < 3040 && !keepsOldTechnology;
  const rated = rating === 'F' ? 1.25 : rating === 'E' ? 1.1 : 1;
  const engines = { xl: 2.5, light: 1.5, standardFusionVehicle: 2 };
  const clanUnit = !clan || year < 3049 ? 1 : year < 3071 ? 5 : 4;
  return (scarce ? 5 : 1) * rated * (engine ? engines[engine] : 1) * clanUnit;
}

/** The force's units, which maintenance is also charged for. */
function forceUnitIds(campaign: ICampaign): readonly string[] {
  const root = campaign.forces.get(campaign.rootForceId);
  return root ? getAllUnits(root, campaign.forces) : [];
}

/**
 * A month of spare parts, training ammunition and fuel for `unitIds` (default:
 * every unit of the force). The hydrogen all their fusion engines make is taken
 * off each unit's own use, not shared out once (Accountant.java:938-950,
 * Unit.java:9362-9368).
 */
export function monthlyPeacetimeCosts(
  campaign: ICampaign,
  unitIds: readonly string[] = forceUnitIds(campaign),
): IPeacetimeCosts {
  const known = unitIds.flatMap((unitId) => {
    const limits = campaign.unitMaxStates?.[unitId];
    const costs = limits?.newPrice?.upkeep?.runningCosts;
    return costs ? [{ costs, quirks: limits.maintenanceQuirks }] : [];
  });
  const made = known.reduce(
    (tons, { costs }) => tons + (costs.hydrogenMade ?? 0),
    0,
  );
  let parts = 0;
  let rounds = 0;
  let burnt = 0;
  for (const { costs, quirks } of known) {
    parts +=
      costs.spareParts *
      sparePartsQuirkMultiplier(
        campaignUnitQuirks(campaign.options, quirks),
        campaign.currentDate.getUTCFullYear(),
      ) *
      technologyMultiplier(campaign, costs.technology);
    rounds += costs.ammunition;
    burnt +=
      costs.fuel +
      Math.max(0, (costs.hydrogenUsed ?? 0) - made) * C_BILLS_PER_HYDROGEN_TON;
  }
  const spareParts = new Money(parts).amount;
  const ammunition = new Money(rounds).amount;
  const fuel = new Money(burnt).amount;
  return {
    spareParts,
    ammunition,
    fuel,
    total: new Money(spareParts + ammunition + fuel).amount,
    unknown: unitIds.length - known.length,
  };
}

/**
 * The peacetime costs charged on `date`: none unless the option is on, on the
 * first of a month that has not been charged yet. One entry, or one each for
 * spare parts, ammunition and fuel; an amount of zero makes no entry
 * (Finances.java:404-465).
 */
export function peacetimeCharges(
  campaign: ICampaign,
  date: Date,
): readonly Transaction[] {
  const { options, finances } = campaign;
  if (options.peacetimeCosts !== true || date.getUTCDate() !== 1) return [];
  const prefix = `tx-peacetime-${date.toISOString().slice(0, 7)}`;
  if (finances.transactions.some(({ id }) => id.startsWith(prefix))) return [];
  const costs = monthlyPeacetimeCosts(campaign);
  const entries: readonly (readonly [string, string, number])[] =
    options.peacetimeCostsShown === true
      ? [
          ['parts', 'Spare Parts', costs.spareParts],
          ['ammunition', 'Training Ammunition', costs.ammunition],
          ['fuel', 'Fuel', costs.fuel],
        ]
      : [['total', 'Peacetime Running Costs', costs.total]];
  return entries
    .filter(([, , amount]) => Math.round(amount) > 0)
    .map(([key, description, amount]) => ({
      id: `${prefix}-${key}`,
      type: TransactionType.Maintenance,
      amount: new Money(amount).rounded(),
      date,
      description,
    }));
}
