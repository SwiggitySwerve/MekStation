import {
  clearAllProtoMechStores,
  hydrateOrCreateProtoMech,
} from '@/stores/protoMechStoreRegistry';
import { createProtoMechStore } from '@/stores/useProtoMechStore';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import {
  computeProtoMechBVFromState,
  createDefaultProtoMechState,
} from '@/unit-editor/protoMechState';

afterEach(() => clearAllProtoMechStores(true));

it('refreshes the real store through chassis, movement, jump and booster actions', () => {
  const store = createProtoMechStore(
    createDefaultProtoMechState({ id: 'defensive-factor', tonnage: 5 }),
  );
  store.getState().setWalkMP(4);
  expect(store.getState().bvBreakdown?.defensiveFactor).toBe(1.3);
  store.getState().setChassisType(ProtoChassis.GLIDER);
  expect(store.getState().bvBreakdown?.defensiveFactor).toBe(
    1.4000000000000001,
  );
  store.getState().setWalkMP(5);
  expect(store.getState().bvBreakdown?.defensiveFactor).toBe(1.5);
  store.getState().setMyomerBooster(true);
  expect(store.getState().bvBreakdown?.defensiveFactor).toBe(1.6);
  // A glider cannot jump and walks at least 3 (MovementView.java:265-268,267), so the
  // jump action is exercised on a biped: boosted walk 1 runs 2, jump 1 is within maxJumpMP.
  store.getState().setChassisType(ProtoChassis.BIPED);
  store.getState().setWalkMP(1);
  store.getState().setJumpMP(1);
  expect(store.getState().bvBreakdown?.defensiveFactor).toBe(
    1.2000000000000002,
  );
  expect(store.getState().bvBreakdown).toEqual(
    computeProtoMechBVFromState(store.getState()),
  );
});

it('preserves saved movement and cached BV until recomputation, then persists the corrected factors', () => {
  const id = '11111111-2222-4333-8444-666666666666';
  const initial = {
    ...createDefaultProtoMechState({
      id,
      tonnage: 5,
      chassisType: ProtoChassis.GLIDER,
    }),
    walkMP: 5,
    cruiseMP: 5,
    flankMP: 6,
    hasMyomerBooster: true,
  };
  const cached = {
    ...computeProtoMechBVFromState(initial),
    defensiveFactor: 1.2,
    speedFactor: 1,
    final: 123,
  };
  const key = `megamek-protomech-${id}`;
  const saved = JSON.stringify({
    state: { ...initial, bvBreakdown: cached },
    version: 0,
  });
  localStorage.setItem(key, saved);
  const store = hydrateOrCreateProtoMech(id, { tonnage: 5 });
  expect(localStorage.getItem(key)).toBe(saved);
  expect(store.getState().bvBreakdown).toEqual(cached);
  store.getState().setName('Retained');
  expect(store.getState().bvBreakdown).toEqual(cached);
  store.getState().recomputeBV();
  expect(store.getState().bvBreakdown?.defensiveFactor).toBe(
    1.4000000000000001,
  );
  expect(store.getState().bvBreakdown?.speedFactor).toBe(1.12);
  expect(store.getState()).toMatchObject({
    walkMP: 5,
    cruiseMP: 5,
    flankMP: 6,
    hasMyomerBooster: true,
  });
  const reloaded = JSON.parse(localStorage.getItem(key)!);
  expect(reloaded.state.bvBreakdown.defensiveFactor).toBe(1.4000000000000001);
});
