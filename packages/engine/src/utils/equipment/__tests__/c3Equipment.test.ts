/**
 * One C3 network per unit (MegaMek 48fcb2f64 TestEntity.java:1703-1709,
 * 1773-1779,1828-1831), and the families that ask for it.
 */
import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { IBattleArmor } from '@/types/unit/PersonnelInterfaces';

import { VehicleUnitHandler } from '@/services/units/handlers/VehicleUnitHandler';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { validateAerospaceSource } from '@/utils/construction/aerospace/sourceValidation';
import { validateBattleArmorSource } from '@/utils/construction/battlearmor/validation';
import {
  AMMUNITION_CATALOG_FILES,
  ELECTRONICS_CATALOG_FILES,
  MISCELLANEOUS_CATALOG_FILES,
  WEAPON_CATALOG_FILES,
} from '@/utils/construction/equipmentBVCatalogData';

import { c3NetworkErrors } from '../c3Equipment';

const refused = (networks: string): string[] => [
  `Only one C3 network can be mounted, not ${networks}.`,
];

describe('c3NetworkErrors', () => {
  it.each([
    ['a slave', ['ISC3SlaveUnit']],
    ['two slaves', ['ISC3SlaveUnit', 'ISC3BoostedSystemSlaveUnit']],
    // :1773 counts masters only when another network is mounted.
    ['two masters', ['ISC3MasterUnit', 'ISC3MasterUnit']],
    ['a master and a slave', ['ISC3MasterUnit', 'ISC3SlaveUnit']],
    ['one C3i', ['ISC3iUnit']],
    ['one Nova CEWS', ['NovaCEWS']],
    // NC3 has F_NAVAL_C3 only (MiscType.java:8009).
    ['a naval C3 beside C3i', ['ISNC3', 'ISC3iUnit']],
    ['a sensor launcher beside C3i', ['ISC3RemoteSensorLauncher', 'ISC3iUnit']],
  ])('accepts %s', (_label, names) => {
    expect(c3NetworkErrors(names)).toEqual([]);
  });

  it.each([
    [['ISC3SlaveUnit', 'ISC3iUnit'], 'C3 slave and C3i'],
    [['ISC3BoostedSystemSlaveUnit', 'NovaCEWS'], 'C3 slave and Nova CEWS'],
    [['ISC3MasterUnit', 'ISC3iUnit'], 'C3 master and C3i'],
    [['ISC3MasterBoostedSystemUnit', 'CLNCEWS'], 'C3 master and Nova CEWS'],
    [['c3-slave', 'c3-master', 'c3i'], 'C3 slave and C3i'],
    // Each C3i and each Nova counts (:1707-1709), so a pair is refused.
    [['ISC3iUnit', 'ISC3iUnit'], 'C3i and C3i'],
    [['ISC3iUnit', 'NovaCEWS'], 'C3i and Nova CEWS'],
    // The slave flag of MiscType.java:4619 and 4649.
    [['ISC3EmergencyMaster', 'ISC3iUnit'], 'C3 slave and C3i'],
    [['BattleArmorC3', 'ISBC3i'], 'C3 slave and C3i'],
  ])('refuses %j', (names, networks) => {
    expect(c3NetworkErrors(names)).toEqual(refused(networks));
  });

  it('counts exactly the C3 systems of the catalog', () => {
    // Beside a C3i, only a C3 system is refused.
    const counted = [
      WEAPON_CATALOG_FILES,
      AMMUNITION_CATALOG_FILES,
      ELECTRONICS_CATALOG_FILES,
      MISCELLANEOUS_CATALOG_FILES,
    ]
      .flatMap((files) => files.flatMap((file) => file.items ?? []))
      .filter(({ id, name }) =>
        [id, name].some(
          (key) =>
            typeof key === 'string' &&
            c3NetworkErrors([key, 'ISC3iUnit']).length > 0,
        ),
      )
      .map(({ id }) => id);

    expect([...new Set(counted)].sort()).toEqual([
      'battlearmorc3',
      'bc3i',
      'c3-boosted-master',
      'c3-boosted-slave',
      'c3-master',
      'c3-slave',
      'c3boostedsystemslaveunit',
      'c3emergencymaster',
      'c3i',
      'c3iunit',
      'c3slaveunit',
      'nova-combined-electronic-warfare-system-cews',
    ]);
  });
});

describe('unit families', () => {
  const tank = (equipment: string[]): string[] => {
    const document: IBlkDocument = {
      blockVersion: 1,
      version: 'MAM0',
      unitType: 'Tank',
      mappedUnitType: UnitType.VEHICLE,
      name: 'Networked',
      model: '',
      year: 3100,
      type: 'IS Level 3',
      tonnage: 60,
      cruiseMP: 4,
      motionType: 'Tracked',
      armor: [10, 10, 10, 10, 10],
      equipmentByLocation: { Body: equipment },
      rawTags: {},
    };
    const handler = new VehicleUnitHandler();
    const parsed = handler.parse(document);
    if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
    return [...handler.validate(parsed.data.unit).errors];
  };
  const craft = (equipment: string[], unitType = 'Aero'): string[] =>
    validateAerospaceSource({
      unitType,
      tonnage: 50,
      year: 3100,
      type: 'Clan Level 3',
      armor: [10, 10, 10, 10],
      rawTags: { 'Fuselage Equipment': equipment },
    });
  const suit = (equipment: string[]): string[] =>
    validateBattleArmorSource({
      unitType: UnitType.BATTLE_ARMOR,
      baWeightClass: 'Light',
      armorPerTrooper: 1,
      equipment: equipment.map((equipmentId) => ({ equipmentId })),
    } as unknown as IBattleArmor);
  const network = (errors: string[]): string[] =>
    errors.filter((error) => error.includes('C3 network'));

  it('refuses a tank with a C3 slave and C3i', () => {
    expect(network(tank(['ISC3SlaveUnit']))).toEqual([]);
    expect(network(tank(['ISC3SlaveUnit', 'ISC3iUnit']))).toEqual(
      refused('C3 slave and C3i'),
    );
  });

  it('refuses a fighter with two Nova CEWS', () => {
    expect(network(craft(['NovaCEWS']))).toEqual([]);
    expect(network(craft(['NovaCEWS', 'NovaCEWS:OMNI']))).toEqual(
      refused('Nova CEWS and Nova CEWS'),
    );
  });

  it.each(['ConvFighter', 'FixedWingSupport'])(
    'refuses a %s with two Nova CEWS',
    (unitType) => {
      expect(network(craft(['NovaCEWS', 'NovaCEWS'], unitType))).toEqual(
        refused('Nova CEWS and Nova CEWS'),
      );
    },
  );

  // TestSmallCraft.java:664 and TestAdvancedAerospace.java:695 replace the
  // shared check without calling it.
  it.each(['SmallCraft', 'Dropship', 'Jumpship', 'Warship', 'SpaceStation'])(
    'accepts a %s with two Nova CEWS',
    (unitType) => {
      expect(network(craft(['NovaCEWS', 'NovaCEWS'], unitType))).toEqual([]);
    },
  );

  it('refuses battle armor with both of its C3 systems', () => {
    expect(network(suit(['ISBC3i']))).toEqual([]);
    expect(network(suit(['BattleArmorC3', 'ISBC3i']))).toEqual(
      refused('C3 slave and C3i'),
    );
  });
});
