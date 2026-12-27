/**
 * Every ammunition, electronics, miscellaneous equipment and physical weapon
 * catalog file meets its contract, and each contract rejects a bad record.
 */

import fs from 'node:fs';
import path from 'node:path';

import {
  AmmunitionContract,
  ElectronicsContract,
  MiscEquipmentContract,
  PhysicalWeaponContract,
} from '@/types/contracts';

const CATALOG_DIR = path.resolve(
  __dirname,
  '../../../../../../public/data/equipment/official',
);

const COMMON = {
  techBase: 'INNER_SPHERE',
  rulesLevel: 'STANDARD',
  criticalSlots: 1,
  introductionYear: 3000,
};

const CONTRACTS = [
  {
    name: 'AmmunitionContract',
    contract: AmmunitionContract,
    folder: 'ammunition',
    files: [
      'artillery.json',
      'atm.json',
      'autocannon.json',
      'gauss.json',
      'lrm.json',
      'machinegun.json',
      'mrm.json',
      'narc.json',
      'other.json',
      'srm.json',
    ],
    // Unknown category.
    rejected: {
      ...COMMON,
      id: 'fake-ammo',
      battleValue: 1,
      name: 'Fake Ammo',
      category: 'NotARealCategory',
      variant: 'Standard',
      compatibleWeaponIds: ['fake-weapon'],
      shotsPerTon: 100,
      weight: 1,
      costPerTon: 1000,
      isExplosive: false,
    },
  },
  {
    name: 'ElectronicsContract',
    contract: ElectronicsContract,
    folder: 'electronics',
    files: ['active-probe.json', 'c3.json', 'ecm.json', 'other.json'],
    // Unknown category.
    rejected: {
      ...COMMON,
      id: 'fake-electronics',
      battleValue: 1,
      name: 'Fake Electronics',
      category: 'NotARealCategory',
      weight: 1,
      costCBills: 1000,
    },
  },
  {
    name: 'MiscEquipmentContract',
    contract: MiscEquipmentContract,
    folder: 'miscellaneous',
    files: [
      'defensive.json',
      'heat-sinks.json',
      'jump-jets.json',
      'movement.json',
      'myomer.json',
      'other.json',
    ],
    // Unknown category.
    rejected: {
      ...COMMON,
      id: 'fake-misc',
      battleValue: 1,
      name: 'Fake Misc',
      category: 'NotARealCategory',
      weight: 1,
      costCBills: 1000,
    },
  },
  {
    name: 'PhysicalWeaponContract',
    contract: PhysicalWeaponContract,
    folder: 'weapons',
    files: ['physical.json'],
    // Unknown type. A battleValue would be refused by itself.
    rejected: {
      ...COMMON,
      id: 'fake-physical',
      type: 'NotARealType',
      name: 'Fake Physical',
      weightFormula: 'tonnage_divisor',
      damageFormula: 'tonnage_divisor',
      requiresLowerArm: false,
      requiresHand: false,
      validLocations: ['LEFT_ARM', 'RIGHT_ARM'],
    },
  },
];

describe.each(CONTRACTS)('$name', ({ contract, folder, files, rejected }) => {
  it.each(files)('parses every item of %s', (file) => {
    const { items } = JSON.parse(
      fs.readFileSync(path.join(CATALOG_DIR, folder, file), 'utf-8'),
    ) as { items: { id?: unknown }[] };
    expect(items.length).toBeGreaterThan(0);
    const failures = items.flatMap((item) => {
      const result = contract.safeParse(item);
      return result.success
        ? []
        : [{ id: item.id, issues: result.error.issues }];
    });
    expect(failures).toEqual([]);
  });

  it('rejects a record with an unknown value (negative control)', () => {
    expect(contract.safeParse(rejected).success).toBe(false);
  });
});
