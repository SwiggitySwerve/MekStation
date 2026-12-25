/**
 * Self-contained, independent synthetic designs and controlled mutations for
 * behavioral construction-validator probes (`skip`, `showUnderweightEntity`,
 * `showCorrectArmor`, `showCorrectCritical`, and `showFailedEquip`).
 *
 * No committed unit catalogs or test fixtures are imported here: every design is
 * authored explicitly to sit inside all unrelated legal bounds so each mutation
 * isolates a single construction property.
 */
import type { IRawSerializedUnit } from '../../packages/engine/src/services/units/unitLoaderService';

export type ProbeVariant =
  | 'baseline'
  | 'invalid'
  | 'underweight'
  | 'overweight';

export interface IMechDesignSpec {
  readonly kind: 'mech';
  readonly subtype: 'BattleMech';
  readonly expectedHandler: 'UnitValidationOrchestrator';
  readonly owner: string;
  readonly invalidMutation: string;
  readonly designTons: number;
  readonly underweightDeltaTons: number;
  readonly overweightDeltaTons: number;
  readonly baseline: IRawSerializedUnit;
  readonly invalid: IRawSerializedUnit;
  readonly underweight: IRawSerializedUnit;
  readonly overweight: IRawSerializedUnit;
}

export interface IBlkDesignSpec {
  readonly kind: 'blk';
  readonly subtype: string;
  readonly expectedHandler: string;
  readonly owner: string;
  readonly invalidMutation: string;
  readonly designTons: number;
  readonly underweightDeltaTons: number;
  readonly overweightDeltaTons: number;
  readonly baseline: string;
  readonly invalid: string;
  readonly underweight: string;
  readonly overweight: string;
}

export type SubtypeDesignSpec = IMechDesignSpec | IBlkDesignSpec;

function blk(
  tags: ReadonlyArray<readonly [string, string | readonly string[]]>,
): string {
  return (
    tags
      .map(([tag, value]) => {
        const body = Array.isArray(value) ? value.join('\n') : value;
        return `<${tag}>\n${body}\n</${tag}>`;
      })
      .join('\n\n') + '\n'
  );
}

// ---------------------------------------------------------------------------
// 1. BattleMech (battlemechs/TestMek)
// 50 t IS Standard: 250 Fusion (12.5) + Standard Structure (5.0) + Cockpit (3.0)
// + Gyro (3.0) + 10 integral SHS (0.0) + 160 pts Standard Armor (10.0) = 33.5 t.
// Baseline mounts 16.5 t weapons (3x Large Laser 15.0 + Medium Laser 1.0 +
// Small Laser 0.5) => exact 50.0 t.
// ---------------------------------------------------------------------------

function makeBattleMech(
  equipment: NonNullable<IRawSerializedUnit['equipment']>,
  overrides: Partial<IRawSerializedUnit> = {},
): IRawSerializedUnit {
  return {
    id: 'behavior-probe-mech',
    chassis: 'BehaviorProbe',
    model: 'BP-1',
    unitType: 'BattleMech',
    configuration: 'Biped',
    techBase: 'Inner Sphere',
    rulesLevel: 'Standard',
    era: 'Clan Invasion',
    year: 3050,
    tonnage: 50,
    engine: { type: 'Standard', rating: 250 },
    gyro: { type: 'Standard' },
    cockpit: 'Standard',
    structure: { type: 'Standard' },
    armor: {
      type: 'Standard',
      allocation: {
        HD: 9,
        CT: { front: 24, rear: 8 },
        LT: { front: 18, rear: 6 },
        RT: { front: 18, rear: 6 },
        LA: 15,
        RA: 15,
        LL: 20,
        RL: 21,
      },
    },
    heatSinks: { type: 'Single', count: 10 },
    movement: { walk: 5, jump: 0 },
    equipment,
    ...overrides,
  };
}

const MECH_BASELINE_EQUIPMENT: NonNullable<IRawSerializedUnit['equipment']> = [
  { id: 'large-laser', location: 'LT', slots: [0, 1] },
  { id: 'large-laser', location: 'RT', slots: [0, 1] },
  { id: 'large-laser', location: 'RA', slots: [4, 5] },
  { id: 'medium-laser', location: 'LA', slots: [4] },
  { id: 'small-laser', location: 'LA', slots: [5] },
];

const MECH_DESIGN: IMechDesignSpec = {
  kind: 'mech',
  subtype: 'BattleMech',
  expectedHandler: 'UnitValidationOrchestrator',
  owner:
    'packages/engine/src/services/validation/UnitValidationOrchestrator.ts validateUnit via packages/engine/src/utils/validation/mechValidationProjection.ts (VAL-UNIV-014)',
  invalidMutation: 'remove gyro on standard-cockpit BattleMech (VAL-BM-009)',
  designTons: 50,
  underweightDeltaTons: 5,
  overweightDeltaTons: 5,
  baseline: makeBattleMech(MECH_BASELINE_EQUIPMENT),
  invalid: makeBattleMech(MECH_BASELINE_EQUIPMENT, {
    gyro: { type: 'None' },
  }),
  underweight: makeBattleMech(MECH_BASELINE_EQUIPMENT.slice(1)),
  overweight: makeBattleMech([
    ...MECH_BASELINE_EQUIPMENT,
    { id: 'large-laser', location: 'LT', slots: [2, 3] },
  ]),
};

