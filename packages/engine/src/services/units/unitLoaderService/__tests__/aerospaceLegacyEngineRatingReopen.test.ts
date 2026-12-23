/**
 * Pre-Phase-2 Aerospace Editor Snapshot Reopen — Stale `engineRating` Healing
 *
 * Verifies that reopening saved aerospace contracts carrying pre-Phase-2
 * `aerospaceEditor.engineRating` values (written under the old `tonnage * safeThrust`
 * formula or stale SmallCraft/FWS/primitive values) re-derives `engineRating`
 * from current edited inputs through the single owner `aerospaceEngineRatingForDesign`,
 * while preserving valid hand edits, explicit zeros, unavailable figures, and metadata.
 *
 * Independent of `docs/data/examples/*.json`: constructs representative pre-Phase-2
 * snapshots directly from canonical catalog units.
 *
 * Pinned authority (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `megamek/src/megamek/common/loaders/BLKAeroSpaceFighterFile.java:124-145`
 *   - `megamek/src/megamek/common/loaders/BLKConvFighterFile.java:115-122`
 *   - `megamek/src/megamek/common/loaders/BLKFixedWingSupportFile.java:95-106`
 *   - `megamek/src/megamek/common/loaders/BLKSmallCraftFile.java:147-152`
 *   - `megamek/src/megamek/common/equipment/Engine.java:601-604`
 *   - `megamek/src/megamek/common/units/SmallCraft.java:128-130`
 *   - `megamek/src/megamek/common/verifier/TestAero.java:369-388`
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `megameklab/src/megameklab/ui/fighterAero/ASStructureTab.java:253-268`
 */

import fs from 'node:fs';
import path from 'node:path';

import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import {
  AerospaceCockpitType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { BayType } from '@/types/unit/CapitalShipInterfaces';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';
import {
  getEditorSaveEra,
  serializeCustomAerospaceState,
} from '@/utils/serialization/CustomUnitSerializer';

import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '../aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '../definitionTypes';

const AERO_DIR = 'public/data/units/aerospace';

function loadCatalogAerospace(filename: string): AerospaceDefinition {
  const parsed = UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(AERO_DIR, filename), 'utf8')),
  );
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`${filename} is not an aerospace definition`);
  }
  return parsed;
}

/**
 * Build a representative pre-Phase-2 saved aerospace contract with an explicit
 * stale `aerospaceEditor.engineRating` and optional contract/editor overrides.
 */
