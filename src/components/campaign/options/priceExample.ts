/**
 * A real price for one row of the group price table, so that a multiplier can
 * be read as C-bills.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { partPriceTech } from '@/lib/finances/equipmentPrice';
import { partPriceGroup } from '@/lib/finances/partPriceGroup';
import { groupMultiplier } from '@/lib/finances/priceSettings';
import { catalogPrice } from '@/lib/unit-cost/catalogPrice';
import {
  priceGroup,
  priceGroupPath,
  type PriceTech,
} from '@/types/campaign/options/priceGroups';

export interface IUnitExample {
  readonly name: string;
  readonly group: string;
  readonly tech: PriceTech;
  /** Below `public/data/units`; a test reads it to check the other fields. */
  readonly file: string;
  /** MegaMek's price (48fcb2f64), which `calculateUnitCost` must also give. */
  readonly price: number;
}

const unit = (
  name: string,
  group: string,
  tech: PriceTech,
  file: string,
  price: number,
): IUnitExample => ({ name, group, tech, file, price });

const MEKS = 'battlemechs';

/** The first that fits a row is its example, so All Units shows the first. */
export const UNIT_EXAMPLES: readonly IUnitExample[] = [
  unit(
    'Locust LCT-1V',
    'mech/light',
    'innerSphere',
    `${MEKS}/1-age-of-war/standard/Locust LCT-1V.json`,
    1_512_400,
  ),
  unit(
    'Locust C',
    'mech/light',
    'shared',
    `${MEKS}/3-succession-wars/experimental/Locust C.json`,
    1_550_200,
  ),
  unit(
    'Flea FLE-14',
    'mech/ultralight',
    'innerSphere',
    `${MEKS}/1-age-of-war/standard/Flea FLE-14.json`,
    1_336_875,
  ),
  unit(
    'Hunchback HBK-4G',
    'mech/medium',
    'innerSphere',
    `${MEKS}/2-star-league/standard/Hunchback HBK-4G.json`,
    3_467_875,
  ),
  unit(
    'Warhammer WHM-6R',
    'mech/heavy',
    'innerSphere',
    `${MEKS}/1-age-of-war/standard/Warhammer WHM-6R.json`,
    6_070_983.34,
  ),
  unit(
    'Mad Cat Prime',
    'mech/heavy',
    'clan',
    `${MEKS}/3-succession-wars/advanced/Mad Cat Prime.json`,
    24_233_125,
  ),
  unit(
    'Atlas AS7-D',
    'mech/assault',
    'innerSphere',
    `${MEKS}/2-star-league/standard/Atlas AS7-D.json`,
    9_626_000,
  ),
  unit(
    'Omega SHP-4X',
    'mech/superheavy',
    'innerSphere',
    `${MEKS}/5-civil-war/standard/Omega SHP-4X.json`,
    60_022_500,
  ),
  unit(
    'Manticore Heavy Tank',
    'vehicle',
    'innerSphere',
    'vehicles/Manticore Heavy Tank.json',
    2_640_800,
  ),
  unit(
    'Scorpion Light Tank C',
    'vehicle',
    'clan',
    'vehicles/Scorpion Light Tank C.json',
    576_458.34,
  ),
  unit(
    'Prime Mover',
    'supportVehicle',
    'innerSphere',
    'vehicles/Prime Mover (Original).json',
    496_600,
  ),
  unit(
    'Foot Platoon (Rifle)',
    'infantry',
    'innerSphere',
    'infantry/foot-platoon-affs-rifle-3067+.json',
    671_689.27,
  ),
  unit(
    'Elemental Battle Armor (Flamer)',
    'battleArmor',
    'clan',
    'battlearmor/Elemental Battle Armor [Flamer](Sqd5).json',
    3_482_900,
  ),
  unit(
    'Gray Death Heavy Suit',
    'battleArmor',
    'innerSphere',
    'battlearmor/Gray Death Heavy Suit (Sqd4).json',
    2_198_320,
  ),
  unit(
    'Minotaur ProtoMech',
    'protoMech',
    'clan',
    'protomechs/Minotaur.json',
    946_556.01,
  ),
  unit(
    'Stingray F-90',
    'fighter',
    'innerSphere',
    'aerospace/Stingray F-90.json',
    2_979_080,
  ),
  unit(
    'Kirghiz Prime',
    'fighter',
    'clan',
    'aerospace/Kirghiz Prime.json',
    21_161_718.75,
  ),
  unit(
    'S-7A Bus',
    'smallCraft',
    'innerSphere',
    'aerospace/Bus S-7A.json',
    3_745_500,
  ),
  unit(
    'Union',
    'dropShip/spheroid/medium',
    'innerSphere',
    'capital/Union (2708).json',
    214_715_200,
  ),
  unit(
    'Union C',
    'dropShip/spheroid/medium',
    'clan',
    'capital/Union C (2829).json',
    286_160_000,
  ),
  unit(
    'Confederate',
    'dropShip/spheroid/small',
    'innerSphere',
    'capital/Confederate (2602).json',
    147_520_800,
  ),
  unit(
    'Mammoth',
    'dropShip/spheroid/large',
    'innerSphere',
    'capital/Mammoth (2658).json',
    465_253_600,
  ),
  unit(
    'Leopard',
    'dropShip/aerodyne/small',
    'innerSphere',
    'capital/Leopard (2537).json',
    168_084_000,
  ),
  unit(
    'Triumph',
    'dropShip/aerodyne/medium',
    'innerSphere',
    'capital/Triumph (2593).json',
    345_931_200,
  ),
  unit(
    'Vengeance',
    'dropShip/aerodyne/large',
    'innerSphere',
    'capital/Vengeance (2682).json',
    382_996_800,
  ),
  unit(
    'Invader',
    'jumpShip/small',
    'innerSphere',
    'capital/Invader JumpShip (2631).json',
    676_880_666.67,
  ),
  unit(
    'Essex I Destroyer',
    'warShip/small',
    'innerSphere',
    'capital/Essex I Destroyer (2351).json',
    5_974_708_000,
  ),
  unit(
    'McKenna Battleship',
    'warShip/large',
    'innerSphere',
    'capital/McKenna Battleship (2652).json',
    30_974_056_800,
  ),
  unit(
    'Alliance Space Station',
    'spaceStation/small',
    'innerSphere',
    'capital/Alliance Space Station (2713).json',
    5_291_635_000,
  ),
  unit(
    'Olympus Recharge Station',
    'spaceStation/large',
    'innerSphere',
    'capital/Olympus Recharge Station (2663).json',
    7_962_190_000,
  ),
];