// ---------------------------------------------------------------------------
// 2. ProtoMek (protomeks/TestProtoMek)
// 5 t Clan Biped, cruiseMP 4, Standard armor 15 pts [3, 6, 2, 2, 2].
// Baseline: Torso CLERSmallLaser + LA/RA CLMicroPulseLaser => exact 5.00 t.
// Underweight: drop Torso CLERSmallLaser (-1.00 t).
// Overweight: add second Torso CLERSmallLaser (+1.00 t).
// ---------------------------------------------------------------------------

function makeProtoBlk(opts: {
  armor: readonly number[];
  torsoEquip?: readonly string[];
  leftArmEquip?: readonly string[];
  rightArmEquip?: readonly string[];
  cruiseMP?: number;
}): string {
  const tags: Array<readonly [string, string | readonly string[]]> = [
    ['BlockVersion', '1'],
    ['Version', 'MAM0'],
    ['UnitType', 'ProtoMek'],
    ['Name', 'BehaviorProto'],
    ['Model', 'BP-1'],
    ['year', '3065'],
    ['type', 'Clan Level 2'],
    ['Tonnage', '5'],
    ['motion_type', 'Biped'],
    ['cruiseMP', String(opts.cruiseMP ?? 4)],
    ['armor_type', '0'],
    ['armor', opts.armor.map(String)],
  ];
  if (opts.torsoEquip?.length) tags.push(['Torso Equipment', opts.torsoEquip]);
  if (opts.leftArmEquip?.length)
    tags.push(['Left Arm Equipment', opts.leftArmEquip]);
  if (opts.rightArmEquip?.length)
    tags.push(['Right Arm Equipment', opts.rightArmEquip]);
  return blk(tags);
}

const PROTO_DESIGN: IBlkDesignSpec = {
  kind: 'blk',
  subtype: 'ProtoMek',
  expectedHandler: 'ProtoMechUnitHandler',
  owner:
    'packages/engine/src/services/units/handlers/ProtoMechUnitHandler.ts validate -> packages/engine/src/utils/construction/protomech/validation.ts getProtoSourceConstructionErrors',
  invalidMutation: 'head armor 10 exceeds 5 t Biped ProtoMek cap (4)',
  designTons: 5,
  underweightDeltaTons: 1,
  overweightDeltaTons: 1,
  baseline: makeProtoBlk({
    armor: [3, 6, 2, 2, 2],
    torsoEquip: ['CLERSmallLaser'],
    leftArmEquip: ['CLMicroPulseLaser'],
    rightArmEquip: ['CLMicroPulseLaser'],
  }),
  invalid: makeProtoBlk({
    armor: [10, 6, 2, 2, 2],
    leftArmEquip: ['CLMicroPulseLaser'],
    rightArmEquip: ['CLMicroPulseLaser'],
  }),
  underweight: makeProtoBlk({
    armor: [3, 6, 2, 2, 2],
    leftArmEquip: ['CLMicroPulseLaser'],
    rightArmEquip: ['CLMicroPulseLaser'],
  }),
  overweight: makeProtoBlk({
    armor: [3, 6, 2, 2, 2],
    torsoEquip: ['CLERSmallLaser', 'CLERSmallLaser'],
    leftArmEquip: ['CLMicroPulseLaser'],
    rightArmEquip: ['CLMicroPulseLaser'],
  }),
};

// ---------------------------------------------------------------------------
// 3. Tank & VTOL (vehicles/TestTank)
// Tank: 50 t Tracked, cruiseMP 4, Standard Fusion (200 -> 1.5x 8.5 = 13.0 t),
// structure 5.0 t, controls 2.5 t, armor 160 pts [40,40,40,40] (10.0 t) = 30.5 t.
// Baseline weapons: ISAC10 (12.0) + ISAC2 (6.0) + ISMediumLaser (1.0) +
// ISSmallLaser (0.5) = 19.5 t => exact 50.0 t.
// ---------------------------------------------------------------------------

function makeTankBlk(opts: {
  armor: readonly number[];
  frontEquip: readonly string[];
}): string {
  return blk([
    ['BlockVersion', '1'],
    ['Version', 'MAM0'],
    ['UnitType', 'Tank'],
    ['Name', 'BehaviorTank'],
    ['Model', 'BT-1'],
    ['year', '3050'],
    ['type', 'IS Level 2'],
    ['Tonnage', '50'],
    ['motion_type', 'Tracked'],
    ['cruiseMP', '4'],
    ['engine_type', '0'],
    ['armor_type', '0'],
    ['internal_type', '0'],
    ['armor', opts.armor.map(String)],
    ['Front Equipment', opts.frontEquip],
  ]);
}

