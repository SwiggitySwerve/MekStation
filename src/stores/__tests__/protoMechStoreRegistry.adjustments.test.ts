import {
  clearAllProtoMechStores,
  hydrateOrCreateProtoMech,
} from '@/stores/protoMechStoreRegistry';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import {
  computeProtoMechBVFromState,
  createDefaultProtoMechState,
} from '@/unit-editor/protoMechState';

afterEach(() => clearAllProtoMechStores(true));

it.each(Object.values(ProtoChassis))(
  'preserves a saved %s cache until explicit recomputation',
  (chassisType) => {
    const id = '11111111-2222-4333-8444-777777777777';
    const state = {
      ...createDefaultProtoMechState({ id, tonnage: 5, chassisType }),
      walkMP: 5,
      cruiseMP: 5,
      flankMP: 6,
    };
    const cached = {
      ...computeProtoMechBVFromState(state),
      physicalWeaponBV: 5,
      chassisMultiplier: 0.9,
      pilotMultiplier: 1.38,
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
    store.getState().setName('Retained');
    expect(store.getState().bvBreakdown).toEqual(cached);
    store.getState().recomputeBV();
    expect(store.getState().bvBreakdown).toMatchObject({
      physicalWeaponBV: 0,
      offensiveBV: 0,
      chassisMultiplier: 1,
      pilotMultiplier: 1,
    });
    expect(store.getState().bvBreakdown).toEqual(
      computeProtoMechBVFromState(store.getState()),
    );
    expect(store.getState()).toMatchObject({
      walkMP: 5,
      cruiseMP: 5,
      flankMP: 6,
    });
    expect(JSON.parse(localStorage.getItem(key)!).state.bvBreakdown).toEqual(
      store.getState().bvBreakdown,
    );
  },
);
