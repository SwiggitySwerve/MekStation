/**
 * Targeted tests for Fixed-Wing Support (FWS) draft fuelPoints persistence,
 * save-fingerprint dirty detection, legacy fighter-rate recovery, hydration
 * merge boundaries, and duplication.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `Aero.java:231-233,1026-1028,1056-1059` (sole stored field `int fuel`)
 *   - `FixedWingSupport.java:150-197` (`KG_PER_FUEL_POINT`, `kgPerFuelPoint`, `getFuelTonnage`, `requiresFuel`)
 *   - `BLKFixedWingSupportFile.java:83-107`, `BLKFile.java:908` (`<fuel>` integer points)
 * - `megameklab` `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `FuelView.java:82-88,144-201`, `SVStructureTab.java:866-923` (authoritative integer points; `0` when exempt)
 * - `mm-data` `50f7efef0c9f775b0258f8283525ed4f906e1985`:
 *   - `Mustang Fighter.blk` (80t ICE ETR 3: 320 pts -> 6.5t; fighter-rate legacy 8.0t)
 *   - `Zugvogel Omni Support Aircraft Prime.blk` (200t Fusion ETR 4: 369 pts -> 8.5t; 348..369 pts share 8.5t)
 *   - `Boomerang Spotter Plane.blk` (4.999t ICE ETR 3 Prop: 273 pts -> 3.276t; legacy 6.825t)
 *   - `King Karnov Transport KC-6.blk` (200t ICE ETR 3 Prop: 190 pts -> 4.0t; legacy 4.75t)
 *   - `King Karnov Transport KC-9.blk` (200t FuelCell ETR 3 Prop: 190 pts -> 4.0t; legacy 190/60t)
 *   - `Torrent Heavy Bomber.blk` (200t Fission ETR 2: 371 pts -> 13.0t; legacy 4.6375t)
 */

import {
  buildDuplicateAerospaceState,
  clearAllAerospaceStores,
  createAerospaceFromFullState,
  duplicateAerospace,
  hydrateOrCreateAerospace,
  mergeAerospaceDraftState,
} from '@/stores/aerospaceStoreRegistry';
import { EngineType } from '@/types/construction/EngineType';
import { TechBase } from '@/types/enums/TechBase';
import { AerospaceEngineType } from '@/types/unit/AerospaceInterfaces';
import {
  createDefaultAerospaceState,
  type AerospaceState,
} from '@/unit-editor/aerospaceState';
import { pickPersistedAerospaceState } from '@/unit-editor/unitDraftPersistence';
import {
  createEditorLibrarySaveReceipt,
  getEditorDraftFingerprint,
  getEditorLibrarySavePatch,
  getEditorSaveState,
} from '@/unit-editor/unitSaveStateAdapters';

function makeFwsState(overrides: Partial<AerospaceState> = {}): AerospaceState {
  return {
    ...createDefaultAerospaceState({
      id: '72000000-0000-4000-8000-000000000001',
      name: 'Mustang Fighter',
      tonnage: 80,
      techBase: TechBase.INNER_SPHERE,
      isConventional: true,
      isFixedWingSupport: true,
    }),
    engineType: EngineType.ICE,
    aerospaceEngineType: AerospaceEngineType.ICE,
    engineTechRating: 3,
    fuelTons: 6.5,
    fuelPoints: 320,
    ...overrides,
  };
}