const TANK_DESIGN: IBlkDesignSpec = {
  kind: 'blk',
  subtype: 'Tank',
  expectedHandler: 'VehicleUnitHandler',
  owner:
    'packages/engine/src/services/units/handlers/VehicleUnitHandler.ts validate -> AbstractUnitTypeHandler.ts unitOverweightErrors',
  invalidMutation: 'total armor 220 exceeds 50 t Tank maximum (215)',
  designTons: 50,
  underweightDeltaTons: 6,
  overweightDeltaTons: 6,
  baseline: makeTankBlk({
    armor: [40, 40, 40, 40],
    frontEquip: ['ISAC10', 'ISAC2', 'ISMediumLaser', 'ISSmallLaser'],
  }),
  invalid: makeTankBlk({
    armor: [60, 55, 55, 50],
    frontEquip: ['ISAC2'],
  }),
  underweight: makeTankBlk({
    armor: [40, 40, 40, 40],
    frontEquip: ['ISAC10', 'ISMediumLaser', 'ISSmallLaser'],
  }),
  overweight: makeTankBlk({
    armor: [40, 40, 40, 40],
    frontEquip: ['ISAC10', 'ISAC2', 'ISAC2', 'ISMediumLaser', 'ISSmallLaser'],
  }),
};

// VTOL: 30 t VTOL, cruiseMP 5, Standard Fusion, 96 pts armor [30, 24, 24, 16, 2].
// Baseline mounts ISAC10 + 3x ISMediumLaser + ISSmallLaser => exact 30.0 t.
// Underweight swaps ISAC10 -> ISAC2 (-6.0 t); overweight adds ISAC2 (+6.0 t).
function makeVtolBlk(opts: {
  armor: readonly number[];
  frontEquip: readonly string[];
}): string {
  return blk([
    ['BlockVersion', '1'],
    ['Version', 'MAM0'],
    ['UnitType', 'VTOL'],
    ['Name', 'BehaviorVTOL'],
    ['Model', 'BV-1'],
    ['year', '3050'],
    ['type', 'IS Level 2'],
    ['Tonnage', '30'],
    ['motion_type', 'VTOL'],
    ['cruiseMP', '5'],
    ['engine_type', '0'],
    ['armor_type', '0'],
    ['internal_type', '0'],
    ['armor', opts.armor.map(String)],
    ['Front Equipment', opts.frontEquip],
  ]);
}

const VTOL_DESIGN: IBlkDesignSpec = {
  kind: 'blk',
  subtype: 'VTOL',
  expectedHandler: 'VTOLUnitHandler',
  owner:
    'packages/engine/src/services/units/handlers/VTOLUnitHandler.ts validate -> AbstractUnitTypeHandler.ts unitOverweightErrors',
  invalidMutation: 'total armor 150 exceeds 30 t VTOL maximum (145)',
  designTons: 30,
  underweightDeltaTons: 6,
  overweightDeltaTons: 6,
  baseline: makeVtolBlk({
    armor: [30, 24, 24, 16, 2],
    frontEquip: [
      'ISAC10',
      'ISMediumLaser',
      'ISMediumLaser',
      'ISMediumLaser',
      'ISSmallLaser',
    ],
  }),
  invalid: makeVtolBlk({
    armor: [40, 38, 38, 32, 2],
    frontEquip: ['ISMediumLaser'],
  }),
  underweight: makeVtolBlk({
    armor: [30, 24, 24, 16, 2],
    frontEquip: [
      'ISAC2',
      'ISMediumLaser',
      'ISMediumLaser',
      'ISMediumLaser',
      'ISSmallLaser',
    ],
  }),
  overweight: makeVtolBlk({
    armor: [30, 24, 24, 16, 2],
    frontEquip: [
      'ISAC10',
      'ISAC2',
      'ISMediumLaser',
      'ISMediumLaser',
      'ISMediumLaser',
      'ISSmallLaser',
    ],
  }),
};

// ---------------------------------------------------------------------------
// 4. SupportTank (vehicles/TestSupportVehicle)
// 50 t Wheeled SupportTank, cruiseMP 4, Fusion (engine_type 0), BAR 5 (armor_type 46),
// structural/armor/engine tech rating D (3), armor [16, 16, 16, 16] = 64 pts.
// Cargo bay adjusted to exact 50.0 t baseline, -5 t underweight, +5 t overweight.
// ---------------------------------------------------------------------------

function makeSupportTankBlk(opts: {
  cargoTons: number;
  barRating?: number;
}): string {
  return blk([
    ['BlockVersion', '1'],
    ['Version', 'MAM0'],
    ['UnitType', 'SupportTank'],
    ['Name', 'BehaviorSupportTank'],
    ['Model', 'BST-1'],
    ['year', '3050'],
    ['type', 'IS Level 2'],
    ['Tonnage', '50'],
    ['motion_type', 'Wheeled'],
    ['cruiseMP', '4'],
    ['engine_type', '0'],
    ['armor_type', '46'],
    ['barrating', String(opts.barRating ?? 5)],
    ['structural_tech_rating', '3'],
    ['armor_tech_rating', '3'],
    ['engine_tech_rating', '3'],
    ['armor', ['16', '16', '16', '16']],
    ['transporters', [`cargobay:${opts.cargoTons.toFixed(1)}:1:1::-1:0`]],
  ]);
}

// Cargo 32.5 t gives exact 50.0 t baseline (-5 t underweight, +5 t overweight).
const SUPPORT_TANK_DESIGN: IBlkDesignSpec = {
  kind: 'blk',
  subtype: 'SupportTank',
  expectedHandler: 'SupportVehicleUnitHandler',
  owner:
    'packages/engine/src/services/units/handlers/SupportVehicleUnitHandler.ts validate -> AbstractUnitTypeHandler.ts unitOverweightErrors',
  invalidMutation: 'BAR rating 12 outside legal 1..10 range',
  designTons: 50,
  underweightDeltaTons: 5,
  overweightDeltaTons: 5,
  baseline: makeSupportTankBlk({ cargoTons: 32.5 }),
  invalid: makeSupportTankBlk({ cargoTons: 32.5, barRating: 12 }),
  underweight: makeSupportTankBlk({ cargoTons: 27.5 }),
  overweight: makeSupportTankBlk({ cargoTons: 37.5 }),
};

