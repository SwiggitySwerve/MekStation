/**
 * Regression & parity proof for emergency-scale Small Craft (`<= 25 t`) with
 * zero quarters lines in `<transporters>` across load -> map -> serialize ->
 * JSON -> reopen, while keeping absent source, malformed bays, and edited crew
 * decisions honestly unavailable.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `TestSmallCraft.java:69,340-342,775-778,837-855`
 * - `TestAero.java:1166-1174` (`getWeightQuarters()`)
 * - `BLKSmallCraftFile.java:77-100,195`, `BLKFile.java:1547-1743`
 *
 * Pinned MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 * - `AeroUtil.java:314-345,361-366` (`removeQuarters` for `<= 25 t`)
 * - `LACrewView.java:240-244`
 */

import fs from 'node:fs';
import path from 'node:path';

import type { AerospaceState } from '@/unit-editor/aerospaceState';

import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { loadUnitDefinition } from '@/services/units/unitLoaderService/loadUnitDefinition';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { BayType } from '@/types/unit/CapitalShipInterfaces';
import {
  getSaveEra,
  serializeCustomAerospaceState,
} from '@/utils/serialization/CustomUnitSerializer';

import { makeSmallCraftCrew } from '../crewCalculations';
import {
  computeAerospaceEditorMass,
  type AerospaceEditorSourceOnlyFacts,
} from '../editorMass';
import { mapAerospaceTransporterBays } from '../editorMassMappings';

