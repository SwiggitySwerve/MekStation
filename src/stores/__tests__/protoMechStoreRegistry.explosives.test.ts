import {
  clearAllProtoMechStores,
  hydrateOrCreateProtoMech,
} from '@/stores/protoMechStoreRegistry';
import { ProtoMechLocation } from '@/types/construction/UnitLocation';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import {
  computeProtoMechBVFromState,
  createDefaultProtoMechState,
} from '@/unit-editor/protoMechState';

afterEach(() => clearAllProtoMechStores(true));

describe.each(Object.values(ProtoChassis))(
  '%s native explosive stage',
  (chassisType) => {
    it('preserves a saved penalty until an existing recomputation action', () => {
      const id = '11111111-2222-4333-8444-888888888888';
      const state = {
        ...createDefaultProtoMechState({ id, tonnage: 5, chassisType }),
        hasMainGun: true,
        equipment: [
          {
            id: 'gauss',
            equipmentId: 'CLAPGaussRifle',
            name: 'CLAPGaussRifle',
            location: ProtoMechLocation.MAIN_GUN,
          },
        ],
      };
      const cached = {
        ...computeProtoMechBVFromState(state),
        explosivePenalty: 15,
        final: 123,
      };
      const key = `megamek-protomech-${id}`;
      const saved = JSON.stringify({
        state: { ...state, bvBreakdown: cached },
        version: 0,
      });
      localStorage.setItem(key, saved);
      const store = hydrateOrCreateProtoMech(id, { tonnage: 5 });
      expect(localStorage.getItem(key)).toBe(saved);
      expect(store.getState().bvBreakdown).toEqual(cached);
      store.getState().setName('Preserved');
      expect(store.getState().bvBreakdown).toEqual(cached);
      store.getState().recomputeBV();
      expect(store.getState().bvBreakdown?.explosivePenalty).toBe(0);
      expect(store.getState().bvBreakdown).toEqual(
        computeProtoMechBVFromState(store.getState()),
      );
      expect(store.getState().equipment).toEqual(state.equipment);
      expect(JSON.parse(localStorage.getItem(key)!).state.bvBreakdown).toEqual(
        store.getState().bvBreakdown,
      );
    });
  },
);
