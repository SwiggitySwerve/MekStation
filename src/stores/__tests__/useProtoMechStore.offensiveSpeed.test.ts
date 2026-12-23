import {
  clearAllProtoMechStores,
  hydrateOrCreateProtoMech,
} from '@/stores/protoMechStoreRegistry';
import { createProtoMechStore } from '@/stores/useProtoMechStore';
import {
  computeProtoMechBVFromState,
  createDefaultProtoMechState,
} from '@/unit-editor/protoMechState';

afterEach(() => clearAllProtoMechStores(true));

it('updates the store component when Run changes through movement and booster actions', () => {
  const store = createProtoMechStore(
    createDefaultProtoMechState({ id: 'offensive-speed', tonnage: 5 }),
  );
  store.getState().setWalkMP(5);
  expect(store.getState().flankMP).toBe(8);
  expect(store.getState().bvBreakdown?.speedFactor).toBe(1.37);
  store.getState().setMyomerBooster(true);
  expect(store.getState().flankMP).toBe(10);
  expect(store.getState().bvBreakdown?.speedFactor).toBe(1.63);
  store.getState().setJumpMP(5);
  expect(store.getState().bvBreakdown).toEqual(
    computeProtoMechBVFromState(store.getState()),
  );
});

it('preserves saved movement and cached BV until an explicit recomputation', () => {
  const id = '11111111-2222-4333-8444-555555555555';
  const initial = {
    ...createDefaultProtoMechState({ id, tonnage: 5 }),
    walkMP: 5,
    cruiseMP: 5,
    flankMP: 6,
    hasMyomerBooster: true,
  };
  const legacy = {
    ...computeProtoMechBVFromState(initial),
    speedFactor: 1,
    final: 123,
  };
  const key = `megamek-protomech-${id}`;
  const saved = JSON.stringify({
    state: { ...initial, bvBreakdown: legacy },
    version: 0,
  });
  localStorage.setItem(key, saved);
  const store = hydrateOrCreateProtoMech(id, { tonnage: 5 });
  expect(localStorage.getItem(key)).toBe(saved);
  expect(store.getState().bvBreakdown).toEqual(legacy);
  store.getState().setName('Renamed');
  expect(store.getState().bvBreakdown).toEqual(legacy);
  store.getState().recomputeBV();
  expect(store.getState().bvBreakdown?.speedFactor).toBe(1.12);
  expect(store.getState()).toMatchObject({
    walkMP: 5,
    cruiseMP: 5,
    flankMP: 6,
    hasMyomerBooster: true,
  });
});