// ---------------------------------------------------------------------------
// 5. AeroSpaceFighter & ConvFighter (aerospace/TestAero)
// ASF: 50 t Aerodyne, SafeThrust 5, rating 150 Standard Fusion (5.5 t),
// cockpit 3.0 t, fuel 400 (5.0 t), 10 SHS (0 t), armor 160 pts (10.0 t) = 23.5 t.
// Baseline payload: 2x ISAC10 (24.0) + 2x ISMediumLaser (2.0) + 1x ISSmallLaser (0.5) = 26.5 t
// => exact 50.0 t.
// ---------------------------------------------------------------------------

function makeAsfBlk(opts: {
  noseEquip: readonly string[];
  heatsinks?: number;
}): string {
  return blk([
    ['BlockVersion', '1'],
    ['Version', 'MAM0'],
    ['UnitType', 'AeroSpaceFighter'],
    ['Name', 'BehaviorASF'],
    ['Model', 'BASF-1'],
    ['year', '3050'],
    ['type', 'IS Level 2'],
    ['Tonnage', '50'],
    ['motion_type', 'Aerodyne'],
    ['SafeThrust', '5'],
    ['cockpit_type', '0'],
    ['heatsinks', String(opts.heatsinks ?? 10)],
    ['sink_type', '0'],
    ['fuel', '400'],
    ['engine_type', '0'],
    ['armor_type', '0'],
    ['armor', ['40', '40', '40', '40']],
    ['Nose Equipment', opts.noseEquip],
  ]);
}

const ASF_DESIGN: IBlkDesignSpec = {
  kind: 'blk',
  subtype: 'AeroSpaceFighter',
  expectedHandler: 'AerospaceUnitHandler',
  owner:
    'packages/engine/src/services/units/handlers/AerospaceUnitHandler.ts validate -> packages/engine/src/utils/construction/aerospace/sourceValidation.ts validateAerospaceSource',
  invalidMutation: 'heatsinks 5 below Aerospace Fighter minimum (10)',
  designTons: 50,
  underweightDeltaTons: 12,
  overweightDeltaTons: 12,
  baseline: makeAsfBlk({
    noseEquip: [
      'ISAC10',
      'ISAC10',
      'ISMediumLaser',
      'ISMediumLaser',
      'ISSmallLaser',
    ],
  }),
  invalid: makeAsfBlk({
    noseEquip: [
      'ISAC10',
      'ISAC10',
      'ISMediumLaser',
      'ISMediumLaser',
      'ISSmallLaser',
    ],
    heatsinks: 5,
  }),
  underweight: makeAsfBlk({
    noseEquip: ['ISAC10', 'ISMediumLaser', 'ISMediumLaser', 'ISSmallLaser'],
  }),
  overweight: makeAsfBlk({
    noseEquip: [
      'ISAC10',
      'ISAC10',
      'ISAC10',
      'ISMediumLaser',
      'ISMediumLaser',
      'ISSmallLaser',
    ],
  }),
};

// ConvFighter: 30 t Aerodyne ICE fighter, 28 pts armor [8, 7, 7, 6], 1x ISMediumLaser.
// Baseline fuel 2000 => exact 30.0 t; underweight fuel 400 (-10 t); overweight fuel 3600 (+10 t).
function makeConvFighterBlk(opts: {
  year?: number;
  fuel?: number;
  noseEquip: readonly string[];
}): string {
  return blk([
    ['BlockVersion', '1'],
    ['Version', 'MAM0'],
    ['UnitType', 'ConvFighter'],
    ['Name', 'BehaviorConvFighter'],
    ['Model', 'BCF-1'],
    ['year', String(opts.year ?? 3050)],
    ['type', 'IS Level 2'],
    ['Tonnage', '30'],
    ['motion_type', 'Aerodyne'],
    ['SafeThrust', '4'],
    ['cockpit_type', '0'],
    ['heatsinks', '0'],
    ['sink_type', '0'],
    ['fuel', String(opts.fuel ?? 400)],
    ['engine_type', '1'],
    ['armor_type', '0'],
    ['armor', ['8', '7', '7', '6']],
    ['Nose Equipment', opts.noseEquip],
  ]);
}

const CONV_FIGHTER_DESIGN: IBlkDesignSpec = {
  kind: 'blk',
  subtype: 'ConvFighter',
  expectedHandler: 'ConventionalFighterUnitHandler',
  owner:
    'packages/engine/src/services/units/handlers/ConventionalFighterUnitHandler.ts validate -> packages/engine/src/utils/construction/aerospace/sourceValidation.ts validateAerospaceSource',
  invalidMutation:
    'year 3050 with Large Re-engineered Laser (intro 3115 > 3050 + 5)',
  designTons: 30,
  underweightDeltaTons: 10,
  overweightDeltaTons: 10,
  baseline: makeConvFighterBlk({ fuel: 2000, noseEquip: ['ISMediumLaser'] }),
  invalid: makeConvFighterBlk({
    year: 3050,
    fuel: 2000,
    noseEquip: ['Large Re-engineered Laser'],
  }),
  underweight: makeConvFighterBlk({ fuel: 400, noseEquip: ['ISMediumLaser'] }),
  overweight: makeConvFighterBlk({
    fuel: 3600,
    noseEquip: ['ISMediumLaser'],
  }),
};