async function loadMapAndRoundTripCatalogAerospace(
  fileName: string,
  unitId: string,
): Promise<{
  mapped: AerospaceState;
  reopened: AerospaceState;
  savedJson: Record<string, unknown>;
}> {
  const raw = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/aerospace', fileName),
      'utf8',
    ),
  ) as Record<string, unknown>;

  const canonical = await loadUnitDefinition(
    { read: async () => raw },
    { source: 'canonical', id: unitId, family: 'aerospace' },
  );
  if (
    !canonical.success ||
    !isDefinitionForFamily('aerospace', canonical.definition)
  ) {
    throw new Error(`Failed canonical aerospace load for ${fileName}`);
  }

  const mapped = mapAerospaceDefinitionToState(canonical.definition, {
    id: `mapped-${unitId}`,
    createdAt: 1700000000000,
  });

  const saved = serializeCustomAerospaceState(mapped, {
    id: `custom-${unitId}`,
    chassis: mapped.chassis,
    variant: mapped.model,
    era: getSaveEra(mapped.year, undefined),
  });
  const savedJson = JSON.parse(JSON.stringify(saved)) as Record<
    string,
    unknown
  >;

  const reopenedLoad = await loadUnitDefinition(
    { read: async () => savedJson },
    { source: 'custom', id: `custom-${unitId}`, family: 'aerospace' },
  );
  if (
    !reopenedLoad.success ||
    !isDefinitionForFamily('aerospace', reopenedLoad.definition)
  ) {
    throw new Error(`Failed custom aerospace reopen for ${fileName}`);
  }

  const reopened = mapAerospaceDefinitionToState(reopenedLoad.definition, {
    id: `reopened-${unitId}`,
    createdAt: 1700000000000,
  });

  return { mapped, reopened, savedJson };
}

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
  it('computes exact pinned-Java terms on Escape Pod through load -> map -> serialize -> JSON -> reopen', async () => {
    const { mapped, reopened } = await loadMapAndRoundTripCatalogAerospace(
      'Escape Pod.json',
      'escape-pod',
    );

    expect(mapped.transporters).toEqual(['cargobay:0.48:0:1::-1:0']);
    expect(reopened.transporters).toEqual(mapped.transporters);
    expect(reopened.bays).toEqual(mapped.bays);

    const expectedTerms = {
      getWeightStructure: 0.5,
      getWeightEngine: 1.5,
      getWeightControls: 0.5,
      getWeightFuel: 0,
      getWeightHeatSinks: 0,
      getWeightArmor: 0,
      getWeightMisc: 0,
      getWeightMiscEquip: 0,
      getWeightWeapon: 0,
      getWeightAmmo: 0,
      getWeightCarryingSpace: 0.48,
      getWeightQuarters: 0,
    };

    for (const candidate of [mapped, reopened]) {
      const result = computeAerospaceEditorMass(candidate);
      expect(result.available).toBe(true);
      if (!result.available) continue;

      expect(result.status).toBe('available');
      expect(result.verifier).toBe('TestSmallCraft');
      expect(result.terms).toEqual(expectedTerms);
      expect(result.exact).toBe(2.98);
      expect(result.used).toBe(2.98);
      expect(result.remaining).toBe(2.02);
    }
  });

  it('computes exact pinned-Java terms on Life Boat through load -> map -> serialize -> JSON -> reopen', async () => {
    const { mapped, reopened } = await loadMapAndRoundTripCatalogAerospace(
      'Life Boat.json',
      'life-boat',
    );

    expect(mapped.transporters).toEqual(['cargobay:1.85:0:1::-1:0']);
    expect(reopened.transporters).toEqual(mapped.transporters);
    expect(reopened.bays).toEqual(mapped.bays);

    const expectedTerms = {
      getWeightStructure: 0.5,
      getWeightEngine: 0,
      getWeightControls: 0.5,
      getWeightFuel: 0,
      getWeightHeatSinks: 0,
      getWeightArmor: 0,
      getWeightMisc: 0,
      getWeightMiscEquip: 0,
      getWeightWeapon: 0,
      getWeightAmmo: 0,
      getWeightCarryingSpace: 1.85,
      getWeightQuarters: 0,
    };

    for (const candidate of [mapped, reopened]) {
      const result = computeAerospaceEditorMass(candidate);
      expect(result.available).toBe(true);
      if (!result.available) continue;

      expect(result.status).toBe('available');
      expect(result.verifier).toBe('TestSmallCraft');
      expect(result.terms).toEqual(expectedTerms);
      expect(result.exact).toBe(2.85);
      expect(result.used).toBe(2.85);
      expect(result.remaining).toBe(2.15);
    }
  });

  it('enforces the exact 25t threshold (TestSmallCraft.java:69,340-342) and still weighs explicit quarters on <=25t craft', async () => {
    const { mapped: escapePod } = await loadMapAndRoundTripCatalogAerospace(
      'Escape Pod.json',
      'escape-pod-threshold',
    );

    const atThreshold = computeAerospaceEditorMass({
      ...escapePod,
      tonnage: 25,
    });
    expect(atThreshold.available).toBe(true);
    if (atThreshold.available) {
      expect(atThreshold.terms.getWeightQuarters).toBe(0);
    }

    for (const aboveTonnage of [25.5, 30, 100]) {
      const above = computeAerospaceEditorMass({
        ...escapePod,
        tonnage: aboveTonnage,
      });
      expect(above.available).toBe(false);
      if (!above.available) {
        expect(above.status).toBe('incomplete');
        expect(above.gaps.map((g) => g.code)).toContain(
          'missing-small-craft-quarters',
        );
        expect(above.terms?.getWeightQuarters).toBeUndefined();
      }
    }

    for (const invalidTonnage of [0, -5, Number.NaN]) {
      const invalid = computeAerospaceEditorMass({
        ...escapePod,
        tonnage: invalidTonnage,
      });
      expect(invalid.available).toBe(false);
      if (!invalid.available) {
        expect(invalid.gaps.map((g) => g.code)).toContain(
          'missing-small-craft-quarters',
        );
      }
    }

    // Explicit quarters on a <=25t craft must still be weighed (TestAero.java:1166-1174).
    const withExplicitQuarters = computeAerospaceEditorMass({
      ...escapePod,
      tonnage: 25,
      transporters: ['cargobay:0.48:0:1::-1:0', 'crewquarters:7.0:0:-1::-1:0'],
    });
    expect(withExplicitQuarters.available).toBe(true);
    if (withExplicitQuarters.available) {
      expect(withExplicitQuarters.terms.getWeightQuarters).toBe(7);
      expect(withExplicitQuarters.terms.getWeightCarryingSpace).toBe(0.48);
    }
  });

  it('keeps absent source transporters honest on 5t Small Craft without broadening fallback', async () => {
    const { mapped: escapePod } = await loadMapAndRoundTripCatalogAerospace(
      'Escape Pod.json',
      'escape-pod-absent',
    );

    const missingSource = computeAerospaceEditorMass({
      ...escapePod,
      transporters: undefined,
    });
    expect(missingSource.available).toBe(false);
    if (!missingSource.available) {
      expect(missingSource.status).toBe('incomplete');
      expect(missingSource.gaps.map((g) => g.code)).toEqual(
        expect.arrayContaining([
          'lossy-transport-bays',
          'missing-small-craft-quarters',
        ]),
      );
      expect(missingSource.terms?.getWeightQuarters).toBeUndefined();
      expect(missingSource.terms?.getWeightCarryingSpace).toBeUndefined();
      expect(missingSource.terms?.getWeightStructure).toBe(0.5);
      expect(missingSource.terms?.getWeightEngine).toBe(1.5);
      expect(missingSource.terms?.getWeightControls).toBe(0.5);
    }

    // Bayless 5t craft: undefined transporters stays incomplete; explicit empty [] is exact 0t.
    const baylessAbsent = computeAerospaceEditorMass({
      ...escapePod,
      bays: [],
      transporters: undefined,
    });
    expect(baylessAbsent.available).toBe(false);
    if (!baylessAbsent.available) {
      expect(baylessAbsent.gaps.map((g) => g.code)).toContain(
        'missing-small-craft-quarters',
      );
    }

    const baylessExplicitEmpty = computeAerospaceEditorMass({
      ...escapePod,
      bays: [],
      transporters: [],
    });
    expect(baylessExplicitEmpty.available).toBe(true);
    if (baylessExplicitEmpty.available) {
      expect(baylessExplicitEmpty.terms.getWeightQuarters).toBe(0);
      expect(baylessExplicitEmpty.terms.getWeightCarryingSpace).toBe(0);
      expect(baylessExplicitEmpty.exact).toBe(2.5);
    }
  });

  it('keeps malformed bays, malformed quarters, and edited bays honest on 5t Small Craft', async () => {
    const { mapped: escapePod } = await loadMapAndRoundTripCatalogAerospace(
      'Escape Pod.json',
      'escape-pod-malformed',
    );

    const malformedCargoLines = ['cargobay:notanumber:0:1::-1:0'];
    const malformedCargo = computeAerospaceEditorMass({
      ...escapePod,
      transporters: malformedCargoLines,
      bays: mapAerospaceTransporterBays(malformedCargoLines),
    });
    expect(malformedCargo.available).toBe(false);
    if (!malformedCargo.available) {
      expect(malformedCargo.status).toBe('unsupported');
      expect(malformedCargo.unresolved).toContain(
        'cargobay:notanumber:0:1::-1:0',
      );
      expect(malformedCargo.terms?.getWeightCarryingSpace).toBeUndefined();
    }

    const unknownBayLines = ['cargobay:0.48:0:1::-1:0', 'bogusbay:1:0'];
    const unknownBay = computeAerospaceEditorMass({
      ...escapePod,
      transporters: unknownBayLines,
      bays: mapAerospaceTransporterBays(unknownBayLines),
    });
    expect(unknownBay.available).toBe(false);
    if (!unknownBay.available) {
      expect(unknownBay.status).toBe('unsupported');
      expect(unknownBay.unresolved).toContain('bogusbay:1:0');
    }

    const malformedQuarters = computeAerospaceEditorMass({
      ...escapePod,
      transporters: ['cargobay:0.48:0:1::-1:0', 'crewquarters:bad:0'],
    });
    expect(malformedQuarters.available).toBe(false);
    if (!malformedQuarters.available) {
      expect(malformedQuarters.status).toBe('unsupported');
      expect(malformedQuarters.unresolved).toContain('crewquarters:bad:0');
    }

    const editedBay = computeAerospaceEditorMass({
      ...escapePod,
      bays: [{ type: BayType.CARGO, capacity: 1.0, doors: 0, bayNumber: 1 }],
    });
    expect(editedBay.available).toBe(false);
    if (!editedBay.available) {
      expect(editedBay.status).toBe('incomplete');
      expect(editedBay.gaps.map((g) => g.code)).toEqual([
        'lossy-transport-bays',
      ]);
      expect(editedBay.terms?.getWeightCarryingSpace).toBeUndefined();
      expect(editedBay.terms?.getWeightQuarters).toBe(0);
    }
  });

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
