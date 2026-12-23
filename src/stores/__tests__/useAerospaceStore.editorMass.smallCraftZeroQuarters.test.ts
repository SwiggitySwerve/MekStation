/**
 * Small Craft quarters mass after a live store crew edit. The pinned references
 * are on the engine's `editorMass.smallCraftZeroQuarters.test.ts`.
 */

import type { AerospaceState } from '@/unit-editor/aerospaceState';

import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { loadUnitDefinition } from '@/services/units/unitLoaderService/loadUnitDefinition';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { loadMapAndRoundTripCatalogAerospace } from '@/utils/construction/aerospace/__tests__/editorMass.smallCraftZeroQuarters.test-helpers';
import { makeSmallCraftCrew } from '@/utils/construction/aerospace/crewCalculations';
import {
  computeAerospaceEditorMass,
  type AerospaceEditorSourceOnlyFacts,
} from '@/utils/construction/aerospace/editorMass';
import {
  getSaveEra,
  serializeCustomAerospaceState,
} from '@/utils/serialization/CustomUnitSerializer';

async function roundTripAerospaceState(
  state: AerospaceState,
  customId: string,
): Promise<AerospaceState> {
  const saved = serializeCustomAerospaceState(state, {
    id: customId,
    chassis: state.chassis,
    variant: state.model,
    era: getSaveEra(state.year, undefined),
  });
  const savedJson = JSON.parse(JSON.stringify(saved)) as Record<
    string,
    unknown
  >;
  const reopenedLoad = await loadUnitDefinition(
    { read: async () => savedJson },
    { source: 'custom', id: customId, family: 'aerospace' },
  );
  if (
    !reopenedLoad.success ||
    !isDefinitionForFamily('aerospace', reopenedLoad.definition)
  ) {
    throw new Error(`Failed custom aerospace reopen for ${customId}`);
  }
  return mapAerospaceDefinitionToState(reopenedLoad.definition, {
    id: `reopened-${customId}`,
    createdAt: 1700000000000,
  });
}

describe('Small Craft zero-quarters live editor mass parity', () => {
  it('keeps edited crew honestly incomplete on >25t Small Craft and baseline-tracked 5t sourceOnly states', async () => {
    const { mapped: astrolux } = await loadMapAndRoundTripCatalogAerospace(
      "'Astrolux' Staryacht LC-100.json",
      'astrolux-staryacht-lc-100',
    );
    const astroluxStore = createAerospaceStore(astrolux);
    astroluxStore.getState().setCrew(makeSmallCraftCrew(5, 2, 0));
    const editedAstrolux = astroluxStore.getState();

    // setCrew strips quarters lines while keeping cargobay in state.transporters.
    expect(editedAstrolux.transporters).toBeDefined();
    expect(editedAstrolux.transporters!.length).toBeGreaterThan(0);

    const reopenedEditedAstrolux = await roundTripAerospaceState(
      editedAstrolux,
      'custom-astrolux-edited-crew',
    );
    for (const candidate of [editedAstrolux, reopenedEditedAstrolux]) {
      const mass = computeAerospaceEditorMass(candidate);
      expect(mass.available).toBe(false);
      if (!mass.available) {
        expect(mass.status).toBe('incomplete');
        expect(mass.gaps.map((g) => g.code)).toContain(
          'missing-small-craft-quarters',
        );
        expect(mass.terms?.getWeightQuarters).toBeUndefined();
      }
    }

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