// ---------------------------------------------------------------------------
// 6. FixedWingSupport (aerospace/TestSupportVehicle)
// 50 t Aerodyne ICE FWS with 1x ISMediumLaser and cargo bay tuned for exact
// 50.0 t baseline (16.0 t), -10 t underweight (6.0 t), +10 t overweight (26.0 t).
// ---------------------------------------------------------------------------

function makeFwsBlk(opts: {
  tonnage?: number;
  cargoTons?: number;
  noseEquip: readonly string[];
}): string {
  const tags: Array<readonly [string, string | readonly string[]]> = [
    ['BlockVersion', '1'],
    ['Version', 'MAM0'],
    ['UnitType', 'FixedWingSupport'],
    ['Name', 'BehaviorFWS'],
    ['Model', 'BFWS-1'],
    ['year', '3050'],
    ['type', 'IS Level 2'],
    ['Tonnage', String(opts.tonnage ?? 50)],
    ['motion_type', 'Aerodyne'],
    ['SafeThrust', '4'],
    ['cockpit_type', '0'],
    ['heatsinks', '0'],
    ['sink_type', '0'],
    ['fuel', '400'],
    ['engine_type', '1'],
    ['armor_type', '46'],
    ['barrating', '5'],
    ['structural_tech_rating', '3'],
    ['armor_tech_rating', '3'],
    ['engine_tech_rating', '3'],
    ['armor', ['10', '10', '10', '10']],
    ['Nose Equipment', opts.noseEquip],
  ];
  if (opts.cargoTons !== undefined) {
    tags.push([
      'transporters',
      [`cargobay:${opts.cargoTons.toFixed(1)}:1:1::-1:0`],
    ]);
  }
  return blk(tags);
}

const FWS_DESIGN: IBlkDesignSpec = {
  kind: 'blk',
  subtype: 'FixedWingSupport',
  expectedHandler: 'FixedWingSupportUnitHandler',
  owner:
    'packages/engine/src/services/units/handlers/FixedWingSupportUnitHandler.ts validate -> packages/engine/src/utils/construction/aerospace/sourceValidation.ts validateAerospaceSource',
  invalidMutation: 'tonnage 205 exceeds Fixed-Wing Support maximum (200 t)',
  designTons: 50,
  underweightDeltaTons: 10,
  overweightDeltaTons: 10,
  baseline: makeFwsBlk({ cargoTons: 16, noseEquip: ['ISMediumLaser'] }),
  invalid: makeFwsBlk({
    tonnage: 205,
    cargoTons: 16,
    noseEquip: ['ISMediumLaser'],
  }),
  underweight: makeFwsBlk({ cargoTons: 6, noseEquip: ['ISMediumLaser'] }),
  overweight: makeFwsBlk({ cargoTons: 26, noseEquip: ['ISMediumLaser'] }),
};

// ---------------------------------------------------------------------------
// 7. SmallCraft (aerospace/TestSmallCraft)
// 150 t Aerodyne, SafeThrust 4, SI 6, year 3050, IS Level 2, 10 SHS, fuel 800,
// armor 160 pts [40,40,40,40], crew 4, officers 1, crewquarters 28.0 t (4 berths).
// Cargo bay tuned for exact 150.0 t baseline, -10 t underweight, +10 t overweight.
// ---------------------------------------------------------------------------

function makeSmallCraftBlk(opts: {
  cargoTons: number;
  crewQuartersTons?: number;
}): string {
  return blk([
    ['BlockVersion', '1'],
    ['Version', 'MAM0'],
    ['UnitType', 'SmallCraft'],
    ['Name', 'BehaviorSmallCraft'],
    ['Model', 'BSC-1'],
    ['year', '3050'],
    ['type', 'IS Level 2'],
    ['Tonnage', '150'],
    ['motion_type', 'Aerodyne'],
    ['SafeThrust', '4'],
    ['structural_integrity', '6'],
    ['heatsinks', '10'],
    ['sink_type', '0'],
    ['fuel', '800'],
    ['armor_type', '0'],
    ['armor', ['40', '40', '40', '40']],
    ['crew', '4'],
    ['officers', '1'],
    ['passengers', '0'],
    ['life_boat', '0'],
    ['escape_pod', '0'],
    [
      'transporters',
      [
        `crewquarters:${(opts.crewQuartersTons ?? 28).toFixed(1)}:0:-1::-1:0`,
        `cargobay:${opts.cargoTons.toFixed(1)}:1:1::-1:0`,
      ],
    ],
  ]);
}

