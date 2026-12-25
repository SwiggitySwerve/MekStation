/**
 * The status bar's verdict on every Java-invalid canonical vehicle, with its exact
 * reasons (3.2-vd 4a-1, STEP-4-ACCEPTANCE required outcomes; mutants M05-M10, M13,
 * M14, M17). Each unit is opened by the real mapper, weighed by the bar's weight
 * owner and validated by the bar's own validation input. Java verdicts: the accepted
 * pinned reference (MegaMek 48fcb2f64). TestSupportVehicle.java:756-775,798-834,
 * 1020-1025 and Tank.java:3068-3088 govern support fuel and transport controls.
 * TestSupportVehicle.java:1055-1075,1291-1297,1618-1641 and Tank.java:2650-2662
 * govern armor and slots.
 * TestSupportVehicle.java:630-639 and TestEntity.java:1106-1135 derive the
 * available points from the per-point mass rounded to the nearest kilogram.
 */
import fs from 'node:fs';
import path from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { RulesLevel } from '@/types/enums/RulesLevel';

import {
  calculateWeightBreakdown,
  validateStatusBarState,
} from '../VehicleStatusBar';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
});

const REQUIRED: ReadonlyArray<
  readonly [string, ReadonlyArray<readonly [string, string]>]
> = [
  [
    'Air Car.json',
    [
      [
        'VAL-VEHICLE-SOURCE',
        'Support vehicles with ICE engine must allocate some weight for fuel.',
      ],
      [
        'VAL-VEHICLE-SOURCE',
        'Armor allocated (32) exceeds the 31 points its armor tonnage provides',
      ],
      [
        'VAL-VEHICLE-SOURCE',
        'Advanced armor requires the Armored Chassis Mod.',
      ],
      ['VAL-VEHICLE-WEIGHT', 'Total weight (42.00t) exceeds tonnage (40t)'],
    ],
  ],
  [
    'Ajax Assault Tank C.json',
    [['VAL-VEHICLE-WEIGHT', 'Total weight (92.50t) exceeds tonnage (90t)']],
  ],
  [
    'Bandit (C) Hovercraft G.json',
    [
      [
        'VAL-VEHICLE-SOURCE',
        'Not enough item slots available! Using 2 slot(s) too many.',
      ],
    ],
  ],
  [
    'Bellona Hover Tank (Laser).json',
    [['VAL-VEHICLE-SOURCE', 'CASE must be mounted in the body.']],
  ],
  [
    'Brunel Dump Truck (AC).json',
    [
      [
        'VAL-VEHICLE-SOURCE',
        'Not enough item slots available! Using 14 slot(s) too many.',
      ],
      ['VAL-VEHICLE-SOURCE', 'Basic Fire Control must be mounted in the body.'],
    ],
  ],
  [
    'Brunel Dump Truck (LRM).json',
    [
      [
        'VAL-VEHICLE-SOURCE',
        'Not enough item slots available! Using 4 slot(s) too many.',
      ],
      [
        'VAL-VEHICLE-SOURCE',
        'Armor allocated (152) exceeds the 150 points its armor tonnage provides',
      ],
      [
        'VAL-VEHICLE-SOURCE',
        'Advanced armor requires the Armored Chassis Mod.',
      ],
    ],
  ],
  [
    'Buffalo BFFL Drone Bomb.json',
    [
      [
        'VAL-VEHICLE-SOURCE',
        'Advanced armor requires the Armored Chassis Mod.',
      ],
      ['VAL-VEHICLE-WEIGHT', 'Total weight (102.50t) exceeds tonnage (100t)'],
    ],
  ],
  [
    "Debbie 'The Warcrime Wagon'.json",
    [
      [
        'VAL-VEHICLE-SOURCE',
        'Not enough item slots available! Using 10 slot(s) too many.',
      ],
      ['VAL-VEHICLE-WEIGHT', 'Total weight (80.50t) exceeds tonnage (80t)'],
    ],
  ],
  [
    'Estevez MBT.json',
    [['VAL-VEHICLE-WEIGHT', 'Total weight (80.50t) exceeds tonnage (80t)']],
  ],
  [
    'Estevez MBT (Anti-Aircraft).json',
    [['VAL-VEHICLE-WEIGHT', 'Total weight (80.50t) exceeds tonnage (80t)']],
  ],
  [
    'Fury Command Tank CX-17.json',
    [['VAL-VEHICLE-SOURCE', 'Reactive armor has intro date of 3063']],
  ],
  [
    'Ground Car.json',
    [['VAL-VEHICLE-SOURCE', '10 Fusion has intro date of 2100']],
  ],
  [
    'Hector Road Train Tractor.json',
    [
      [
        'VAL-VEHICLE-SOURCE',
        'Satellite Imager (Infrared Imager) is incompatible with Wheeled',
      ],
    ],
  ],
  [
    // 3,075 kg including 65 kg fuel and 75 kg controls. Small support
    // designs retain whole kilograms through the validation message.
    'Hi-Scout Drone (PathTrak).json',
    [
      [
        'VAL-VEHICLE-WEIGHT',
        'Total weight (3,075 kg) exceeds tonnage (3,000 kg)',
      ],
    ],
  ],
  [
    'HMRV (Hazardous Materials Recovery Vehicle) Salvage Bed.json',
    [
      [
        'VAL-VEHICLE-SOURCE',
        'Advanced armor requires the Armored Chassis Mod.',
      ],
      ['VAL-VEHICLE-WEIGHT', 'Total weight (154.50t) exceeds tonnage (150t)'],
    ],
  ],
  [
    'J-37 Ordnance Transport.json',
    [['VAL-VEHICLE-WEIGHT', 'Total weight (50.50t) exceeds tonnage (50t)']],
  ],
  ['Jeep.json', [['VAL-VEHICLE-SOURCE', '15 ICE has intro date of 2100']]],
  [
    'Jonah Submarine JN-002.json',
    [['VAL-VEHICLE-SOURCE', 'Total armor (5) exceeds maximum (4)']],
  ],
  [
    'Lightning Attack Hovercraft CX-3.json',
    [['VAL-VEHICLE-WEIGHT', 'Total weight (39.00t) exceeds tonnage (35t)']],
  ],
  [
    'Moray Heavy Attack Submarine (Original).json',
    [['VAL-VEHICLE-SOURCE', 'SRT 6 has intro date of 2660']],
  ],
  [
    'Outrider.json',
    [
      [
        'VAL-VEHICLE-SOURCE',
        'Armor allocated (6) exceeds the 5 points its armor tonnage provides',
      ],
    ],
  ],
  [
    'Silverfin Coastal Cutter.json',
    [['VAL-VEHICLE-SOURCE', 'SRT 2 has intro date of 2660']],
  ],
  [
    "SturmFeur 'Kalki' Cruise Missile Launcher.json",
    [['VAL-VEHICLE-WEIGHT', 'Total weight (137.50t) exceeds tonnage (125t)']],
  ],
  [
    'Trireme Infantry Transport (CS).json',
    [
      [
        'VAL-VEHICLE-SOURCE',
        'Armor allocated (64) exceeds the 0 points its armor tonnage provides',
      ],
      ['VAL-VEHICLE-SOURCE', 'BAR 10 exceeds maximum for armor tech rating C.'],
    ],
  ],
];

