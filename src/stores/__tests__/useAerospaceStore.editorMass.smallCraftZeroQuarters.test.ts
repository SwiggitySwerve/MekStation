/**
 * Small Craft quarters mass after a crew edit on a sourceOnly state. The pinned references
 * are on the engine's `editorMass.smallCraftZeroQuarters.test.ts`.
 */

import { loadMapAndRoundTripCatalogAerospace } from '@/utils/construction/aerospace/__tests__/editorMass.smallCraftZeroQuarters.test-helpers';
import { makeSmallCraftCrew } from '@/utils/construction/aerospace/crewCalculations';
import {
  computeAerospaceEditorMass,
  type AerospaceEditorSourceOnlyFacts,
} from '@/utils/construction/aerospace/editorMass';

describe('Small Craft zero-quarters editor mass parity', () => {
  it('keeps edited crew honestly incomplete on baseline-tracked 5t sourceOnly states', async () => {
    // 5t Escape Pod with sourceOnly baselineCrew: exact when unedited, incomplete after crew edit.
    const { mapped: escapePod } = await loadMapAndRoundTripCatalogAerospace(
      'Escape Pod.json',
      'escape-pod-sourceonly',
    );
    const sourceOnly: AerospaceEditorSourceOnlyFacts = {
      transporters: escapePod.transporters,
      baselineCrew: { crew: 1, passengers: 0, marines: 0 },
      baselineBayCount: escapePod.bays?.length ?? 0,
    };

    const uneditedViaSourceOnly = computeAerospaceEditorMass(
      { ...escapePod, transporters: undefined },
      { sourceOnly },
    );
    expect(uneditedViaSourceOnly.available).toBe(true);
    if (uneditedViaSourceOnly.available) {
      expect(uneditedViaSourceOnly.terms.getWeightQuarters).toBe(0);
      expect(uneditedViaSourceOnly.exact).toBe(2.98);
    }

    const editedCrewWithBaseline = computeAerospaceEditorMass(
      { ...escapePod, crew: makeSmallCraftCrew(2, 0, 0) },
      { sourceOnly },
    );
    expect(editedCrewWithBaseline.available).toBe(false);
    if (!editedCrewWithBaseline.available) {
      expect(editedCrewWithBaseline.status).toBe('incomplete');
      expect(editedCrewWithBaseline.gaps.map((g) => g.code)).toContain(
        'missing-small-craft-quarters',
      );
      expect(editedCrewWithBaseline.terms?.getWeightQuarters).toBeUndefined();
    }
  });
});
