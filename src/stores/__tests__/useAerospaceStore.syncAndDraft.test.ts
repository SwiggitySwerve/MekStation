/**
 * Focused tests for aerospace store engine synchronization, pinned-Java
 * design rating/thrust ownership, and real-state draft save/reload/edit
 * persistence (including bays and legitimate source facts).
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKAeroSpaceFighterFile.java:133-145` (ASF rating: `(safeThrust - 2) * trunc(tonnage)`, primitive `1.2x` ceil-5, >400 LARGE_ENGINE)
 * - `Aero.java:1861-1874,2513-2515` (ASF `calculateWalk` + `isPrimitive`)
 * - `BLKConvFighterFile.java:118-122`, `ConvFighter.java:152-165` (CF rating & `calculateWalk`)
 * - `BLKFixedWingSupportFile.java:104-106,132-147,170-172`, `FixedWingSupport.java:135-138,296-298`, `Engine.java:601-604` (FWS rating `min(500, tonnage * safeThrust)`, SI, ratings, firecon)
 * - `BLKSmallCraftFile.java:147-152`, `SmallCraft.java:128-130,925-927` (SmallCraft thrust independent of fighter engine rating)
 * - `BLKFile.java:1547-1580` (`addTransports` / bays), `TestSmallCraft.java:430` (lifeBoats/escapePods)
 */

import fs from 'node:fs';
import path from 'node:path';

import { exportAerospaceUnit } from '@/services/conversion/BlkExportAerospace';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import {
  clearAllAerospaceStores,
  createAerospaceFromFullState,
  hydrateOrCreateAerospace,
} from '@/stores/aerospaceStoreRegistry';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { EngineType } from '@/types/construction/EngineType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import {
  AerospaceCockpitType,
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { BayType } from '@/types/unit/CapitalShipInterfaces';
import {
  createDefaultAerospaceState,
  type AerospaceState,
} from '@/unit-editor/aerospaceState';
import { pickPersistedAerospaceState } from '@/unit-editor/unitDraftPersistence';
import { getEditorDraftFingerprint } from '@/unit-editor/unitSaveStateAdapters';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';
import {
  aerospaceEngineRatingForDesign,
  aerospaceEngineTypeForEngine,
  aerospaceSafeThrustForRating,
  engineTypeForAerospaceEngine,
} from '@/utils/construction/aerospace/engineRating';