it.each(REQUIRED)('%s is INVALID with its exact reasons', (file, reasons) => {
  const state = mapToVehicleState(
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/units/vehicles', file),
        'utf8',
      ),
    ),
  );
  const result = validateStatusBarState(
    state,
    calculateWeightBreakdown(state, true),
  );
  expect(result.isComplete).toBe(true);
  expect(result.isValid).toBe(false);
  expect(result.errors.map((e) => [e.ruleId, e.message])).toEqual(reasons);
});

it('refuses Clan equipment on an Introductory vehicle, and allows it at Standard', () => {
  const file = 'public/data/units/vehicles/Bulldog Medium Tank.json';
  const stock = mapToVehicleState(JSON.parse(fs.readFileSync(file, 'utf8')));
  const reasons = (rulesLevel: RulesLevel) => {
    const state = {
      ...stock,
      rulesLevel,
      equipment: stock.equipment.map((mount, index) =>
        index === 0
          ? {
              ...mount,
              equipmentId: 'clan-er-medium-laser',
              sourceIdentity: undefined,
            }
          : mount,
      ),
    };
    return validateStatusBarState(
      state,
      calculateWeightBreakdown(state, true),
    ).errors.map(({ message }) => message);
  };
  const refusal = expect.stringMatching(/is Clan technology/);
  expect(reasons(RulesLevel.INTRODUCTORY)).toContainEqual(refusal);
  expect(reasons(RulesLevel.STANDARD)).not.toContainEqual(refusal);
});