// Cargo 48.0 t gives exact 150.0 t baseline (-10 t underweight, +10 t overweight).
const SMALL_CRAFT_DESIGN: IBlkDesignSpec = {
  kind: 'blk',
  subtype: 'SmallCraft',
  expectedHandler: 'SmallCraftUnitHandler',
  owner:
    'packages/engine/src/services/units/handlers/SmallCraftUnitHandler.ts validate -> packages/engine/src/utils/construction/aerospace/sourceValidation.ts validateAerospaceSource',
  invalidMutation: 'zero crew quarters for 4 required crew',
  designTons: 150,
  underweightDeltaTons: 10,
  overweightDeltaTons: 10,
  baseline: makeSmallCraftBlk({ cargoTons: 48 }),
  invalid: makeSmallCraftBlk({ cargoTons: 48, crewQuartersTons: 0 }),
  underweight: makeSmallCraftBlk({ cargoTons: 38 }),
  overweight: makeSmallCraftBlk({ cargoTons: 58 }),
};

// ---------------------------------------------------------------------------
// 8. DropShip (capital/TestSmallCraft)
// 2000 t Spheroid Military DropShip, SafeThrust 3, SI 10, year 3050, IS Level 2,
// 20 SHS, fuel 3000, armor 400 pts [100,100,100,100], crew 10, officers 2,
// crewquarters 70.0 t (10 berths).
// ---------------------------------------------------------------------------

function makeDropShipBlk(opts: {
  cargoTons: number;
  crewQuartersTons?: number;
}): string {
  return blk([
    ['BlockVersion', '1'],
    ['Version', 'MAM0'],
    ['UnitType', 'Dropship'],
    ['Name', 'BehaviorDropShip'],
    ['Model', 'BDS-1'],
    ['year', '3050'],
    ['type', 'IS Level 2'],
    ['Tonnage', '2000'],
    ['motion_type', 'Spheroid'],
    ['designtype', '1'],
    ['SafeThrust', '3'],
    ['structural_integrity', '10'],
    ['heatsinks', '20'],
    ['sink_type', '0'],
    ['fuel', '3000'],
    ['engine_type', '1'],
    ['armor_type', '0'],
    ['armor', ['100', '100', '100', '100']],
    ['crew', '10'],
    ['officers', '2'],
    ['gunners', '0'],
    ['passengers', '0'],
    ['marines', '0'],
    ['battlearmor', '0'],
    ['life_boat', '0'],
    ['escape_pod', '0'],
    [
      'transporters',
      [
        `crewquarters:${(opts.crewQuartersTons ?? 70).toFixed(1)}:0:-1::-1:0`,
        `cargobay:${opts.cargoTons.toFixed(1)}:1:1::-1:0`,
      ],
    ],
  ]);
}

// Cargo 1386.0 t gives exact 2000.0 t baseline (-50 t underweight, +50 t overweight).
const DROPSHIP_DESIGN: IBlkDesignSpec = {
  kind: 'blk',
  subtype: 'DropShip',
  expectedHandler: 'DropShipUnitHandler',
  owner:
    'packages/engine/src/services/units/handlers/DropShipUnitHandler.ts validate -> packages/engine/src/utils/construction/aerospace/sourceValidation.ts validateAerospaceSource',
  invalidMutation: 'zero crew quarters for 10 required crew',
  designTons: 2000,
  underweightDeltaTons: 50,
  overweightDeltaTons: 50,
  baseline: makeDropShipBlk({ cargoTons: 1386 }),
  invalid: makeDropShipBlk({ cargoTons: 1386, crewQuartersTons: 0 }),
  underweight: makeDropShipBlk({ cargoTons: 1336 }),
  overweight: makeDropShipBlk({ cargoTons: 1436 }),
};

// ---------------------------------------------------------------------------
// 9. WarShip, JumpShip, SpaceStation (capital/TestAdvancedAerospace)
// WarShip and SpaceStation carry their minimum crew with one gunner to spare
// for the weapon the failed-equipment probe mounts.
// ---------------------------------------------------------------------------

function makeWarShipBlk(opts: {
  cargoTons: number;
  officers?: number;
}): string {
  return blk([
    ['BlockVersion', '1'],
    ['Version', 'MAM0'],
    ['UnitType', 'Warship'],
    ['Name', 'BehaviorWarShip'],
    ['Model', 'BWS-1'],
    ['year', '3050'],
    ['type', 'IS Level 2'],
    ['Tonnage', '200000'],
    ['motion_type', 'Spheroid'],
    ['SafeThrust', '2'],
    ['structural_integrity', '40'],
    ['heatsinks', '100'],
    ['sink_type', '0'],
    ['fuel', '10000'],
    ['armor_type', '41'],
    ['armor', ['10', '10', '10', '10', '10', '10']],
    ['kf_core', '1'],
    ['sail', '1'],
    ['crew', '86'],
    ['officers', String(opts.officers ?? 15)],
    ['gunners', '0'],
    ['passengers', '0'],
    ['marines', '0'],
    ['battlearmor', '0'],
    ['life_boat', '0'],
    ['escape_pod', '0'],
    [
      'transporters',
      [
        'crewquarters:602.0:0:-1::-1:0',
        `cargobay:${opts.cargoTons.toFixed(1)}:1:1::-1:0`,
      ],
    ],
  ]);
}