function loadCatalogAerospaceState(fileName: string, id?: string) {
  const raw = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/aerospace', fileName),
      'utf8',
    ),
  );
  const parsed = UnitContract.parse(raw);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Expected aerospace definition for ${fileName}`);
  }
  return {
    definition: parsed,
    state: mapAerospaceDefinitionToState(parsed, id ? { id } : {}),
  };
}

describe('aerospace engineType / aerospaceEngineType synchronization', () => {
  it('initializes conventional fighters and FixedWingSupport with synchronized ICE engines and FWS SI', () => {
    const cf = createDefaultAerospaceState({
      name: 'New Conv',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
      isConventional: true,
    });
    expect(cf.aerospaceEngineType).toBe(AerospaceEngineType.ICE);
    expect(cf.engineType).toBe(EngineType.ICE);

    const fws = createDefaultAerospaceState({
      name: 'Heavy Hauler',
      tonnage: 200,
      techBase: TechBase.INNER_SPHERE,
      isConventional: true,
      isFixedWingSupport: true,
    });
    expect(fws.aerospaceEngineType).toBe(AerospaceEngineType.ICE);
    expect(fws.engineType).toBe(EngineType.ICE);
    // FixedWingSupport.java:135-138: SI = safeThrust (4), not floor(200/10) = 20.
    expect(fws.structuralIntegrity).toBe(fws.safeThrust);
    // Engine.java:601-604: min(500, 200 * 4) = 500.
    expect(fws.engineRating).toBe(500);
  });

  it('synchronizes engineType and fuelPoints whenever setAerospaceEngineType runs on IS, Clan, and Mixed units', () => {
    const { state: ahab } = loadCatalogAerospaceState('Ahab AHB-443.json');
    const isStore = createAerospaceStore(ahab);

    isStore.getState().setAerospaceEngineType(AerospaceEngineType.XL);
    expect(isStore.getState().aerospaceEngineType).toBe(AerospaceEngineType.XL);
    expect(isStore.getState().engineType).toBe(EngineType.XL_IS);
    expect(isStore.getState().fuelPoints).toBe(400);

    isStore
      .getState()
      .setAerospaceEngineType(AerospaceEngineType.COMPACT_FUSION);
    expect(isStore.getState().engineType).toBe(EngineType.COMPACT);
    expect(isStore.getState().fuelPoints).toBe(400);

    isStore.getState().setAerospaceEngineType(AerospaceEngineType.ICE);
    expect(isStore.getState().engineType).toBe(EngineType.ICE);
    expect(isStore.getState().fuelPoints).toBe(200);

    isStore.getState().setAerospaceEngineType(AerospaceEngineType.FUEL_CELL);
    expect(isStore.getState().engineType).toBe(EngineType.FUEL_CELL);
    expect(isStore.getState().fuelPoints).toBe(300);

    isStore.getState().setAerospaceEngineType(AerospaceEngineType.FUSION);
    expect(isStore.getState().engineType).toBe(EngineType.STANDARD);
    expect(isStore.getState().fuelPoints).toBe(400);

    // Clan fighter switches Fusion <-> XL_CLAN
    const { state: avar } = loadCatalogAerospaceState('Avar Prime.json');
    const clanStore = createAerospaceStore(avar);
    clanStore.getState().setAerospaceEngineType(AerospaceEngineType.FUSION);
    expect(clanStore.getState().engineType).toBe(EngineType.STANDARD);
    clanStore.getState().setAerospaceEngineType(AerospaceEngineType.XL);
    expect(clanStore.getState().engineType).toBe(EngineType.XL_CLAN);

    // Mixed tech follows chassisTechBase for XL side and preserves explicit XL_CLAN on re-select
    expect(
      engineTypeForAerospaceEngine(AerospaceEngineType.XL, {
        techBase: TechBase.INNER_SPHERE,
        techBaseMode: TechBaseMode.MIXED,
        chassisTechBase: TechBase.CLAN,
      }),
    ).toBe(EngineType.XL_CLAN);
    expect(
      engineTypeForAerospaceEngine(AerospaceEngineType.XL, {
        techBase: TechBase.CLAN,
        techBaseMode: TechBaseMode.MIXED,
        chassisTechBase: TechBase.INNER_SPHERE,
      }),
    ).toBe(EngineType.XL_IS);
    expect(
      engineTypeForAerospaceEngine(AerospaceEngineType.XL, {
        techBase: TechBase.INNER_SPHERE,
        techBaseMode: TechBaseMode.MIXED,
        chassisTechBase: TechBase.INNER_SPHERE,
        engineType: EngineType.XL_CLAN,
      }),
    ).toBe(EngineType.XL_CLAN);
  });

  it('synchronizes aerospaceEngineType and fuelPoints when setEngineType runs while keeping LIGHT/XXL/FISSION identity', () => {
    const { state: ahab } = loadCatalogAerospaceState('Ahab AHB-443.json');
    const store = createAerospaceStore(ahab);

    store.getState().setEngineType(EngineType.XL_IS);
    expect(store.getState().aerospaceEngineType).toBe(AerospaceEngineType.XL);
    expect(store.getState().engineType).toBe(EngineType.XL_IS);

    // Switching from XL directly to LIGHT must sync aerospaceEngineType back to FUSION
    // so computeAerospaceEditorMass computes 270 Light Engine (11.0t) instead of stale XL (7.5t).
    store.getState().setEngineType(EngineType.LIGHT);
    expect(store.getState().engineType).toBe(EngineType.LIGHT);
    expect(store.getState().aerospaceEngineType).toBe(
      AerospaceEngineType.FUSION,
    );
    expect(store.getState().fuelPoints).toBe(400);
    const lightMass = computeAerospaceEditorMass(store.getState());
    expect(lightMass.available).toBe(true);
    if (lightMass.available) {
      expect(lightMass.terms.getWeightEngine).toBe(11);
    }

    store.getState().setEngineType(EngineType.ICE);
    expect(store.getState().aerospaceEngineType).toBe(AerospaceEngineType.ICE);
    expect(store.getState().fuelPoints).toBe(200);

    store.getState().setEngineType(EngineType.FUEL_CELL);
    expect(store.getState().aerospaceEngineType).toBe(
      AerospaceEngineType.FUEL_CELL,
    );
    expect(store.getState().fuelPoints).toBe(300);

    expect(aerospaceEngineTypeForEngine(EngineType.XXL)).toBe(
      AerospaceEngineType.FUSION,
    );
    expect(aerospaceEngineTypeForEngine(EngineType.FISSION)).toBe(
      AerospaceEngineType.FUSION,
    );
    expect(aerospaceEngineTypeForEngine(EngineType.COMPACT)).toBe(
      AerospaceEngineType.COMPACT_FUSION,
    );
  });
});

describe('pinned MegaMek design rating and thrust ownership (48fcb2f64)', () => {
  it('computes ASF rating as (safeThrust - 2) * trunc(tonnage), allows >400 Large engines, and handles primitive 1.2x ceil-5', () => {
    const defaultAsf = createDefaultAerospaceState({
      name: 'Default Heavy',
      tonnage: 90,
      techBase: TechBase.INNER_SPHERE,
    });
    // safeThrust 4 -> (4 - 2) * 90 = 180 (not 360)
    expect(defaultAsf.safeThrust).toBe(4);
    expect(defaultAsf.engineRating).toBe(180);

    const { state: ahab } = loadCatalogAerospaceState('Ahab AHB-443.json');
    const store = createAerospaceStore(ahab);

    store.getState().setSafeThrust(5);
    expect(store.getState().engineRating).toBe(270);
    store.getState().setSafeThrust(6);
    expect(store.getState().engineRating).toBe(360);
    store.getState().setSafeThrust(2);
    expect(store.getState().engineRating).toBe(0);

    // Large engine (>400) on 100t ASF at safeThrust 7 -> (7 - 2) * 100 = 500
    store.getState().setSafeThrust(7);
    store.getState().setTonnage(100);
    expect(store.getState().engineRating).toBe(500);

    // Inverse: Aero.java:1861-1874 -> (rating / trunc(tonnage)) + 2
    store.getState().setTonnage(90);
    store.getState().setEngineRating(270);
    expect(store.getState().safeThrust).toBe(5);
    expect(store.getState().maxThrust).toBe(8);
    expect(store.getState().structuralIntegrity).toBe(9);

    // Primitive cockpit: BLKAeroSpaceFighterFile.java:133-141 (Firebird FR-1: 45t, 5T -> 135 * 1.2 = 162 -> 165)
    store.getState().setTonnage(45);
    store.getState().setSafeThrust(5);
    expect(store.getState().engineRating).toBe(135);
    store.getState().setCockpitType(AerospaceCockpitType.PRIMITIVE);
    expect(store.getState().engineRating).toBe(165);
    // Round-trip inverse: Aero.java:1865-1871 (165 / 1.2 = 137.5 -> ceil5 140 / 45 = 3 -> +2 = 5)
    store.getState().setEngineRating(165);
    expect(store.getState().safeThrust).toBe(5);
    store.getState().setCockpitType(AerospaceCockpitType.STANDARD);
    expect(store.getState().engineRating).toBe(135);
  });

  it('computes ConventionalFighter and FixedWingSupport ratings per BLKConvFighterFile and Engine.getRating', () => {
    const { state: bluehawk } = loadCatalogAerospaceState(
      'Bluehawk Combat Support Fighter MSF-42.json',
    );
    const cfStore = createAerospaceStore(bluehawk);
    cfStore.getState().setSafeThrust(6);
    expect(cfStore.getState().engineRating).toBe(300);
    cfStore.getState().setTonnage(100);
    expect(cfStore.getState().engineRating).toBe(600);
    cfStore.getState().setTonnage(50);
    cfStore.getState().setEngineRating(250);
    expect(cfStore.getState().safeThrust).toBe(5);

    // FixedWingSupport: Engine.java:601-604 min(500, tonnage * safeThrust), fractional tonnage retained
    const fwsStore = createAerospaceStore(
      createDefaultAerospaceState({
        name: 'Boomerang',
        tonnage: 4.999,
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
        isFixedWingSupport: true,
      }),
    );
    fwsStore.getState().setSafeThrust(4);
    expect(fwsStore.getState().engineRating).toBeCloseTo(4.999 * 4, 6);
    fwsStore.getState().setTonnage(200);
    expect(fwsStore.getState().engineRating).toBe(500);
    expect(fwsStore.getState().structuralIntegrity).toBe(4);
    fwsStore.getState().setEngineRating(700);
    expect(fwsStore.getState().engineRating).toBe(500);
    expect(fwsStore.getState().safeThrust).toBe(2);
    expect(fwsStore.getState().structuralIntegrity).toBe(2);
  });

  it('keeps SmallCraft thrust independent of fighter engine rating (BLKSmallCraftFile.java:147-152, SmallCraft.java:925-927)', () => {
    const defaultSc = createDefaultAerospaceState({
      name: 'New Shuttle',
      tonnage: 200,
      techBase: TechBase.INNER_SPHERE,
      isSmallCraft: true,
    });
    expect(defaultSc.engineRating).toBe(0);

    const { state: astrolux } = loadCatalogAerospaceState(
      "'Astrolux' Staryacht LC-100.json",
    );
    const scStore = createAerospaceStore(astrolux);
    const originalSI = scStore.getState().structuralIntegrity;
    scStore.getState().setSafeThrust(5);
    expect(scStore.getState().safeThrust).toBe(5);
    expect(scStore.getState().maxThrust).toBe(8);
    expect(scStore.getState().engineRating).toBe(0);
    expect(scStore.getState().structuralIntegrity).toBe(originalSI);

    scStore.getState().setEngineRating(400);
    expect(scStore.getState().safeThrust).toBe(5);
    expect(scStore.getState().engineRating).toBe(0);
  });

  it('updates rating/SI and clears subtype-only source facts when switching subType or omni', () => {
    const fwsStore = createAerospaceStore({
      ...createDefaultAerospaceState({
        name: 'FWS Switch',
        tonnage: 100,
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
        isFixedWingSupport: true,
      }),
      isOmni: true,
      barRating: 10,
      structuralTechRating: 4,
      engineTechRating: 4,
      armorTechRating: 4,
      baseChassisFireConWeight: 5.5,
      vstol: true,
    });

    fwsStore.getState().setIsOmni(false);
    expect(fwsStore.getState().baseChassisFireConWeight).toBeUndefined();

    fwsStore.getState().setAerospaceSubType(AerospaceSubType.AEROSPACE_FIGHTER);
    const afterSwitch = fwsStore.getState();
    expect(afterSwitch.isFixedWingSupport).toBeUndefined();
    expect(afterSwitch.barRating).toBeUndefined();
    expect(afterSwitch.structuralTechRating).toBeUndefined();
    expect(afterSwitch.engineTechRating).toBeUndefined();
    expect(afterSwitch.armorTechRating).toBeUndefined();
    expect(afterSwitch.vstol).toBeUndefined();
    // 100t ASF at safeThrust 4: rating = (4 - 2) * 100 = 200, SI = max(10, 4) = 10
    expect(afterSwitch.engineRating).toBe(200);
    expect(afterSwitch.structuralIntegrity).toBe(10);

    // Direct owner helpers match boundary values
    expect(
      aerospaceEngineRatingForDesign({
        aerospaceSubType: AerospaceSubType.AEROSPACE_FIGHTER,
        tonnage: 45,
        safeThrust: 5,
        cockpitType: AerospaceCockpitType.PRIMITIVE,
      }),
    ).toBe(165);
    expect(
      aerospaceSafeThrustForRating({
        aerospaceSubType: AerospaceSubType.AEROSPACE_FIGHTER,
        tonnage: 45,
        engineRating: 165,
        cockpitType: AerospaceCockpitType.PRIMITIVE,
        safeThrust: 0,
      }),
    ).toBe(5);
  });
});

describe('real aerospace state -> save draft -> reload -> edit persistence', () => {
  beforeEach(() => {
    clearAllAerospaceStores(true);
    localStorage.clear();
  });
  afterEach(() => {
    clearAllAerospaceStores(true);
    localStorage.clear();
  });

  it('persists SmallCraft bays and source facts without derived/price bloat, survives reload, and invalidates stale quarters on crew edit', () => {
    const draftId = '71000000-0000-4000-8000-000000000001';
    const { definition, state } = loadCatalogAerospaceState(
      "'Astrolux' Staryacht LC-100.json",
      draftId,
    );
    const enriched: AerospaceState = {
      ...state,
      transporters: definition.transporters,
      lifeBoats: definition.lifeBoats ?? 2,
      escapePods: definition.escapePods ?? 1,
      designType: 0,
      originalBuildYear: 3067,
    };

    const store = createAerospaceFromFullState(enriched);
    expect(store.getState().bays?.length).toBeGreaterThan(0);

    // Inspect raw persisted JSON in localStorage: legitimate facts present, no derived/price fields.
    const storageKey = `megamek-aerospace-${draftId}`;
    const rawEnvelope = JSON.parse(
      localStorage.getItem(storageKey) ?? '{}',
    ) as {
      state: Record<string, unknown>;
    };
    expect(rawEnvelope.state.bays).toEqual(enriched.bays);
    expect(rawEnvelope.state.transporters).toEqual(enriched.transporters);
    expect(rawEnvelope.state.lifeBoats).toBe(enriched.lifeBoats);
    expect(rawEnvelope.state.escapePods).toBe(enriched.escapePods);
    expect(rawEnvelope.state.designType).toBe(0);
    expect(rawEnvelope.state.originalBuildYear).toBe(3067);
    for (const forbidden of [
      'maxThrust',
      'weightClass',
      'fuelPoints',
      'heatSinkPool',
      'cost',
      'price',
      'bv',
      'bvBreakdown',
      'totalWeight',
    ]) {
      expect(rawEnvelope.state).not.toHaveProperty(forbidden);
    }

    // Reload from draft storage
    clearAllAerospaceStores(false);
    const reloaded = hydrateOrCreateAerospace(draftId, {
      name: 'Fallback',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    });
    expect(reloaded.getState().bays).toEqual(enriched.bays);
    expect(reloaded.getState().transporters).toEqual(enriched.transporters);
    expect(reloaded.getState().lifeBoats).toBe(enriched.lifeBoats);
    expect(reloaded.getState().escapePods).toBe(enriched.escapePods);
    expect(reloaded.getState().designType).toBe(0);
    expect(reloaded.getState().originalBuildYear).toBe(3067);
    expect(reloaded.getState().maxThrust).toBe(store.getState().maxThrust);
    expect(reloaded.getState().fuelPoints).toBe(store.getState().fuelPoints);

    // Post-reload crew edit invalidates stale quarters lines in transporters without dropping cargo bays
    reloaded.getState().setCrew({
      crew: 6,
      passengers: 2,
      marines: 0,
      quartersTons: 36,
    });
    expect(
      reloaded
        .getState()
        .transporters?.some((line) => /^[^:]*quarters/i.test(line)),
    ).toBe(false);
    expect(
      reloaded
        .getState()
        .transporters?.some((line) =>
          line.toLowerCase().startsWith('cargobay'),
        ),
    ).toBe(true);

    // Reload again: fresh crew edit and stripped quarters survive (never undone)
    clearAllAerospaceStores(false);
    const afterSecondReload = hydrateOrCreateAerospace(draftId, {
      name: 'Fallback',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    });
    expect(afterSecondReload.getState().crew).toEqual({
      crew: 6,
      passengers: 2,
      marines: 0,
      quartersTons: 36,
    });
    expect(afterSecondReload.getState().bays).toEqual(enriched.bays);
    expect(
      afterSecondReload
        .getState()
        .transporters?.some((line) => /^[^:]*quarters/i.test(line)),
    ).toBe(false);
  });

  it('persists FixedWingSupport bays, ratings, baseChassisFireConWeight, and synced engine edits across reload -> edit -> BLK export', () => {
    const draftId = '71000000-0000-4000-8000-000000000002';
    const { definition, state } = loadCatalogAerospaceState(
      'King Karnov Transport KC-6.json',
      draftId,
    );
    const store = createAerospaceFromFullState({
      ...state,
      transporters: definition.transporters,
      isOmni: true,
    });

    store.getState().setSupportRating('structuralTechRating', 3);
    store.getState().setSupportRating('engineTechRating', 3);
    store.getState().setSupportRating('armorTechRating', 4);
    store.getState().setBaseChassisFireConWeight(5.5);
    store.getState().setAerospaceEngineType(AerospaceEngineType.FUSION);
    store.getState().setSafeThrust(3);

    clearAllAerospaceStores(false);
    const reloaded = hydrateOrCreateAerospace(draftId, {
      name: 'Fallback',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    });

    expect(reloaded.getState()).toMatchObject({
      isFixedWingSupport: true,
      isOmni: true,
      structuralTechRating: 3,
      engineTechRating: 3,
      armorTechRating: 4,
      baseChassisFireConWeight: 5.5,
      aerospaceEngineType: AerospaceEngineType.FUSION,
      engineType: EngineType.STANDARD,
      safeThrust: 3,
      engineRating: 500,
      structuralIntegrity: 3,
    });
    expect(reloaded.getState().bays).toEqual([
      expect.objectContaining({ type: BayType.CARGO, capacity: 59.5 }),
    ]);

    // BLK exporter consumes reloaded bays & synced engine without dropping them
    const blk = exportAerospaceUnit(reloaded.getState());
    expect(blk.success).toBe(true);
    expect(blk.content).toContain('<transporters>');
    expect(blk.content).toContain('cargobay:59.5');
    expect(blk.content).toContain('<engine_type>\n0\n</engine_type>');

    // Post-reload edit updates thrust/rating cleanly without losing earlier edits
    reloaded.getState().setSafeThrust(2);
    expect(reloaded.getState().engineRating).toBe(400);
    expect(reloaded.getState().structuralIntegrity).toBe(2);
    expect(reloaded.getState().armorTechRating).toBe(4);
    expect(reloaded.getState().baseChassisFireConWeight).toBe(5.5);
  });

  it('keeps bay edits reflected in draft fingerprint while leaving absent optional fields omitted', () => {
    const base = createDefaultAerospaceState({
      id: '71000000-0000-4000-8000-000000000003',
      name: 'Fingerprint Check',
      tonnage: 100,
      techBase: TechBase.INNER_SPHERE,
      isSmallCraft: true,
    });
    const persisted = JSON.parse(
      JSON.stringify(pickPersistedAerospaceState(base)),
    ) as Record<string, unknown>;
    expect(persisted).not.toHaveProperty('bays');
    expect(persisted).not.toHaveProperty('armorTechRating');
    expect(persisted).not.toHaveProperty('baseChassisFireConWeight');
    expect(persisted).not.toHaveProperty('transporters');

    const withBays: AerospaceState = {
      ...base,
      bays: [{ type: BayType.CARGO, capacity: 25, doors: 1, bayNumber: 1 }],
    };
    expect(
      getEditorDraftFingerprint({ store: 'aerospace', state: withBays }),
    ).not.toBe(getEditorDraftFingerprint({ store: 'aerospace', state: base }));
  });
});
