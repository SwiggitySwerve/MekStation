/**
 * What maintaining one owned unit costs on a quiet day, before the campaign's
 * multipliers. MekHQ e7adc2c6f unit/Unit.java:4108-4183 prices a week by kind
 * of unit, or a yearly share of the unit's price.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IUnitNewPrice,
  IUnitUpkeepFacts,
} from '@/types/campaign/UnitCombatState';

import { campaignUnitQuirks } from '@/utils/gameplay/quirkModifiers/campaignQuirks';
import { getRuggedMaintenanceMultiplier } from '@/utils/gameplay/quirkModifiers/defensiveQuirks';

import { unitPriceMultiplier } from './equipmentPrice';
import { unitSaleValue } from './unitSaleValue';

/**
 * C-bills a week for the kinds that pay the same for every unit, Unit.java:
 * 4150-4180. ProtoMechs have no branch and cost nothing.
 */
const WEEKLY: Readonly<Record<string, number>> = {
  vehicle: 25,
  vtol: 65,
  supportVehicle: 25,
  protoMech: 0,
  dropShip: 500,
  jumpShip: 800,
  spaceStation: 800,
  warShip: 5000,
};

/**
 * MekHQ's week of one unit, Unit.java:4150-4180. A squad or suit count the
 * campaign does not know gives undefined; an unknown OmniMech, OmniFighter or
 * conventional fighter pays as the ordinary one. Small craft are aerospace.
 */
function weeklyCost(
  kind: string,
  facts: IUnitUpkeepFacts | undefined,
): number | undefined {
  switch (kind) {
    case 'mech':
      return facts?.omni ? 100 : 75;
    case 'fighter':
      if (facts?.conventionalFighter) return 50;
      return facts?.omni ? 125 : 65;
    case 'smallCraft':
      return facts?.omni ? 125 : 65;
    case 'infantry':
      return facts?.squads === undefined ? undefined : facts.squads * 10;
    case 'battleArmor':
      return facts?.suits === undefined ? undefined : facts.suits * 50;
    default:
      return WEEKLY[kind];
  }
}

/** Share of the unit's price a year, Unit.java:4125-4147. */
const YEARLY_SHARE: Readonly<Record<string, number>> = {
  mech: 0.02,
  vehicle: 0.015,
  vtol: 0.02,
  supportVehicle: 0.015,
  infantry: 0.005,
  battleArmor: 0.03,
  protoMech: 0,
  fighter: 0.04,
  smallCraft: 0.04,
  dropShip: 0.05,
  jumpShip: 0.06,
  spaceStation: 0.06,
  warShip: 0.07,
};

/** Unit.java:4137-4138. */
const CONVENTIONAL_FIGHTER_SHARE = 0.03;

/** MekHQ spares these the transit multiplier (Maintenance.java:427-430). */
const LARGE_CRAFT = new Set([
  'dropShip',
  'jumpShip',
  'spaceStation',
  'warShip',
]);

export interface IUnitQuietDay {
  /** C-bills, not rounded. */
  readonly cBills: number;
  readonly largeCraft: boolean;
}

/**
 * Whether the unit looks after itself, so it is neither checked nor charged:
 * conventional infantry, not battle armor, when the campaign says technicians
 * do not maintain it (Unit.java:8748 and 8951). A save without the option
 * maintains it.
 */
export function isSelfMaintained(campaign: ICampaign, unitId: string): boolean {
  return (
    campaign.options.techniciansMaintainInfantry === false &&
    campaign.unitMaxStates?.[unitId]?.newPrice?.priceGroup === 'infantry'
  );
}

/**
 * What a yearly share is taken of: the price of a new one, or what the unit
 * sells for at its quality and damage (Unit.java:4119-4124). Good reputation
 * quirks are not kept with a unit's limits, so a sale value here lacks them.
 */
function valuedAt(
  campaign: ICampaign,
  unitId: string,
  price: IUnitNewPrice,
): number {
  const { options } = campaign;
  if (!options.contractPayBySaleValue)
    return price.cBills * unitPriceMultiplier(options, price);
  const quirks = campaign.unitMaxStates?.[unitId]?.maintenanceQuirks;
  return unitSaleValue(campaign, unitId, { ...price, quirks }, price.cBills)
    .price;
}

/**
 * `flat` C-bills when the campaign charges every unit the same, which a save
 * without the option does, or when the unit's kind or price is not known.
 * Otherwise MekHQ's week divided by 28: a day without a combat contract moves
 * the weekly cycle a quarter of a day, so four weeks of them cost one week's
 * price, whatever the cycle length (Maintenance.java:474-478). The Rugged
 * quirk stretches the cycle and so lowers the day's share.
 */
export function unitQuietDay(
  campaign: ICampaign,
  unitId: string,
  flat: number,
): IUnitQuietDay {
  const { options } = campaign;
  const method = options.maintenanceCostMethod ?? 'flat';
  const limits = campaign.unitMaxStates?.[unitId];
  const price = limits?.newPrice;
  const group = price?.priceGroup?.split('/')[0];
  const same = { cBills: flat, largeCraft: false };
  if (isSelfMaintained(campaign, unitId))
    return { cBills: 0, largeCraft: false };
  if (method === 'flat' || !price || !group) return same;
  // Only a VTOL's limits have a rotor.
  const kind =
    (group === 'vehicle' || group === 'supportVehicle') &&
    'Rotor' in limits.maxStructurePerLocation
      ? 'vtol'
      : group;
  const share =
    kind === 'fighter' && price.upkeep?.conventionalFighter
      ? CONVENTIONAL_FIGHTER_SHARE
      : YEARLY_SHARE[kind];
  const weekly =
    method === 'byUnit'
      ? weeklyCost(kind, price.upkeep)
      : share === undefined
        ? undefined
        : (valuedAt(campaign, unitId, price) * share) / 52;
  if (weekly === undefined) return same;
  const rugged = getRuggedMaintenanceMultiplier(
    campaignUnitQuirks(options, limits.maintenanceQuirks),
  );
  return {
    cBills: weekly / 28 / rugged,
    largeCraft: LARGE_CRAFT.has(kind),
  };
}
