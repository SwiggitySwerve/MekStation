/**
 * Small craft definition to AerospaceState (UL-12b).
 *
 * Fixtures are the repo converter's output for three pinned mm-data sources
 * (50f7efef0c9f775b0258f8283525ed4f906e1985), fluff removed. MegaMek
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - BLKSmallCraftFile.java:125-128: SI is the explicit structural_integrity tag
 * - SmallCraft.java:77-78: the side locations are Aero's wing locations, named
 *   "Left Side" and "Right Side"
 * - SmallCraft.java:651-680: a rear-mounted side weapon fires into the aft-side arc
 * - SmallCraft.java:75-78: location 4 is the internal "Hull"
 */

import { mapped } from '@/services/units/unitLoaderService/__tests__/smallCraftDefinitionMapper.test-helpers';
import { createAerospaceStore } from '@/stores/useAerospaceStore';

describe('mapAerospaceDefinitionToState for small craft', () => {
  it('keeps the explicit SI through store edits', async () => {
    const store = createAerospaceStore(await mapped('aquarius-escort'));
    store.getState().setTonnage(150);
    store.getState().setSafeThrust(6);
    expect(store.getState().structuralIntegrity).toBe(8);
  });
});
