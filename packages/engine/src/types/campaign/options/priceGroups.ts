/**
 * The groups a campaign can price, and forbid, by themselves. MekHQ has none
 * of this: it knows only Inner Sphere, Clan and mixed or common technology.
 *
 * Groups form two trees. Their roots, All Units and All Equipment, are MekHQ's
 * own settings. A cell is one group in one technology; one that is not set
 * takes the value of the group around it. `priceSettings.ts` holds that rule.
 */

/** Mixed technology for a unit, technology both sides make for equipment. */
export type PriceTech = 'innerSphere' | 'clan' | 'shared';

export const PRICE_TECHS: readonly PriceTech[] = [
  'innerSphere',
  'clan',
  'shared',
];

export type PriceGroupTree = 'units' | 'equipment';

export interface IPriceGroup {
  readonly id: string;
  readonly tree: PriceGroupTree;
  readonly label: string;
  /** What the group holds, in plain words, where the name does not say it. */
  readonly description?: string;
  /** The wider group; undefined for a root. */
  readonly parent?: string;
}

/** What a player set for one cell; an absent field is not set. */
export interface IPriceCell {
  readonly multiplier?: number;
  readonly mayBuy?: boolean;
}

/** Whether a cell says anything of its own. */
export const isSetCell = ({ multiplier, mayBuy }: IPriceCell): boolean =>
  multiplier !== undefined || mayBuy !== undefined;

/** Keyed by `priceCellId`. */
export type PriceGroupSettings = Readonly<Record<string, IPriceCell>>;

export const priceCellId = (group: string, tech: PriceTech): string =>
  `${group}|${tech}`;

const group = (
  tree: PriceGroupTree,
  id: string,
  label: string,
  parent?: string,
  description?: string,
): IPriceGroup => ({ id, tree, label, parent, description });

/** EntityWeightClass.java:86, 105 and 107 at MegaMek 48fcb2f64: most tons. */
const MEK_SIZES = [
  ['ultralight', 'Ultralight', 15],
  ['light', 'Light', 35],
  ['medium', 'Medium', 55],
  ['heavy', 'Heavy', 75],
  ['assault', 'Assault', 100],
  ['superheavy', 'Superheavy', Number.POSITIVE_INFINITY],
] as const;
const DROPSHIP_SIZES = [
  ['small', 'Small', 2_499],
  ['medium', 'Medium', 9_999],
  ['large', 'Large', Number.POSITIVE_INFINITY],
] as const;
const JUMPSHIP_SIZES = [
  ['small', 'Small', 749_999],
  ['large', 'Large', Number.POSITIVE_INFINITY],
] as const;

type Sizes = readonly (readonly [id: string, label: string, most: number])[];

const sizeOf = (sizes: Sizes, tons: number): string =>
  sizes.find(([, , most]) => tons <= most)![0];

const tonsText = (tons: number): string => tons.toLocaleString('en-US');

/** One group a size, described by its tons. */
function sizeGroups(parent: string, noun: string, sizes: Sizes): IPriceGroup[] {
  return sizes.map(([id, label, most], index) => {
    const least = index === 0 ? 0 : sizes[index - 1]![2] + 1;
    const range = !Number.isFinite(most)
      ? `${tonsText(least)} tons and more`
      : least === 0
        ? `Up to ${tonsText(most)} tons`
        : `${tonsText(least)} to ${tonsText(most)} tons`;
    return group('units', `${parent}/${id}`, `${label} ${noun}`, parent, range);
  });
}

export const ALL_UNITS = 'units';
export const ALL_EQUIPMENT = 'equipment';

const UNIT_GROUPS: readonly IPriceGroup[] = [
  group('units', ALL_UNITS, 'All Units'),
  group('units', 'mech', "'Mechs", ALL_UNITS),
  ...sizeGroups('mech', "'Mechs", MEK_SIZES),
  group('units', 'vehicle', 'Combat Vehicles', ALL_UNITS),
  group('units', 'supportVehicle', 'Support Vehicles', ALL_UNITS),
  group('units', 'infantry', 'Infantry', ALL_UNITS),
  group('units', 'battleArmor', 'Battle Armor', ALL_UNITS),
  group('units', 'protoMech', 'ProtoMechs', ALL_UNITS),
  group(
    'units',
    'fighter',
    'Fighters',
    ALL_UNITS,
    'Aerospace and conventional fighters',
  ),
  group('units', 'smallCraft', 'Small Craft', ALL_UNITS),
  group('units', 'dropShip', 'DropShips', ALL_UNITS),
  group('units', 'dropShip/spheroid', 'Spheroid DropShips', 'dropShip'),
  ...sizeGroups('dropShip/spheroid', 'Spheroids', DROPSHIP_SIZES),
  group('units', 'dropShip/aerodyne', 'Aerodyne DropShips', 'dropShip'),
  ...sizeGroups('dropShip/aerodyne', 'Aerodynes', DROPSHIP_SIZES),
  group('units', 'jumpShip', 'JumpShips', ALL_UNITS),
  ...sizeGroups('jumpShip', 'JumpShips', JUMPSHIP_SIZES),
  group('units', 'warShip', 'WarShips', ALL_UNITS),
  ...sizeGroups('warShip', 'WarShips', JUMPSHIP_SIZES),
  group('units', 'spaceStation', 'Space Stations', ALL_UNITS),
  ...sizeGroups('spaceStation', 'Stations', JUMPSHIP_SIZES),
];

