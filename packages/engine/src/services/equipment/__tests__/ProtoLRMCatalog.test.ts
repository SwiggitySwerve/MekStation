import { readJsonFile } from '@/services/equipment/EquipmentFileReader';
import { WeaponContract } from '@/types/contracts/generated/weapon.zod';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import lrmCatalog from '../../../../../../public/data/equipment/official/weapons/missile-lrm.json';
import {
  EquipmentLoaderService,
  resetEquipmentLoader,
} from '../EquipmentLoaderService';
import { serveLrmCatalog } from './ProtoLRMCatalog.test-helpers';
import { nativeProtoLRMs } from './ProtoLRMCatalog.test.helpers';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.fn(),
}));

beforeEach(() => {
  resetEquipmentLoader();
  serveLrmCatalog();
});

afterEach(resetEquipmentLoader);

it.each(nativeProtoLRMs)(
  'loads $native with native fields and restrictions',
  async ({ expected }) => {
    const raw = lrmCatalog.items.find((item) => item.id === expected.id);
    expect(WeaponContract.safeParse(raw).success).toBe(true);
    expect(raw).toMatchObject(expected);
    const loader = new EquipmentLoaderService();
    await loader.loadOfficialEquipment();
    expect(loader.getWeaponById(expected.id)).toMatchObject({
      ...expected,
      techBase: TechBase.CLAN,
      rulesLevel: RulesLevel.STANDARD,
    });
    expect(loader.getWeaponById(expected.id)?.allowedUnitTypes).toEqual([
      UnitType.PROTOMECH,
    ]);
  },
);

it.each([5, 10, 15, 20])(
  'keeps ordinary Clan LRM %i available to BattleMechs',
  async (rack) => {
    const loader = new EquipmentLoaderService();
    await loader.loadOfficialEquipment();
    const weapon = loader.getWeaponById(`clan-lrm-${rack}`);
    expect(weapon).not.toBeNull();
    // Without a list, a weapon is open to 'Mechs.
    expect(weapon?.allowedUnitTypes ?? [UnitType.BATTLEMECH]).toContain(
      UnitType.BATTLEMECH,
    );
  },
);