const WARSHIP_DESIGN: IBlkDesignSpec = {
  kind: 'blk',
  subtype: 'WarShip',
  expectedHandler: 'WarShipUnitHandler',
  owner:
    'packages/engine/src/services/units/handlers/WarShipUnitHandler.ts validate -> packages/engine/src/utils/construction/aerospace/sourceValidation.ts validateAerospaceSource',
  invalidMutation: 'officers 1 below required officer count (15) for 86 crew',
  designTons: 200000,
  underweightDeltaTons: 500,
  overweightDeltaTons: 500,
  baseline: makeWarShipBlk({ cargoTons: 74258 }),
  invalid: makeWarShipBlk({ cargoTons: 74258, officers: 1 }),
  underweight: makeWarShipBlk({ cargoTons: 73758 }),
  overweight: makeWarShipBlk({ cargoTons: 74758 }),
};

function makeJumpShipBlk(opts: {
  cargoTons: number;
  officers?: number;
}): string {
  return blk([
    ['BlockVersion', '1'],
    ['Version', 'MAM0'],
    ['UnitType', 'Jumpship'],
    ['Name', 'BehaviorJumpShip'],
    ['Model', 'BJS-1'],
    ['year', '3050'],
    ['type', 'IS Level 2'],
    ['Tonnage', '100000'],
    ['motion_type', 'Spheroid'],
    ['SafeThrust', '0'],
    ['structural_integrity', '1'],
    ['heatsinks', '50'],
    ['sink_type', '0'],
    ['fuel', '2000'],
    ['armor_type', '41'],
    ['armor', ['6', '6', '6', '6', '6', '6']],
    ['kf_core', '1'],
    ['sail', '1'],
    ['crew', '12'],
    ['officers', String(opts.officers ?? 4)],
    ['gunners', '0'],
    ['passengers', '0'],
    ['marines', '0'],
    ['battlearmor', '0'],
    ['life_boat', '0'],
    ['escape_pod', '0'],
    [
      'transporters',
      [
        'crewquarters:84.0:0:-1::-1:0',
        `cargobay:${opts.cargoTons.toFixed(1)}:1:1::-1:0`,
      ],
    ],
  ]);
}

const JUMPSHIP_DESIGN: IBlkDesignSpec = {
  kind: 'blk',
  subtype: 'JumpShip',
  expectedHandler: 'JumpShipUnitHandler',
  owner:
    'packages/engine/src/services/units/handlers/JumpShipUnitHandler.ts validate -> packages/engine/src/utils/construction/aerospace/sourceValidation.ts validateAerospaceSource',
  invalidMutation: 'officers 0 below required officer count (2) for 12 crew',
  designTons: 100000,
  underweightDeltaTons: 500,
  overweightDeltaTons: 500,
  baseline: makeJumpShipBlk({ cargoTons: 2506 }),
  invalid: makeJumpShipBlk({ cargoTons: 2506, officers: 0 }),
  underweight: makeJumpShipBlk({ cargoTons: 2006 }),
  overweight: makeJumpShipBlk({ cargoTons: 3006 }),
};

function makeSpaceStationBlk(opts: {
  cargoTons: number;
  officers?: number;
}): string {
  return blk([
    ['BlockVersion', '1'],
    ['Version', 'MAM0'],
    ['UnitType', 'SpaceStation'],
    ['Name', 'BehaviorSpaceStation'],
    ['Model', 'BSS-1'],
    ['year', '3050'],
    ['type', 'IS Level 2'],
    ['Tonnage', '50000'],
    ['motion_type', 'Spheroid'],
    ['SafeThrust', '0'],
    ['structural_integrity', '5'],
    ['heatsinks', '50'],
    ['sink_type', '0'],
    ['fuel', '1000'],
    ['armor_type', '41'],
    ['armor', ['10', '10', '10', '10', '10', '10']],
    ['crew', '56'],
    ['officers', String(opts.officers ?? 10)],
    ['gunners', '0'],
    ['passengers', '0'],
    ['marines', '0'],
    ['battlearmor', '0'],
    ['life_boat', '0'],
    ['escape_pod', '0'],
    [
      'transporters',
      [
        'crewquarters:392.0:0:-1::-1:0',
        `cargobay:${opts.cargoTons.toFixed(1)}:1:1::-1:0`,
      ],
    ],
  ]);
}

const SPACE_STATION_DESIGN: IBlkDesignSpec = {
  kind: 'blk',
  subtype: 'SpaceStation',
  expectedHandler: 'SpaceStationUnitHandler',
  owner:
    'packages/engine/src/services/units/handlers/SpaceStationUnitHandler.ts validate -> packages/engine/src/utils/construction/aerospace/sourceValidation.ts validateAerospaceSource',
  invalidMutation: 'officers 0 below required officer count (10) for 56 crew',
  designTons: 50000,
  underweightDeltaTons: 500,
  overweightDeltaTons: 500,
  baseline: makeSpaceStationBlk({ cargoTons: 48288.5 }),
  invalid: makeSpaceStationBlk({ cargoTons: 48288.5, officers: 0 }),
  underweight: makeSpaceStationBlk({ cargoTons: 47788.5 }),
  overweight: makeSpaceStationBlk({ cargoTons: 48788.5 }),
};

