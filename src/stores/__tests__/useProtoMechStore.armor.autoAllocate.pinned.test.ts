import { createNewProtoMechStore } from '@/stores/useProtoMechStore';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import {
  CASES,
  JAVA_ORDER,
} from '@/utils/construction/protomech/__tests__/armor.autoAllocate.pinned.test-helpers';

describe('Auto armor in the store', () => {
  it('uses the pinned allocation at the legal total', () => {
    const store = createNewProtoMechStore({
      tonnage: 7,
      chassisType: ProtoChassis.BIPED,
    });
    store.getState().setMainGun(true);
    store.getState().autoAllocateArmor();
    const [, , , , , expected] = CASES.find(
      ([t, c, mg, p, cap]) => t === 7 && c === 'biped' && mg && p === cap,
    )!;
    expect(JAVA_ORDER.map((l) => store.getState().armorByLocation[l])).toEqual(
      expected,
    );
  });
});