/**
 * Catalog ids and the names shown; the price, group and technology of each are
 * read from the catalog. The first that fits a row is its example.
 */
const PARTS: readonly (readonly [id: string, name: string, bin?: 'bin'])[] = [
  ['medium-laser', 'Medium Laser'],
  ['clan-er-medium-laser', 'Clan ER Medium Laser'],
  ['ppc', 'PPC'],
  ['ac-10', 'Autocannon/10'],
  ['gauss-rifle', 'Gauss Rifle'],
  ['clan-gauss-rifle', 'Clan Gauss Rifle'],
  ['lrm-10', 'LRM 10'],
  ['streak-srm-4', 'Streak SRM 4'],
  ['clan-lrm-10', 'Clan LRM 10'],
  ['islongtom-registry', 'Long Tom'],
  ['mace', 'Mace'],
  ['wrecking-ball', 'Wrecking Ball'],
  ['ac-5-ammo', 'Autocannon/5 Ammunition (one ton)', 'bin'],
  ['guardian-ecm', 'Guardian ECM Suite'],
  ['clan-ecm', 'Clan ECM Suite'],
  ['modulararmor', 'Modular Armor'],
  ['tankcockpitcommandconsole', 'Cockpit Command Console'],
  ['single-heat-sink', 'Heat Sink'],
  ['double-heat-sink', 'Double Heat Sink'],
  ['clan-double-heat-sink', 'Clan Double Heat Sink'],
  ['jump-booster-ba', 'Battle Armor Jump Booster'],
  ['case', 'CASE'],
  ['searchlight', 'Searchlight'],
];

export interface IPriceExample {
  readonly name: string;
  readonly group: string;
  readonly tech: PriceTech;
  readonly price: number;
}

let parts: readonly IPriceExample[] | undefined;

/** The example parts the catalog prices; built on first use. */
export function partExamples(): readonly IPriceExample[] {
  parts ??= PARTS.flatMap(([id, name, bin]) => {
    const price = catalogPrice(id, bin ? 'ammunition' : 'equipment');
    return price
      ? [{ name, price, group: partPriceGroup(id), tech: partPriceTech(id) }]
      : [];
  });
  return parts;
}

const TECH_NAMES: Readonly<Record<PriceTech, readonly [string, string]>> = {
  innerSphere: ['Inner Sphere', 'Inner Sphere'],
  clan: ['Clan', 'Clan'],
  shared: ['Mixed', 'Common'],
};

const cBills = (amount: number): string =>
  `${Math.round(amount).toLocaleString('en-US')} C-bills`;

/**
 * "Medium Laser: 40,000 C-bills becomes 60,000 C-bills" for one row. Takes an
 * example of the asked technology when the row has one, and one whose own
 * group has the row's multiplier when there is such; an example of another
 * technology says which it is. Undefined for a row with no priced example.
 */
export function priceExample(
  options: ICampaignOptions,
  groupId: string,
  tech?: PriceTech,
): string | undefined {
  const tree = priceGroup(groupId)?.tree;
  if (!tree) return undefined;
  const inRow = (tree === 'units' ? UNIT_EXAMPLES : partExamples()).filter(
    (one) => priceGroupPath(one.group).some(({ id }) => id === groupId),
  );
  const ofTech = inRow.filter((one) => !tech || one.tech === tech);
  const candidates = ofTech.length ? ofTech : inRow;
  const times = (one: IPriceExample): number =>
    groupMultiplier(options, one.group, one.tech).value;
  const example =
    candidates.find(
      (one) => times(one) === groupMultiplier(options, groupId, one.tech).value,
    ) ?? candidates[0];
  if (!example) return undefined;
  const name =
    tech && example.tech !== tech
      ? `${example.name} (${TECH_NAMES[example.tech][tree === 'units' ? 0 : 1]})`
      : example.name;
  const factor = times(example);
  return factor === 1
    ? `${name}: ${cBills(example.price)}, unchanged`
    : `${name}: ${cBills(example.price)} becomes ${cBills(example.price * factor)}`;
}