function makePrePhase2SavedAerospace(
  filename: string,
  options: {
    readonly staleEngineRating: number;
    readonly contractOverrides?: Record<string, unknown>;
    readonly editorOverrides?: Record<string, unknown>;
  },
): AerospaceDefinition {
  const baseState = mapAerospaceDefinitionToState(
    loadCatalogAerospace(filename),
  );
  const saved = serializeCustomAerospaceState(baseState, {
    id: `legacy-${baseState.id}`,
    chassis: baseState.chassis,
    variant: baseState.model,
    era: getEditorSaveEra(baseState),
  });
  const raw = JSON.parse(JSON.stringify(saved)) as Record<string, unknown>;
  const rawEditor = raw.aerospaceEditor as Record<string, unknown>;
  const mutated = {
    ...raw,
    ...(options.contractOverrides ?? {}),
    aerospaceEditor: {
      ...rawEditor,
      engineRating: options.staleEngineRating,
      ...(options.editorOverrides ?? {}),
    },
  };
  const parsed = UnitContract.parse(mutated);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Mutated ${filename} is not an aerospace definition`);
  }
  return parsed;
}

describe('pre-Phase-2 aerospace editor snapshot reopen — engineRating healing', () => {
  it('heals stale ASF engineRating (90t * 5T = 450 -> (5 - 2) * 90 = 270) and matches live mass owner', () => {
    // Chippewa CHP-W5: 90t ASF, safeThrust 5, standard cockpit (BLKAeroSpaceFighterFile.java:133)
    const legacy = makePrePhase2SavedAerospace('Chippewa CHP-W5.json', {
      staleEngineRating: 450,
    });

    const reopened = mapAerospaceDefinitionToState(legacy);
    expect(reopened.safeThrust).toBe(5);
    expect(reopened.engineRating).toBe(270);
    expect(reopened.equipment).toHaveLength(16);

    const mass = computeAerospaceEditorMass(reopened);
    expect(mass.available).toBe(true);
    if (mass.available) {
      expect(mass.terms.getWeightEngine).toBe(14.5);
      expect(mass.used).toBe(90);
      expect(mass.remaining).toBe(0);
    }

    // Re-saving persists healed 270 and round-trips idempotently
    const resaved = serializeCustomAerospaceState(reopened, {
      id: 'legacy-chippewa-resaved',
      chassis: reopened.chassis,
      variant: reopened.model,
      era: getEditorSaveEra(reopened),
    });
    expect(resaved.aerospaceEditor.engineRating).toBe(270);
    if (!isDefinitionForFamily('aerospace', resaved))
      throw new Error('Resaved definition has the wrong family');
    expect(mapAerospaceDefinitionToState(resaved).engineRating).toBe(270);
  });

  it('recomputes engineRating from current edited inputs (thrust/tonnage/cockpit) while preserving hand edits and metadata', () => {
    const legacyEdited = makePrePhase2SavedAerospace('Chippewa CHP-W5.json', {
      staleEngineRating: 540, // pre-Phase-2 90 * 6
      contractOverrides: {
        movement: { safeThrust: 6, maxThrust: 9 },
        era: Era.DARK_AGE,
        omniPodHeatSinks: 3,
      },
      editorOverrides: {
        armorTonnage: 11.5,
        fuelTons: 8.5,
        hasReinforcedCockpit: true,
        hasEjectionSeat: false,
      },
    });

    const reopened = mapAerospaceDefinitionToState(legacyEdited);
    // (6 - 2) * 90 = 360 from current edited safeThrust=6, not stock 5 (270) or stale 540
    expect(reopened.safeThrust).toBe(6);
    expect(reopened.engineRating).toBe(360);
    // Valid hand edits and metadata remain untouched
    expect(reopened.armorTonnage).toBe(11.5);
    expect(reopened.fuelTons).toBe(8.5);
    expect(reopened.hasReinforcedCockpit).toBe(true);
    expect(reopened.hasEjectionSeat).toBe(false);
    expect(reopened.omniPodHeatSinks).toBe(3);
    expect(getEditorSaveEra(reopened)).toBe(Era.DARK_AGE);
  });

  it('heals stale Primitive ASF engineRating using 1.2x ceil-5 rule (BLKAeroSpaceFighterFile.java:134-141)', () => {
    // Centurion CNT-1A: 30t Primitive ASF, safeThrust 8 -> (8-2)*30 = 180 -> 216 -> ceil5 = 220
    const legacy = makePrePhase2SavedAerospace('Centurion CNT-1A.json', {
      staleEngineRating: 240, // old 30 * 8
    });

    const reopened = mapAerospaceDefinitionToState(legacy);
    expect(reopened.cockpitType).toBe(AerospaceCockpitType.PRIMITIVE);
    expect(reopened.engineRating).toBe(220);
  });

  it('heals stale SmallCraft engineRating to 0 while preserving custom SI, explicit zeros, unavailable bay doors, and metadata', () => {
    // Astrolux Staryacht LC-100: 200t SmallCraft (BLKSmallCraftFile.java:147-152, SmallCraft.java:128-130)
    const legacy = makePrePhase2SavedAerospace(
      "'Astrolux' Staryacht LC-100.json",
      {
        staleEngineRating: 800, // old 200 * 4
        contractOverrides: {
          structuralIntegrity: 11,
          lifeBoats: 0,
          escapePods: 0,
          designType: 0,
          originalBuildYear: 2331,
        },
        editorOverrides: {
          structuralIntegrity: 11,
          armorTonnage: 0,
          fuelTons: 0,
          bays: [
            { type: BayType.CARGO, capacity: 12.5, doors: null, bayNumber: 1 },
          ],
        },
      },
    );

    const reopened = mapAerospaceDefinitionToState(legacy);
    expect(reopened.aerospaceSubType).toBe(AerospaceSubType.SMALL_CRAFT);
    expect(reopened.engineRating).toBe(0);
    // Valid hand edits, explicit zeros, unavailable bay doors (NaN), and metadata preserved
    expect(reopened.structuralIntegrity).toBe(11);
    expect(reopened.armorTonnage).toBe(0);
    expect(reopened.fuelTons).toBe(0);
    expect(reopened.lifeBoats).toBe(0);
    expect(reopened.escapePods).toBe(0);
    expect(reopened.designType).toBe(0);
    expect(reopened.originalBuildYear).toBe(2331);
    expect(reopened.bays).toHaveLength(1);
    expect(Number.isNaN(reopened.bays![0].doors)).toBe(true);
  });

  it('heals stale FixedWingSupport engineRating to 500 cap on both native subType and legacy ConventionalFighter+editor flag', () => {
    // King Karnov Transport KC-6: 200t FWS, safeThrust 3 -> min(500, 3 * 200) = 500 (Engine.java:601-604)
    const nativeLegacy = makePrePhase2SavedAerospace(
      'King Karnov Transport KC-6.json',
      {
        staleEngineRating: 600,
        contractOverrides: {
          engineTechRating: undefined,
        },
        editorOverrides: {
          fuelTons: undefined,
        },
      },
    );
    const nativeReopened = mapAerospaceDefinitionToState(nativeLegacy);
    expect(nativeReopened.isFixedWingSupport).toBe(true);
    expect(nativeReopened.engineRating).toBe(500);
    // Unavailable FWS fuel mass stays undefined when engineTechRating is absent
    expect(nativeReopened.fuelTons).toBeUndefined();

    // Legacy snapshot saved with subType='ConventionalFighter' and editor.isFixedWingSupport=true
    const flagOnlyLegacy = makePrePhase2SavedAerospace(
      'King Karnov Transport KC-6.json',
      {
        staleEngineRating: 600,
        contractOverrides: {
          subType: 'ConventionalFighter',
        },
        editorOverrides: {
          isFixedWingSupport: true,
        },
      },
    );
    const flagOnlyReopened = mapAerospaceDefinitionToState(flagOnlyLegacy);
    expect(flagOnlyReopened.isFixedWingSupport).toBe(true);
    // Must use effectiveFws (min(500, 3 * 200) = 500), NOT ConvFighter 600
    expect(flagOnlyReopened.engineRating).toBe(500);
  });

  it('preserves explicit zero thrust / zero derived rating on ASF, ConvFighter, FWS, and explicit zero definition.engine.rating without editor', () => {
    // ASF safeThrust 2 -> (2 - 2) * 90 = 0
    const asfZero = makePrePhase2SavedAerospace('Chippewa CHP-W5.json', {
      staleEngineRating: 180,
      contractOverrides: { movement: { safeThrust: 2, maxThrust: 3 } },
    });
    expect(mapAerospaceDefinitionToState(asfZero).engineRating).toBe(0);

    // ConvFighter safeThrust 0 -> 0 * 50 = 0, vstol metadata preserved (BLKConvFighterFile.java:118)
    const cfZero = makePrePhase2SavedAerospace(
      'Bluehawk Combat Support Fighter MSF-42.json',
      {
        staleEngineRating: 250,
        contractOverrides: {
          movement: { safeThrust: 0, maxThrust: 0 },
          vstol: true,
        },
      },
    );
    const cfReopened = mapAerospaceDefinitionToState(cfZero);
    expect(cfReopened.safeThrust).toBe(0);
    expect(cfReopened.engineRating).toBe(0);
    expect(cfReopened.vstol).toBe(true);

    // Non-editor contract with explicit definition.engine.rating = 0 preserves 0
    const catalog = loadCatalogAerospace('Chippewa CHP-W5.json');
    const explicitZeroNoEditor: AerospaceDefinition = {
      ...catalog,
      engine: { type: 'FUSION', rating: 0 },
    };
    expect(
      mapAerospaceDefinitionToState(explicitZeroNoEditor).engineRating,
    ).toBe(0);
  });
});