function makeAsfFallbackDefault(id: string): AerospaceState {
  // Generic fallback passed by callers before reading localStorage:
  // 50t ASF Fusion defaults to fuelTons = 5, fuelPoints = 400.
  return createDefaultAerospaceState({
    id,
    name: 'Fallback',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
}

describe('FWS conditional fuelPoints draft persistence (unitDraftPersistence)', () => {
  beforeEach(() => {
    clearAllAerospaceStores(true);
    localStorage.clear();
  });
  afterEach(() => {
    clearAllAerospaceStores(true);
    localStorage.clear();
  });

  it('persists exact authored fuelPoints for FixedWingSupport including explicit 0', () => {
    const mustang = makeFwsState({ fuelTons: 6.5, fuelPoints: 320 });
    expect(pickPersistedAerospaceState(mustang).fuelPoints).toBe(320);

    const zeroFuel = makeFwsState({
      engineType: EngineType.STANDARD,
      aerospaceEngineType: AerospaceEngineType.FUSION,
      fuelTons: 0,
      fuelPoints: 0,
    });
    const persistedZero = pickPersistedAerospaceState(zeroFuel);
    expect(persistedZero).toHaveProperty('fuelPoints', 0);
  });

  it('leaves non-FWS persistence unchanged (omits fuelPoints for ASF, non-FWS CF, and SmallCraft)', () => {
    const asf = createDefaultAerospaceState({
      name: 'Ahab AHB-443',
      tonnage: 90,
      techBase: TechBase.INNER_SPHERE,
    });
    const cf = createDefaultAerospaceState({
      name: 'Bluehawk',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
      isConventional: true,
    });
    const explicitFalseCf: AerospaceState = {
      ...cf,
      isFixedWingSupport: false,
    };
    const smallCraft = createDefaultAerospaceState({
      name: 'Astrolux',
      tonnage: 100,
      techBase: TechBase.INNER_SPHERE,
      isSmallCraft: true,
    });

    for (const nonFws of [asf, cf, explicitFalseCf, smallCraft]) {
      const persisted = pickPersistedAerospaceState(nonFws);
      expect(persisted).not.toHaveProperty('fuelPoints');
      expect(JSON.parse(JSON.stringify(persisted))).not.toHaveProperty(
        'fuelPoints',
      );
    }
  });

  it('writes fuelPoints to localStorage for live FWS stores (including 0) and omits it for non-FWS stores', () => {
    const fwsId = '72000000-0000-4000-8000-000000000010';
    const fwsStore = createAerospaceFromFullState(
      makeFwsState({ id: fwsId, fuelTons: 6.5, fuelPoints: 320 }),
    );
    fwsStore.setState({ fuelPoints: 350, fuelTons: 8.5 });
    const fwsEnvelope = JSON.parse(
      localStorage.getItem(`megamek-aerospace-${fwsId}`) ?? '{}',
    ) as { state: Record<string, unknown> };
    expect(fwsEnvelope.state.fuelPoints).toBe(350);

    fwsStore.setState({ fuelPoints: 0, fuelTons: 0 });
    const fwsZeroEnvelope = JSON.parse(
      localStorage.getItem(`megamek-aerospace-${fwsId}`) ?? '{}',
    ) as { state: Record<string, unknown> };
    expect(fwsZeroEnvelope.state.fuelPoints).toBe(0);

    const asfId = '72000000-0000-4000-8000-000000000011';
    const asfState = createDefaultAerospaceState({
      id: asfId,
      name: 'Standard ASF',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    });
    createAerospaceFromFullState(asfState);
    const asfEnvelope = JSON.parse(
      localStorage.getItem(`megamek-aerospace-${asfId}`) ?? '{}',
    ) as { state: Record<string, unknown> };
    expect(asfEnvelope.state).not.toHaveProperty('fuelPoints');
  });
});

describe('FWS dirty state & save fingerprints for same-half-ton point edits', () => {
  it('marks same-half-ton FWS fuelPoints edits dirty in draft fingerprint, save patch, and save state', () => {
    // Zugvogel Prime: 200t Fusion ETR 4 (23 kg/pt) — both 350 and 360 pts round to 8.5 t
    const baseline = makeFwsState({
      name: 'Zugvogel Prime',
      tonnage: 200,
      engineType: EngineType.STANDARD,
      aerospaceEngineType: AerospaceEngineType.FUSION,
      engineTechRating: 4,
      fuelTons: 8.5,
      fuelPoints: 350,
      isModified: false,
    });
    const receipt = createEditorLibrarySaveReceipt(
      { store: 'aerospace', state: baseline },
      { id: 'custom-zugvogel', version: 1 },
    );

    const cleanWithReceipt: AerospaceState = {
      ...baseline,
      librarySave: receipt,
      isModified: false,
    };
    expect(
      getEditorSaveState({ store: 'aerospace', state: cleanWithReceipt }),
    ).toMatchObject({
      modification: 'clean',
      library: { state: 'matched' },
    });

    const editedSameHalfTon: AerospaceState = {
      ...cleanWithReceipt,
      fuelPoints: 360,
      fuelTons: 8.5,
      isModified: true,
    };
    expect(
      getEditorDraftFingerprint({
        store: 'aerospace',
        state: editedSameHalfTon,
      }),
    ).not.toBe(
      getEditorDraftFingerprint({ store: 'aerospace', state: baseline }),
    );

    expect(
      getEditorLibrarySavePatch(
        { store: 'aerospace', state: editedSameHalfTon },
        receipt,
      ),
    ).toEqual({
      librarySave: receipt,
      isModified: true,
    });

    expect(
      getEditorSaveState({ store: 'aerospace', state: editedSameHalfTon }),
    ).toMatchObject({
      modification: 'modified',
      library: { state: 'changed' },
    });
  });

  it('detects unknown-ETR FWS point edits when fuelTons stays 0 and leaves non-FWS fingerprints free of fuelPoints', () => {
    const unknownEtrZero = makeFwsState({
      engineTechRating: undefined,
      fuelTons: 0,
      fuelPoints: 0,
    });
    const unknownEtrOne = makeFwsState({
      engineTechRating: undefined,
      fuelTons: 0,
      fuelPoints: 1,
    });
    expect(
      getEditorDraftFingerprint({ store: 'aerospace', state: unknownEtrOne }),
    ).not.toBe(
      getEditorDraftFingerprint({ store: 'aerospace', state: unknownEtrZero }),
    );

    const asf = createDefaultAerospaceState({
      id: '72000000-0000-4000-8000-000000000012',
      name: 'Non-FWS ASF',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    });
    expect(
      getEditorDraftFingerprint({ store: 'aerospace', state: asf }),
    ).not.toContain('fuelPoints');
  });
});

describe('mergeAerospaceDraftState pure hydration boundary', () => {
  const draftId = '72000000-0000-4000-8000-000000000020';

  it('preserves exact persisted FWS fuelPoints without remapping fuelTons (Mustang, Zugvogel, unknown-ETR)', () => {
    const fallback = makeAsfFallbackDefault(draftId);

    const mustang = mergeAerospaceDraftState(
      fallback,
      {
        isFixedWingSupport: true,
        aerospaceEngineType: AerospaceEngineType.ICE,
        engineType: EngineType.ICE,
        fuelTons: 6.5,
        fuelPoints: 320,
      },
      draftId,
    );
    expect(mustang.fuelPoints).toBe(320);
    expect(mustang.fuelTons).toBe(6.5);

    const zugvogel = mergeAerospaceDraftState(
      fallback,
      {
        isFixedWingSupport: true,
        aerospaceEngineType: AerospaceEngineType.FUSION,
        engineType: EngineType.STANDARD,
        fuelTons: 8.5,
        fuelPoints: 350,
      },
      draftId,
    );
    expect(zugvogel.fuelPoints).toBe(350);
    expect(zugvogel.fuelTons).toBe(8.5);

    const unknownEtr = mergeAerospaceDraftState(
      fallback,
      {
        isFixedWingSupport: true,
        aerospaceEngineType: AerospaceEngineType.ICE,
        engineType: EngineType.ICE,
        fuelTons: 0,
        fuelPoints: 273,
      },
      draftId,
    );
    expect(unknownEtr.fuelPoints).toBe(273);
    expect(unknownEtr.fuelTons).toBe(0);
  });

  it('preserves explicitly persisted FWS fuelPoints: 0 even when fuelTons is non-zero or omitted', () => {
    const fallback = makeAsfFallbackDefault(draftId);

    const withNonZeroTons = mergeAerospaceDraftState(
      fallback,
      {
        isFixedWingSupport: true,
        aerospaceEngineType: AerospaceEngineType.FUSION,
        fuelTons: 4.75,
        fuelPoints: 0,
      },
      draftId,
    );
    expect(withNonZeroTons.fuelPoints).toBe(0);

    const withoutTons = mergeAerospaceDraftState(
      fallback,
      {
        isFixedWingSupport: true,
        aerospaceEngineType: AerospaceEngineType.FUSION,
        fuelPoints: 0,
      },
      draftId,
    );
    expect(withoutTons.fuelPoints).toBe(0);
    expect(withoutTons.fuelTons).toBe(0);
  });

  it.each([
    {
      label: 'King Karnov KC-6 (ICE 4.75t -> 190 pts)',
      saved: {
        isFixedWingSupport: true,
        aerospaceEngineType: AerospaceEngineType.ICE,
        engineType: EngineType.ICE,
        fuelTons: 4.75,
      },
      expectedPoints: 190,
    },
    {
      label: 'Boomerang Spotter Plane (ICE 6.825t -> 273 pts)',
      saved: {
        isFixedWingSupport: true,
        aerospaceEngineType: AerospaceEngineType.ICE,
        engineType: EngineType.ICE,
        fuelTons: 6.825,
      },
      expectedPoints: 273,
    },
    {
      label: 'Zugvogel Prime (Fusion 4.6125t -> 369 pts)',
      saved: {
        isFixedWingSupport: true,
        aerospaceEngineType: AerospaceEngineType.FUSION,
        engineType: EngineType.STANDARD,
        fuelTons: 4.6125,
      },
      expectedPoints: 369,
    },
    {
      label: 'Torrent Heavy Bomber (Fission/Fusion 4.6375t -> 371 pts)',
      saved: {
        isFixedWingSupport: true,
        aerospaceEngineType: AerospaceEngineType.FUSION,
        engineType: EngineType.FISSION,
        fuelTons: 4.6375,
      },
      expectedPoints: 371,
    },
    {
      label: 'King Karnov KC-9 (FuelCell 190/60t -> 190 pts)',
      saved: {
        isFixedWingSupport: true,
        aerospaceEngineType: AerospaceEngineType.FUEL_CELL,
        engineType: EngineType.FUEL_CELL,
        fuelTons: 190 / 60,
      },
      expectedPoints: 190,
    },
    {
      label: 'Legacy FWS explicit 0 fuelTons -> 0 pts (never fallback 400/80)',
      saved: {
        isFixedWingSupport: true,
        aerospaceEngineType: AerospaceEngineType.ICE,
        engineType: EngineType.ICE,
        fuelTons: 0,
      },
      expectedPoints: 0,
    },
    {
      label: 'Legacy FWS with recorded engineType only (ICE 4.75t -> 190 pts)',
      saved: {
        isFixedWingSupport: true,
        engineType: EngineType.ICE,
        fuelTons: 4.75,
      },
      expectedPoints: 190,
    },
  ])(
    'recovers legacy FWS draft without fuelPoints: $label',
    ({ saved, expectedPoints }) => {
      const merged = mergeAerospaceDraftState(
        makeAsfFallbackDefault(draftId),
        saved,
        draftId,
      );
      expect(merged.fuelPoints).toBe(expectedPoints);
    },
  );

  it('never lets defaultState supply phantom fuelPoints or fuelTons during FWS merge', () => {
    const fallback = makeAsfFallbackDefault(draftId);
    expect(fallback.fuelTons).toBe(5);
    expect(fallback.fuelPoints).toBe(400);

    // Neither fuelPoints nor fuelTons present in saved FWS draft
    const missingBoth = mergeAerospaceDraftState(
      fallback,
      {
        isFixedWingSupport: true,
        aerospaceEngineType: AerospaceEngineType.ICE,
      },
      draftId,
    );
    expect(missingBoth.fuelPoints).toBe(0);
    expect(missingBoth.fuelTons).toBe(0);

    // Legacy fuelTons present, but no recorded aerospaceEngineType or engineType
    // Must NOT borrow fallback's FUSION (80 pts/t -> 380 phantom points).
    const missingEngine = mergeAerospaceDraftState(
      fallback,
      {
        isFixedWingSupport: true,
        fuelTons: 4.75,
      },
      draftId,
    );
    expect(missingEngine.fuelPoints).toBe(0);

    // Explicit fuelPoints present, fuelTons omitted: must not inherit fallback 5t
    const missingTonsOnly = mergeAerospaceDraftState(
      fallback,
      {
        isFixedWingSupport: true,
        aerospaceEngineType: AerospaceEngineType.ICE,
        fuelPoints: 320,
      },
      draftId,
    );
    expect(missingTonsOnly.fuelPoints).toBe(320);
    expect(missingTonsOnly.fuelTons).toBe(0);
  });

  it('leaves non-FWS draft merge unchanged', () => {
    const fallback = makeAsfFallbackDefault(draftId);
    const merged = mergeAerospaceDraftState(
      fallback,
      {
        name: 'Saved ASF',
        fuelTons: 10,
      },
      draftId,
    );
    expect(merged.id).toBe(draftId);
    expect(merged.name).toBe('Saved ASF');
    expect(merged.fuelTons).toBe(10);
    expect(merged.fuelPoints).toBe(fallback.fuelPoints);
  });
});

describe('buildDuplicateAerospaceState pure duplicate boundary', () => {
  it('copies exact FWS fuelPoints including non-default values and explicit 0', () => {
    const mustangCopy = buildDuplicateAerospaceState(
      makeFwsState({ fuelTons: 6.5, fuelPoints: 320 }),
      'Mustang Copy',
    );
    expect(mustangCopy.isFixedWingSupport).toBe(true);
    expect(mustangCopy.fuelPoints).toBe(320);
    expect(mustangCopy.fuelTons).toBe(6.5);

    const zugvogelCopy = buildDuplicateAerospaceState(
      makeFwsState({
        name: 'Zugvogel Prime',
        tonnage: 200,
        engineType: EngineType.STANDARD,
        aerospaceEngineType: AerospaceEngineType.FUSION,
        engineTechRating: 4,
        fuelTons: 8.5,
        fuelPoints: 350,
      }),
    );
    expect(zugvogelCopy.fuelPoints).toBe(350);
    expect(zugvogelCopy.fuelTons).toBe(8.5);

    const zeroCopy = buildDuplicateAerospaceState(
      makeFwsState({
        engineType: EngineType.STANDARD,
        aerospaceEngineType: AerospaceEngineType.FUSION,
        fuelTons: 0,
        fuelPoints: 0,
      }),
    );
    expect(zeroCopy.fuelPoints).toBe(0);
    expect(zeroCopy.fuelTons).toBe(0);
  });
});

describe('true hydrateOrCreateAerospace and duplicateAerospace integration', () => {
  beforeEach(() => {
    clearAllAerospaceStores(true);
    localStorage.clear();
  });
  afterEach(() => {
    clearAllAerospaceStores(true);
    localStorage.clear();
  });

  it('hydrates legacy FWS drafts (fighter-rate fuelTons, zero, and missing fuel) without phantom defaults', () => {
    const cases: Array<{
      id: string;
      state: Partial<AerospaceState>;
      expectedPoints: number;
    }> = [
      {
        id: '72000000-0000-4000-8000-000000000101',
        state: {
          ...pickPersistedAerospaceState(
            makeFwsState({
              id: '72000000-0000-4000-8000-000000000101',
              fuelTons: 4.75,
              aerospaceEngineType: AerospaceEngineType.ICE,
              engineType: EngineType.ICE,
            }),
          ),
          fuelPoints: undefined,
        },
        expectedPoints: 190,
      },
      {
        id: '72000000-0000-4000-8000-000000000102',
        state: {
          ...pickPersistedAerospaceState(
            makeFwsState({
              id: '72000000-0000-4000-8000-000000000102',
              fuelTons: 4.6125,
              aerospaceEngineType: AerospaceEngineType.FUSION,
              engineType: EngineType.STANDARD,
            }),
          ),
          fuelPoints: undefined,
        },
        expectedPoints: 369,
      },
      {
        id: '72000000-0000-4000-8000-000000000103',
        state: {
          ...pickPersistedAerospaceState(
            makeFwsState({
              id: '72000000-0000-4000-8000-000000000103',
              fuelTons: 190 / 60,
              aerospaceEngineType: AerospaceEngineType.FUEL_CELL,
              engineType: EngineType.FUEL_CELL,
            }),
          ),
          fuelPoints: undefined,
        },
        expectedPoints: 190,
      },
      {
        id: '72000000-0000-4000-8000-000000000104',
        state: {
          ...pickPersistedAerospaceState(
            makeFwsState({
              id: '72000000-0000-4000-8000-000000000104',
              fuelTons: 0,
              aerospaceEngineType: AerospaceEngineType.ICE,
              engineType: EngineType.ICE,
            }),
          ),
          fuelPoints: undefined,
        },
        expectedPoints: 0,
      },
      {
        id: '72000000-0000-4000-8000-000000000105',
        state: {
          id: '72000000-0000-4000-8000-000000000105',
          isFixedWingSupport: true,
          aerospaceEngineType: AerospaceEngineType.ICE,
          engineType: EngineType.ICE,
        },
        expectedPoints: 0,
      },
    ];

    for (const entry of cases) {
      localStorage.setItem(
        `megamek-aerospace-${entry.id}`,
        JSON.stringify({ state: entry.state, version: 0 }),
      );
      const store = hydrateOrCreateAerospace(entry.id, {
        name: 'Fallback',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      });
      expect(store.getState().fuelPoints).toBe(entry.expectedPoints);
    }
  });

  it('keeps non-FWS true hydration and duplication unchanged without persisting fuelPoints', () => {
    const asfId = '72000000-0000-4000-8000-000000000106';
    const asfState = createDefaultAerospaceState({
      id: asfId,
      name: 'Standard Fighter',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    });
    const source = createAerospaceFromFullState({
      ...asfState,
      fuelTons: 10,
      fuelPoints: 800,
    });
    const raw = JSON.parse(
      localStorage.getItem(`megamek-aerospace-${asfId}`) ?? '{}',
    ) as { state: Record<string, unknown> };
    expect(raw.state).not.toHaveProperty('fuelPoints');

    const copy = duplicateAerospace(asfId, 'Standard Fighter Copy');
    expect(copy?.getState().fuelTons).toBe(10);
    expect(copy?.getState().fuelPoints).toBe(800);

    clearAllAerospaceStores(false);
    const hydrated = hydrateOrCreateAerospace(asfId, {
      name: 'Fallback',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    });
    expect(hydrated.getState().fuelTons).toBe(10);
    expect(hydrated.getState().fuelPoints).toBe(800);
    expect(source.getState().fuelPoints).toBe(800);
  });

  it('hydrates authored FWS fuelPoints across non-fighter-rate tonnage and explicit 0', () => {
    const mustangId = '72000000-0000-4000-8000-000000000201';
    const mustangState = makeFwsState({
      id: mustangId,
      fuelTons: 6.5,
      fuelPoints: 320,
    });
    localStorage.setItem(
      `megamek-aerospace-${mustangId}`,
      JSON.stringify({
        state: pickPersistedAerospaceState(mustangState),
        version: 0,
      }),
    );
    const hydratedMustang = hydrateOrCreateAerospace(mustangId, {
      name: 'Fallback',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    });
    expect(hydratedMustang.getState().fuelPoints).toBe(320);

    const zeroId = '72000000-0000-4000-8000-000000000202';
    const zeroState = makeFwsState({
      id: zeroId,
      engineType: EngineType.STANDARD,
      aerospaceEngineType: AerospaceEngineType.FUSION,
      fuelTons: 4.75,
      fuelPoints: 0,
    });
    localStorage.setItem(
      `megamek-aerospace-${zeroId}`,
      JSON.stringify({
        state: pickPersistedAerospaceState(zeroState),
        version: 0,
      }),
    );
    const hydratedZero = hydrateOrCreateAerospace(zeroId, {
      name: 'Fallback',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    });
    expect(hydratedZero.getState().fuelPoints).toBe(0);
  });

  it('duplicates live FWS store preserving exact authored fuelPoints', () => {
    const sourceId = '72000000-0000-4000-8000-000000000203';
    const source = createAerospaceFromFullState(
      makeFwsState({
        id: sourceId,
        name: 'Zugvogel Prime',
        tonnage: 200,
        engineType: EngineType.STANDARD,
        aerospaceEngineType: AerospaceEngineType.FUSION,
        engineTechRating: 4,
        fuelTons: 8.5,
        fuelPoints: 350,
      }),
    );
    source.setState({ fuelPoints: 350, fuelTons: 8.5 });

    const copy = duplicateAerospace(sourceId, 'Zugvogel Copy');
    expect(copy).not.toBeNull();
    expect(copy?.getState().fuelPoints).toBe(350);
  });
});
