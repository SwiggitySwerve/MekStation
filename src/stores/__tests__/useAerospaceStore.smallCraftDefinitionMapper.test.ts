/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587,
 * BLKSmallCraftFile.java:125-128: SI is the explicit structural_integrity tag.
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
