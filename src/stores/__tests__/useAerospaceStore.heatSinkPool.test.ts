/**
 * heatSinkPool is the aerospace heat capacity, saved in the editor record.
 * Pinned MegaMek derives it from the sink count and type
 * (Aero.java:1669 at 48fcb2f64: `getActiveSinks() * (getHeatType() + 1)`),
 * so the heat-sink setters must keep it in step.
 */

import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import {
  clearAllAerospaceStores,
  createAerospaceFromFullState,
  createAndRegisterAerospace,
  duplicateAerospace,
  hydrateOrCreateAerospace,
} from '@/stores/aerospaceStoreRegistry';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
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

describe('aerospace stores built without a setter', () => {
  beforeEach(() => {
    clearAllAerospaceStores();
    localStorage.clear();
  });
  afterEach(() => clearAllAerospaceStores());

  // 16 double heat sinks dissipate 32; 7 t of fusion fuel is 560 points.
  function editedFighter() {
    const store = createAndRegisterAerospace({
      name: 'Pool Draft',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    });
    store.getState().setHeatSinks(16);
    store.getState().setDoubleHeatSinks(true);
    store.getState().setFuelTons(7);
    return store;
  }

  it('reopens a draft with the pool and fuel points of its saved sinks and fuel', () => {
    const id = editedFighter().getState().id;
    // Drop the live store; the draft saved by persist stays in storage.
    clearAllAerospaceStores();

    const reopened = hydrateOrCreateAerospace(id, {
      name: 'Fallback',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    }).getState();

    expect(reopened.heatSinks).toBe(16);
    expect(reopened.fuelTons).toBe(7);
    expect(reopened.heatSinkPool).toBe(32);
    expect(reopened.fuelPoints).toBe(560);
  });

  it('duplicates with the pool of the copied sinks', () => {
    const source = editedFighter();

    const copy = duplicateAerospace(source.getState().id)?.getState();

    expect(copy?.heatSinks).toBe(16);
    expect(copy?.doubleHeatSinks).toBe(true);
    expect(copy?.heatSinkPool).toBe(32);
  });

  it('heals the stale pool an older save carries when the library loads it', () => {
    const source = editedFighter();
    // Saves written before the setters kept the pool carry the default 10.
    source.setState({ heatSinkPool: 10 });
    const state = source.getState();
    const saved = serializeCustomAerospaceState(state, {
      id: state.id,
      chassis: 'Pool',
      variant: 'Old Save',
      era: Era.DARK_AGE,
    });
    expect(
      (saved.aerospaceEditor as { heatSinkPool: number }).heatSinkPool,
    ).toBe(10);
    const definition = UnitContract.parse(saved);
    if (!isDefinitionForFamily('aerospace', definition))
      throw new Error('Saved record is not an aerospace definition');
    clearAllAerospaceStores();

    const loaded = createAerospaceFromFullState(
      mapAerospaceDefinitionToState(definition),
    ).getState();

    expect(loaded.heatSinks).toBe(16);
    expect(loaded.heatSinkPool).toBe(32);
    expect(loaded.fuelPoints).toBe(560);
  });
});
