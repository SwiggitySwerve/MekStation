/**
 * heatSinkPool is the aerospace heat capacity, saved in the editor record.
 * Pinned MegaMek derives it from the sink count and type
 * (Aero.java:1669 at 48fcb2f64: `getActiveSinks() * (getHeatType() + 1)`),
 * so the heat-sink setters must keep it in step.
 */

import { createDefaultAerospaceState } from '@/stores/aerospaceState';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

function newStore() {
  return createAerospaceStore(
    createDefaultAerospaceState({
      id: 'heat-sink-pool',
      name: 'Pool Test',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    }),
  );
}

describe('aerospace heatSinkPool', () => {
  it('follows setHeatSinks and setDoubleHeatSinks', () => {
    const store = newStore();

    store.getState().setHeatSinks(14);
    expect(store.getState().heatSinkPool).toBe(14);

    store.getState().setDoubleHeatSinks(true);
    expect(store.getState().heatSinkPool).toBe(28);

    store.getState().setHeatSinks(12);
    expect(store.getState().heatSinkPool).toBe(24);

    store.getState().setDoubleHeatSinks(false);
    expect(store.getState().heatSinkPool).toBe(12);
  });

  it('saves the pool that matches the edited sinks', () => {
    const store = newStore();
    store.getState().setHeatSinks(16);
    store.getState().setDoubleHeatSinks(true);

    const state = store.getState();
    const saved = serializeCustomAerospaceState(state, {
      id: state.id,
      chassis: 'Pool',
      variant: 'Test',
      era: Era.DARK_AGE,
    });

    expect(saved.heatSinks).toEqual({ type: 'DOUBLE', count: 16 });
    expect(
      (saved.aerospaceEditor as { heatSinkPool: number }).heatSinkPool,
    ).toBe(32);
  });
});