// ---------------------------------------------------------------------------
// 10. BattleArmor (battlearmor/TestBattleArmor)
// Medium IS BA (1000 kg/trooper), 4 troopers = 4.0 t design mass,
// armor_type 28 (BA Standard Basic, 50 kg/pt).
// Baseline: armor 7 (350 kg) + base/jump/chassis (325 kg) + 1x ISBAHeavyRecoillessRifle:RA
// (325 kg) = 1000 kg/trooper => exact 4.000 t squad.
// Underweight: armor 0, 0 weapons => 1.300 t (-2.700 t > minUnderweight 1.0 t).
// Overweight: armor 7 + 2x ISBAHeavyRecoillessRifle (:RA, :LA) => 5.300 t (+1.300 t > 0.25 t).
// ---------------------------------------------------------------------------

function makeBattleArmorBlk(opts: {
  armor: number;
  squadEquip?: readonly string[];
}): string {
  const tags: Array<readonly [string, string | readonly string[]]> = [
    ['BlockVersion', '1'],
    ['Version', 'MAM0'],
    ['UnitType', 'BattleArmor'],
    ['Name', 'BehaviorBA'],
    ['Model', 'BBA-1'],
    ['year', '3058'],
    ['type', 'IS Level 2'],
    ['chassis', 'biped'],
    ['weightclass', '2'],
    ['Trooper Count', '4'],
    ['motion_type', 'Jump'],
    ['cruiseMP', '1'],
    ['jumpingMP', '3'],
    ['armor_type', '28'],
    ['armor', [String(opts.armor)]],
  ];
  if (opts.squadEquip?.length) tags.push(['Squad Equipment', opts.squadEquip]);
  return blk(tags);
}

const BATTLE_ARMOR_DESIGN: IBlkDesignSpec = {
  kind: 'blk',
  subtype: 'BattleArmor',
  expectedHandler: 'BattleArmorUnitHandler',
  owner:
    'packages/engine/src/services/units/handlers/BattleArmorUnitHandler.ts validate -> packages/engine/src/utils/construction/battlearmor/validation.ts validateBattleArmorSource',
  invalidMutation: 'armor 11 per trooper exceeds Medium BA maximum (10)',
  designTons: 4,
  underweightDeltaTons: 2.7,
  overweightDeltaTons: 1.3,
  baseline: makeBattleArmorBlk({
    armor: 7,
    squadEquip: ['ISBAHeavyRecoillessRifle:RA'],
  }),
  invalid: makeBattleArmorBlk({ armor: 11 }),
  underweight: makeBattleArmorBlk({ armor: 0 }),
  overweight: makeBattleArmorBlk({
    armor: 7,
    squadEquip: ['ISBAHeavyRecoillessRifle:RA', 'ISBAHeavyRecoillessRifle:LA'],
  }),
};

// ---------------------------------------------------------------------------
// 11. Infantry (infantry/TestInfantry)
// Foot IS Rifle platoon: 4 squads x 7 troopers = 28.
// Invalid mutation: squad_size 12 exceeds Foot maximum (10).
// ---------------------------------------------------------------------------

function makeInfantryBlk(opts: { squadSize: number }): string {
  return blk([
    ['BlockVersion', '1'],
    ['Version', 'MAM0'],
    ['UnitType', 'Infantry'],
    ['Name', 'BehaviorInfantry'],
    ['Model', 'BI-1'],
    ['year', '3025'],
    ['type', 'IS Level 1'],
    ['motion_type', 'Leg'],
    ['squad_size', String(opts.squadSize)],
    ['squadn', '4'],
    ['Primary', 'Auto Rifle'],
    ['secondn', '0'],
  ]);
}

const INFANTRY_DESIGN: IBlkDesignSpec = {
  kind: 'blk',
  subtype: 'Infantry',
  expectedHandler: 'InfantryUnitHandler',
  owner:
    'packages/engine/src/services/units/handlers/InfantryUnitHandler.ts validate -> packages/engine/src/utils/construction/infantry/validation.ts validateInfantrySource',
  invalidMutation: 'squad_size 12 exceeds Foot Infantry maximum (10)',
  designTons: 0,
  underweightDeltaTons: 0,
  overweightDeltaTons: 0,
  baseline: makeInfantryBlk({ squadSize: 7 }),
  invalid: makeInfantryBlk({ squadSize: 12 }),
  underweight: makeInfantryBlk({ squadSize: 7 }),
  overweight: makeInfantryBlk({ squadSize: 7 }),
};

export const CELL_DESIGN_SPECS = {
  'aerospace/TestAero': [ASF_DESIGN, CONV_FIGHTER_DESIGN],
  'aerospace/TestSmallCraft': [SMALL_CRAFT_DESIGN],
  'aerospace/TestSupportVehicle': [FWS_DESIGN],
  'battlearmor/TestBattleArmor': [BATTLE_ARMOR_DESIGN],
  'battlemechs/TestMek': [MECH_DESIGN],
  'capital/TestAdvancedAerospace': [
    WARSHIP_DESIGN,
    JUMPSHIP_DESIGN,
    SPACE_STATION_DESIGN,
  ],
  'capital/TestSmallCraft': [DROPSHIP_DESIGN],
  'infantry/TestInfantry': [INFANTRY_DESIGN],
  'protomeks/TestProtoMek': [PROTO_DESIGN],
  'vehicles/TestSupportVehicle': [SUPPORT_TANK_DESIGN],
  'vehicles/TestTank': [TANK_DESIGN, VTOL_DESIGN],
} as const satisfies Record<string, readonly SubtypeDesignSpec[]>;
