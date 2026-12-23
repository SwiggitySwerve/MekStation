import { serveLrmCatalog } from '@/services/equipment/__tests__/ProtoLRMCatalog.test-helpers';
import { readJsonFile } from '@/services/equipment/EquipmentFileReader';
import { resetEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import { EquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { createBattleArmorStore } from '@/stores/useBattleArmorStore';
import { createProtoMechStore } from '@/stores/useProtoMechStore';
import { createDefaultBattleArmorState } from '@/unit-editor/battleArmorState';
import { createDefaultProtoMechState } from '@/unit-editor/protoMechState';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.fn(),
}));

beforeEach(() => {
  resetEquipmentLoader();
  serveLrmCatalog();
});

afterEach(resetEquipmentLoader);

it.each([1, 2, 3, 4])(
  'keeps distinct LRM %i catalog names through real store writers',
  async (rack) => {
    const service = new EquipmentLookupService();
    await service.initialize();
    expect(service.getDataSource()).toBe('json');
    const ba = service.getById(`balrm${rack}`);
    const proto = service.getById(`clan-lrm-${rack}`);
    if (!ba || !proto) throw new Error('Missing LRM catalog records');
    const baStore = createBattleArmorStore(
      createDefaultBattleArmorState({ id: `ba-${rack}` }),
    );
    const protoStore = createProtoMechStore(
      createDefaultProtoMechState({ id: `proto-${rack}` }),
    );
    baStore.getState().addEquipment(ba);
    protoStore.getState().addEquipment(proto);
    expect(baStore.getState().equipment[0]).toMatchObject({
      equipmentId: `balrm${rack}`,
      name: `LRM ${rack}`,
    });
    const protoMount = protoStore.getState().equipment[0];
    expect(protoMount).toMatchObject({
      equipmentId: `clan-lrm-${rack}`,
      name: `LRM ${rack} (Clan)`,
    });
    expect(getEquipmentEntry(protoMount.name)?.id).toBe(protoMount.equipmentId);
    expect(getEquipmentEntry(ba.id)?.id).toBe(ba.id);
  },
);
