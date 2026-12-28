import { clearAllProtoMechStores } from '@/stores/protoMechStoreRegistry';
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
