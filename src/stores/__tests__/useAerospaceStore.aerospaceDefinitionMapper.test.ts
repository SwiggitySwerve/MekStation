/**
 * Aerospace definition to AerospaceState (UL-12a).
 *
 * Fixtures are the repo converter's output for five pinned mm-data sources
 * (50f7efef0c9f775b0258f8283525ed4f906e1985). Their structuralIntegrity is
 * the pinned MegaMek value (48fcb2f64a1b3f2d575707ce5653dad64927b587):
 * - Aero.java:804-808: ASF and ConvFighter SI = max(floor(t / 10), safe thrust)
 * - FixedWingSupport.java:135-138: FixedWingSupport SI = safe thrust
 */

import { mapped } from '@/services/units/unitLoaderService/__tests__/aerospaceDefinitionMapper.test-helpers';
import { createAerospaceStore } from '@/stores/useAerospaceStore';

describe('aerospace store SI follows the shared owner', () => {
  it('opens a mapped state in the existing store and re-derives SI on edits', async () => {
    const store = createAerospaceStore(await mapped('thrush-maximilianc-1247'));
    expect(store.getState().structuralIntegrity).toBe(15);
    store.getState().setSafeThrust(9);
    // 25 t: max(floor(2.5), 9) = 9
    expect(store.getState().structuralIntegrity).toBe(9);
    store.getState().setTonnage(100);
    // max(10, 9) = 10; ceil would also be 10, so check a floor case next.
    expect(store.getState().structuralIntegrity).toBe(10);
    store.getState().setTonnage(95);
    // max(floor(9.5), 9) = 9; ceil would give 10.
    expect(store.getState().structuralIntegrity).toBe(9);
    store.getState().setEngineRating(95 * 4);
    // Aero.java:1861-1874: ASF safe thrust = floor(380 / 95) + 2 = 6; SI = max(9, 6) = 9
    expect(store.getState().safeThrust).toBe(6);
    expect(store.getState().maxThrust).toBe(9);
    expect(store.getState().structuralIntegrity).toBe(9);
    store.getState().setEngineRating(95 * 2);
    // Aero.java:1861-1874: ASF safe thrust = floor(190 / 95) + 2 = 4; SI = max(9, 4) = 9
    expect(store.getState().safeThrust).toBe(4);
    expect(store.getState().structuralIntegrity).toBe(9);
  });

  it('keeps FixedWingSupport SI at safe thrust through edits', async () => {
    const store = createAerospaceStore(await mapped('vendetta-medium-fighter'));
    store.getState().setTonnage(80);
    expect(store.getState().structuralIntegrity).toBe(5);
    store.getState().setSafeThrust(3);
    expect(store.getState().structuralIntegrity).toBe(3);
  });
});