const EQUIPMENT_GROUPS: readonly IPriceGroup[] = [
  group('equipment', ALL_EQUIPMENT, 'All Equipment'),
  group('equipment', 'weapons', 'Weapons', ALL_EQUIPMENT),
  group('equipment', 'energy', 'Energy Weapons', 'weapons'),
  group('equipment', 'ballistic', 'Ballistic Weapons', 'weapons'),
  group('equipment', 'missile', 'Missile Weapons', 'weapons'),
  group('equipment', 'artillery', 'Artillery', 'weapons'),
  group('equipment', 'physical', 'Physical Weapons', 'weapons'),
  group('equipment', 'ammunition', 'Ammunition', ALL_EQUIPMENT),
  group('equipment', 'electronics', 'Electronics', ALL_EQUIPMENT),
  group('equipment', 'systems', 'Unit Systems', ALL_EQUIPMENT),
  group('equipment', 'armor', 'Armor', 'systems'),
  group('equipment', 'structure', 'Internal Structure', 'systems'),
  group('equipment', 'engine', 'Engines', 'systems'),
  group('equipment', 'gyro', 'Gyros', 'systems'),
  group('equipment', 'actuator', 'Actuators', 'systems'),
  group('equipment', 'cockpit', 'Cockpits', 'systems'),
  group('equipment', 'heatSink', 'Heat Sinks', 'systems'),
  group('equipment', 'jumpJet', 'Jump Jets', 'systems'),
  group('equipment', 'other', 'Other Equipment', ALL_EQUIPMENT),
];

export const PRICE_GROUPS: readonly IPriceGroup[] = [
  ...UNIT_GROUPS,
  ...EQUIPMENT_GROUPS,
];

const BY_ID = new Map(PRICE_GROUPS.map((one) => [one.id, one]));

export const priceGroup = (id: string): IPriceGroup | undefined =>
  BY_ID.get(id);

/** A group and every wider one, the narrowest first. */
export function priceGroupPath(id: string): readonly IPriceGroup[] {
  const path: IPriceGroup[] = [];
  for (let one = BY_ID.get(id); one; one = BY_ID.get(one.parent ?? ''))
    path.push(one);
  return path;
}

/** The fields of a unit file or saved design that say which group it is in. */
export interface IGroupedDesign {
  /** Already worked out, for a price kept without its design. */
  readonly priceGroup?: string;
  readonly unitType?: unknown;
  readonly type?: unknown;
  readonly tonnage?: unknown;
  readonly motionType?: unknown;
}

/** Unit type spellings of unit files and saved designs, letters only. */
const UNIT_KINDS: Readonly<Record<string, string>> = {
  battlemech: 'mech',
  omnimech: 'mech',
  industrialmech: 'mech',
  mech: 'mech',
  vehicle: 'vehicle',
  vtol: 'vehicle',
  supportvehicle: 'supportVehicle',
  infantry: 'infantry',
  battlearmor: 'battleArmor',
  protomech: 'protoMech',
  aerospace: 'fighter',
  aerospacefighter: 'fighter',
  conventionalfighter: 'fighter',
  smallcraft: 'smallCraft',
  dropship: 'dropShip',
  jumpship: 'jumpShip',
  warship: 'warShip',
  spacestation: 'spaceStation',
};

const SIZES: Readonly<Record<string, Sizes>> = {
  mech: MEK_SIZES,
  jumpShip: JUMPSHIP_SIZES,
  warShip: JUMPSHIP_SIZES,
  spaceStation: JUMPSHIP_SIZES,
};

/** The narrowest group of a unit; All Units when its type is not known. */
export function unitPriceGroup(design: IGroupedDesign): string {
  if (design.priceGroup) return design.priceGroup;
  const kind =
    'gyro' in design
      ? 'mech'
      : UNIT_KINDS[
          String(design.unitType ?? design.type ?? '')
            .toLowerCase()
            .replace(/[^a-z]/g, '')
        ];
  if (!kind) return ALL_UNITS;
  const tons = Number(design.tonnage);
  if (kind === 'dropShip') {
    const shape = /spheroid/i.test(String(design.motionType))
      ? 'dropShip/spheroid'
      : 'dropShip/aerodyne';
    return tons > 0 ? `${shape}/${sizeOf(DROPSHIP_SIZES, tons)}` : shape;
  }
  const sizes = SIZES[kind];
  return sizes && tons > 0 ? `${kind}/${sizeOf(sizes, tons)}` : kind;
}
