import {
  parser,
  handler,
  mount,
  state,
  assertRejected,
  assertReloads,
} from '@/services/conversion/__tests__/BlkExportService.protoMech-booster.test-helpers';
import { createProtoMechStore } from '@/stores/useProtoMechStore';

describe('ProtoMek booster export integrity', () => {
  beforeEach(() => localStorage.clear());

  it('retains and removes the edited magnetic clamps across native export and reload', () => {
    const store = createProtoMechStore(state());
    for (const enabled of [true, false]) {
      store.getState().setMagneticClamps(enabled);
      const parsed = parser.parse(assertReloads(store.getState()));
      if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
      const loaded = handler.parse(parsed.data.document);
      if (!loaded.success) throw new Error(loaded.error.errors.join('; '));
      expect(loaded.data.unit.hasMagneticClamps).toBe(enabled);
    }
  });

  it('synchronizes the booster and still rejects mismatched legacy flags', () => {
    const store = createProtoMechStore(state());
    store.getState().setWalkMP(5);
    store.getState().setMyomerBooster(true);
    expect(store.getState().flankMP).toBe(10);
    assertReloads(store.getState());
    assertRejected(
      { ...store.getState(), equipment: [] },
      /booster.*equipment/i,
    );
    const mounted = store.getState().equipment;
    store.getState().setMyomerBooster(false);
    expect(store.getState().flankMP).toBe(8);
    assertReloads(store.getState());
    assertRejected(
      { ...store.getState(), equipment: mounted },
      /booster.*equipment/i,
    );
  });

  it('removes a pre-existing booster when the store disables it', () => {
    const store = createProtoMechStore(
      state({ hasMyomerBooster: true, equipment: [mount('CLMyomerBooster')] }),
    );
    store.getState().setWalkMP(5);
    assertReloads(store.getState());
    store.getState().setMyomerBooster(false);
    expect(store.getState().flankMP).toBe(8);
    expect(store.getState().equipment).toEqual([]);
    assertReloads(store.getState());
  });
});
