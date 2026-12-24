/**
 * What a unit is worth to contract pay under MekHQ e7adc2c's set values by
 * unit type (finances/AlternatePaymentModelValues.java:66-95 and 267-390),
 * times the percent of its group. A unit saved without a price has no known
 * type and is worth nothing.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IUnitUpkeepFacts } from '@/types/campaign/UnitCombatState';

import { trooperIndexOf } from '@/utils/gameplay/infantry/smallUnitLocations';
import { itemAt } from '@/utils/indexed';

const MECHS: Readonly<Record<string, number>> = {
  ultralight: 3_000_000,
  light: 3_000_000,
  medium: 6_000_000,
  heavy: 9_000_000,
  assault: 12_000_000,
  superheavy: 50_000_000,
};
const LAM = 12_000_000;
/** [most tons, value]; MegaMek EntityWeightClass.java:86-126 at 48fcb2f64. */
type Bands = readonly (readonly [most: number, value: number])[];
const VEHICLES: Bands = [
  [39, 500_000],
  [59, 1_000_000],
  [79, 1_500_000],
  [100, 2_000_000],
  [Infinity, 50_000_000],
];
const FIGHTERS: Bands = [
  [45, 3_000_000],
  [70, 6_000_000],
  [Infinity, 9_000_000],
];
const SUPPORT_VEHICLES: Bands = [
  // Under 5 tons; tons come in halves.
  [4.5, 250_000],
  [100, 750_000],
  [1_000, 2_250_000],
  [Infinity, 20_000_000],
];
/**
 * MekHQ's listed value. Its own code never reaches it, as MegaMek does not
 * call a conventional fighter an aerospace one (ConvFighter.java:69).
 */
const CONVENTIONAL_FIGHTER = 1_000_000;
const SUIT = 750_000;
const PLATOONS: Readonly<Record<string, number>> = {
  FOOT: 1_200_000,
  UMU: 1_200_000,
  MOTORIZED: 2_000_000,
  JUMP: 2_800_000,
  MECHANIZED: 2_800_000,
  TRACKED: 2_800_000,
  WHEELED: 2_800_000,
  HOVER: 2_800_000,
};
const LARGE_CRAFT = 50_000_000;
const SMALL_CRAFT = 12_000_000;
const PROTOMECH = 1_000_000;

const inBand = (bands: Bands, tons: number): number =>
  bands.find(([most]) => tons <= most)![1];

/** The troopers of a squad still standing. */
function standingSuits(
  { unitCombatStates }: ICampaign,
  unitId: string,
  suits: number,
): number {
  const structure = unitCombatStates?.[unitId]?.currentStructurePerLocation;
  const lost = Object.entries(structure ?? {}).filter(
    ([place, left]) => trooperIndexOf(place) !== undefined && left <= 0,
  ).length;
  return suits - lost;
}

/** The value of a unit of this kind before the percent. */
function typeValueOf(
  campaign: ICampaign,
  unitId: string,
  group: string,
  upkeep: IUnitUpkeepFacts | undefined,
): number {
  const [kind = '', size = ''] = group.split('/');
  if (kind === 'mech') {
    // An IndustrialMech is no BattleMech, and no other value fits it.
    if (upkeep?.industrial) return 0;
    return upkeep?.lam ? LAM : (MECHS[size] ?? 0);
  }
  if (kind === 'smallCraft') return SMALL_CRAFT;
  if (kind === 'protoMech') return PROTOMECH;
  if (['dropShip', 'jumpShip', 'warShip', 'spaceStation'].includes(kind))
    return LARGE_CRAFT;
  if (!upkeep) return 0;
  if (kind === 'vehicle') return inBand(VEHICLES, upkeep.tons);
  if (kind === 'supportVehicle') return inBand(SUPPORT_VEHICLES, upkeep.tons);
  if (kind === 'fighter')
    return upkeep.conventionalFighter
      ? CONVENTIONAL_FIGHTER
      : inBand(FIGHTERS, upkeep.tons);
  if (kind === 'battleArmor')
    return SUIT * standingSuits(campaign, unitId, upkeep.suits ?? 0);
  if (kind === 'infantry') return PLATOONS[upkeep.infantryMotion ?? ''] ?? 0;
  return 0;
}

/**
 * The percent of the value that counts (Accountant.java:1043-1046). Unlike pay
 * by price, a small craft is its own kind and a space station is counted with
 * the WarShips (SpaceStation.java:183).
 */
function percentOf({ options }: ICampaign, kind: string): number {
  if (kind === 'infantry' || kind === 'battleArmor')
    if (options.contractPayWithoutInfantry) return 0;
  if (kind === 'dropShip') return options.contractDropShipPercent ?? 1;
  if (kind === 'jumpShip') return options.contractJumpShipPercent ?? 0;
  if (kind === 'warShip' || kind === 'spaceStation')
    return options.contractWarShipPercent ?? 0;
  return options.contractEquipmentPercent ?? 5;
}

/** What this unit adds to a month's base under pay by unit type. */
export function unitTypeContractValue(
  campaign: ICampaign,
  unitId: string,
): number {
  const price = campaign.unitMaxStates?.[unitId]?.newPrice;
  const group = price?.priceGroup;
  if (!group) return 0;
  const percent = percentOf(campaign, itemAt(group.split('/'), 0));
  return (typeValueOf(campaign, unitId, group, price.upkeep) * percent) / 100;
}
