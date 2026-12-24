/**
 * What maintaining one owned unit costs on a quiet day, before the campaign's
 * multipliers. MekHQ e7adc2c6f unit/Unit.java:4108-4183 prices a week by kind
 * of unit, or a yearly share of the unit's price.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import {
  campaignUnitQuirks,
  maintenanceCycleMultiplier,
} from '@/utils/gameplay/quirkModifiers/campaignQuirks';

import { unitPriceMultiplier } from './equipmentPrice';

/**
 * C-bills a week by kind, Unit.java:4150-4180. ProtoMechs have no branch and
 * cost nothing. Infantry and battle armor are priced by squads, which the
 * campaign does not keep, so they have no entry. Nor does it tell OmniMechs,
 * conventional or fixed-wing support craft either: they pay by their group.
 */
const WEEKLY: Readonly<Record<string, number>> = {
  mech: 75,
  vehicle: 25,
  vtol: 65,
  supportVehicle: 25,
  protoMech: 0,
  fighter: 65,
  smallCraft: 65,
  dropShip: 500,
  jumpShip: 800,
  spaceStation: 800,
  warShip: 5000,
};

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
  if (method === 'flat' || !price || !group) return same;
  // Only a VTOL's limits have a rotor.
  const kind =
    (group === 'vehicle' || group === 'supportVehicle') &&
    'Rotor' in limits.maxStructurePerLocation
      ? 'vtol'
      : group;
  const share = YEARLY_SHARE[kind];
  // Unit.java:4119-4124 values a unit at its buy cost by default.
  const weekly =
    method === 'byUnit'
      ? WEEKLY[kind]
      : share === undefined
        ? undefined
        : (price.cBills * unitPriceMultiplier(options, price) * share) / 52;
  if (weekly === undefined) return same;
  const rugged = maintenanceCycleMultiplier(
    campaignUnitQuirks(options, limits.maintenanceQuirks),
  );
  return {
    cBills: weekly / 28 / rugged,
    largeCraft: LARGE_CRAFT.has(kind),
  };
}
