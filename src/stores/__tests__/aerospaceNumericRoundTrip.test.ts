/**
 * Production-path numeric integration tests across the aerospace
 * source -> import/load -> live editor mass -> single-field mutations ->
 * duplicate -> draft/SQLite persistence -> reopen -> BLK export/re-read handoff.
 *
 * Units covered (all pinned `mm-data` `50f7efef0c9f775b0258f8283525ed4f906e1985`,
 * verified against `config/reference-policy/derivation.json` goalPins):
 * - Ahab AHB-443 & Ahab AHB-443b (AeroSpaceFighter; `TestAero`)
 * - King Karnov Transport KC-6 (FixedWingSupport; `TestSupportVehicle`)
 * - Dragonstar Assault Transport (3060) (SmallCraft with complete facts; `TestSmallCraft`)
 *
 * Pinned MegaMek authority (`48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKAeroSpaceFighterFile.java:105-190`, `TestAero.java:510-563,1099-1119`
 * - `BLKFixedWingSupportFile.java:87-172`, `FixedWingSupport.java:131-197`,
 *   `TestSupportVehicle.java:90-91,539-545,768-834`, `Engine.java:453-474,601-604`
 * - `BLKSmallCraftFile.java:68-204`, `SmallCraft.java:128-130,783-796,925-927`,
 *   `TestSmallCraft.java:211-234,361-432,837-855`
 * - `BLKFile.java:858-939,1060-1072,1285-1287,1307-1318`, `TestEntity.java:993-1003`
 * - `ArmorType.java:378,565-664`
 */

import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import {
  EXPECTED_AHAB_443,
  EXPECTED_AHAB_443B,
  EXPECTED_DRAGONSTAR_3060,
  EXPECTED_KING_KARNOV_KC6,
  PINNED_BLKS,
  expectEditorMassMatchesExpectation,
  expectSingleFieldDelta,
  exportBlkAndReRead,
  installAerospaceCatalogFetch,
  loadCanonicalAerospaceState,
  makeMediumLaser,
  makeUnknownEquipment,
  readSourceMassFromBlk,
  sha256Hex,
} from '@/services/units/unitLoaderService/__tests__/aerospaceNumericRoundTrip.fixtures';
import { UnitRepository } from '@/services/units/UnitRepository';
import {
  clearAllAerospaceStores,
  createAerospaceFromFullState,
  duplicateAerospace,
  hydrateOrCreateAerospace,
} from '@/stores/aerospaceStoreRegistry';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import {
  AerospaceCockpitType,
  AerospaceEngineType,
} from '@/types/unit/AerospaceInterfaces';
import { makeSmallCraftCrew } from '@/utils/construction/aerospace/crewCalculations';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';
import { resolveAerospaceSourceArmor } from '@/utils/construction/aerospace/sourceArmor';
import { tonnageDifference } from '@/utils/physical/tonnage';

import {
  importBlkAndLoadThroughPublicLoader,
  serializePersistAndReopenAerospace,
} from './aerospaceNumericRoundTrip.repository.test-helpers';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: {
    getById: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  },
}));

describe('aerospace numeric source -> editor -> save/reopen/export round-trip', () => {
  let restoreFetch: (() => void) | undefined;
  let repository: UnitRepository;
  const getByIdMock = jest.mocked(customUnitApiService.getById);

  beforeEach(() => {
    clearAllAerospaceStores(true);
    localStorage.clear();
    jest.clearAllMocks();
    getSQLiteService({ path: ':memory:' }).initialize();
    repository = new UnitRepository();
    restoreFetch = installAerospaceCatalogFetch();
  });

  afterEach(() => {
    restoreFetch?.();
    clearAllAerospaceStores(true);
    localStorage.clear();
    resetSQLiteService();
  });

  describe('pinned fixture provenance against config/reference/reference-full.jsonl.gz', () => {
    it('matches exact pinned mm-data SHA-256 digests for all tested BLK sources', () => {
      // Each MegaMek reference row records the digest of the source it read.
      const rows = gunzipSync(
        fs.readFileSync(
          path.join(process.cwd(), 'config/reference/reference-full.jsonl.gz'),
        ),
      )
        .toString('utf8')
        .split('\n');

      for (const fixture of [
        PINNED_BLKS.ahab443,
        PINNED_BLKS.ahab443b,
        PINNED_BLKS.kingKarnovKc6,
        PINNED_BLKS.dragonstar3060,
        PINNED_BLKS.intrepid2331,
      ]) {
        expect(sha256Hex(fixture.content)).toBe(fixture.sha256);
        const row = rows.find((line) =>
          line.includes(`"path":${JSON.stringify(fixture.path)}`),
        );
        expect(JSON.parse(row ?? '{}')).toMatchObject({
          path: fixture.path,
          sha256: fixture.sha256,
        });
      }
    });
  });

  describe('Ahab ASF (Ahab AHB-443 and Ahab AHB-443b)', () => {
    it('matches independent TestAero terms, totals, rating, thrust, and 0.01 t boundary across BLK source, BLK import, and canonical public loader', async () => {
      const source = readSourceMassFromBlk(PINNED_BLKS.ahab443.content);
      expect(source.mass.available).toBe(true);
      if (!source.mass.available) return;
      expect(source.mass.terms).toEqual(EXPECTED_AHAB_443.terms);
      expect(source.mass.exact).toBe(EXPECTED_AHAB_443.exact);
      expect(source.mass.rounded).toBe(EXPECTED_AHAB_443.rounded);
      expect(
        tonnageDifference(source.document.tonnage, source.mass.rounded),
      ).toBe(EXPECTED_AHAB_443.remaining);

      const { state: blkState } = await importBlkAndLoadThroughPublicLoader(
        PINNED_BLKS.ahab443.content,
        repository,
        getByIdMock,
        'AHB-443-blk',
      );
      const blkEditorMass = computeAerospaceEditorMass(blkState);
      expect(blkEditorMass.available).toBe(true);
      if (!blkEditorMass.available) return;
      expect(blkEditorMass.verifier).toBe('TestAero');
      expectEditorMassMatchesExpectation(
        blkState,
        blkEditorMass,
        EXPECTED_AHAB_443,
      );

      const canonicalState = await loadCanonicalAerospaceState('ahab-ahb-443');
      const canonicalMass = computeAerospaceEditorMass(canonicalState);
      expect(canonicalMass.available).toBe(true);
      if (!canonicalMass.available) return;
      expectEditorMassMatchesExpectation(
        canonicalState,
        canonicalMass,
        EXPECTED_AHAB_443,
      );

      // Local 0.01 t precision applies at totals/remaining only, never replacing design input or raw terms.
      const fractionalDesignMass = computeAerospaceEditorMass({
        ...blkState,
        tonnage: 90.004,
      });
      expect(fractionalDesignMass.available).toBe(true);
      if (!fractionalDesignMass.available) return;
      expect(fractionalDesignMass.document.tonnage).toBe(90.004);
      expect(fractionalDesignMass.terms).toEqual(EXPECTED_AHAB_443.terms);
      expect(fractionalDesignMass.exact).toBe(90);
      expect(fractionalDesignMass.used).toBe(90);
      expect(fractionalDesignMass.remaining).toBe(
        tonnageDifference(90.004, 90),
      );
      expect(fractionalDesignMass.remaining).toBe(0);
    });

    it('tracks exact raw term and total deltas for isolated single-field live mutations on Ahab AHB-443', async () => {
      const { state: baselineState } =
        await importBlkAndLoadThroughPublicLoader(
          PINNED_BLKS.ahab443.content,
          repository,
          getByIdMock,
          'AHB-443-mut',
        );
      const beforeMass = computeAerospaceEditorMass(baselineState);
      expect(beforeMass.available).toBe(true);
      if (!beforeMass.available) return;

      const cases: readonly {
        readonly label: string;
        readonly mutate: (
          store: ReturnType<typeof createAerospaceStore>,
        ) => void;
        readonly termDeltas: Readonly<Record<string, number>>;
        readonly totalDelta: number;
        readonly stateCheck: (state: typeof baselineState) => void;
      }[] = [
        {
          label: 'safeThrust 5 -> 6 (rating 270 -> 360 Fusion: +18.5t)',
          mutate: (store) => store.getState().setSafeThrust(6),
          termDeltas: { getWeightEngine: 18.5 },
          totalDelta: 18.5,
          stateCheck: (state) => {
            expect(state.safeThrust).toBe(6);
            expect(state.maxThrust).toBe(9);
            expect(state.engineRating).toBe(360);
            expect(state.structuralIntegrity).toBe(9);
          },
        },
        {
          label: 'aerospaceEngineType Fusion -> XL (270 IS XL: 14.5t -> 7.5t)',
          mutate: (store) =>
            store.getState().setAerospaceEngineType(AerospaceEngineType.XL),
          termDeltas: { getWeightEngine: -7 },
          totalDelta: -7,
          stateCheck: (state) => {
            expect(state.engineType).toBe(EngineType.XL_IS);
            expect(state.aerospaceEngineType).toBe(AerospaceEngineType.XL);
            expect(state.engineRating).toBe(270);
            expect(state.safeThrust).toBe(5);
          },
        },
        {
          label:
            'armorType Standard -> IS Ferro-Aluminum (paid 15.5t preserved; allocated 248/17.92 -> 14.0t)',
          mutate: (store) =>
            store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS),
          termDeltas: {},
          totalDelta: 0,
          stateCheck: (state) => {
            expect(state.armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_IS);
            expect(state.armorTonnage).toBe(15.5);
            const mass = computeAerospaceEditorMass(state);
            expect(mass.available).toBe(true);
            if (mass.available) {
              expect(resolveAerospaceSourceArmor(mass.document)).toMatchObject({
                supported: true,
                weight: 15.5,
                allocatedWeight: 14,
                limits: { availablePoints: 277 },
              });
            }
          },
        },
        {
          label:
            'Nose armor 84 -> 100 (+16 pts: paid 15.5t preserved; allocated 16.5t, over-allocated)',
          mutate: (store) =>
            store.getState().setArcArmor(AerospaceLocation.NOSE, 100),
          termDeltas: {},
          totalDelta: 0,
          stateCheck: (state) => {
            expect(state.armorAllocation[AerospaceLocation.NOSE]).toBe(100);
            expect(state.armorTonnage).toBe(15.5);
            const mass = computeAerospaceEditorMass(state);
            expect(mass.available).toBe(true);
            if (mass.available) {
              expect(resolveAerospaceSourceArmor(mass.document)).toMatchObject({
                supported: true,
                weight: 15.5,
                allocatedWeight: 16.5,
                allocatedPoints: 264,
                limits: { availablePoints: 248 },
              });
            }
          },
        },
        {
          label: 'armorTonnage 15.5 -> 16.5 (+1.0t paid armor budget)',
          mutate: (store) => store.getState().setArmorTonnage(16.5),
          termDeltas: { getWeightArmor: 1 },
          totalDelta: 1,
          stateCheck: (state) => {
            expect(state.armorTonnage).toBe(16.5);
          },
        },
        {
          label: 'heatSinks 14 -> 18 (+4.0t)',
          mutate: (store) => store.getState().setHeatSinks(18),
          termDeltas: { getWeightHeatSinks: 4 },
          totalDelta: 4,
          stateCheck: (state) => {
            expect(state.heatSinks).toBe(18);
          },
        },
        {
          label: 'fuelTons 5 -> 7.5 (600 fuel pts, +2.5t)',
          mutate: (store) => store.getState().setFuelTons(7.5),
          termDeltas: { getWeightFuel: 2.5 },
          totalDelta: 2.5,
          stateCheck: (state) => {
            expect(state.fuelTons).toBe(7.5);
            expect(state.fuelPoints).toBe(600);
          },
        },
        {
          label: 'cockpitType Standard (3t) -> Small (2t)',
          mutate: (store) =>
            store.getState().setCockpitType(AerospaceCockpitType.SMALL),
          termDeltas: { getWeightControls: -1 },
          totalDelta: -1,
          stateCheck: (state) => {
            expect(state.cockpitType).toBe(AerospaceCockpitType.SMALL);
          },
        },
        {
          label: 'addEquipment Medium Laser (+1.0t weapon)',
          mutate: (store) =>
            store
              .getState()
              .addEquipment(makeMediumLaser(), AerospaceLocation.NOSE),
          termDeltas: { getWeightWeapon: 1 },
          totalDelta: 1,
          stateCheck: (state) => {
            expect(state.equipment).toHaveLength(
              baselineState.equipment.length + 1,
            );
          },
        },
      ];

      for (const testCase of cases) {
        const store = createAerospaceStore({
          ...baselineState,
          id: `ahab-mut-${testCase.label}`,
        });
        testCase.mutate(store);
        const afterState = store.getState();
        testCase.stateCheck(afterState);
        const afterMass = computeAerospaceEditorMass(afterState);
        expect({
          label: testCase.label,
          available: afterMass.available,
        }).toEqual({ label: testCase.label, available: true });
        if (!afterMass.available) continue;
        expectSingleFieldDelta(
          beforeMass,
          afterMass,
          baselineState.tonnage,
          testCase.termDeltas,
          testCase.totalDelta,
        );
      }
    });

    it('preserves mutated Ahab AHB-443 numbers across duplicate, draft hydrate, SQLite save/reopen, and BLK export/re-read', async () => {
      const { state: baseline } = await importBlkAndLoadThroughPublicLoader(
        PINNED_BLKS.ahab443.content,
        repository,
        getByIdMock,
        'AHB-443-rt-orig',
      );
      const store = createAerospaceFromFullState(baseline);
      store.getState().setAerospaceEngineType(AerospaceEngineType.XL);
      const edited = store.getState();

      const expectedEdited = {
        ...EXPECTED_AHAB_443,
        exact: 83,
        rounded: 83,
        remaining: 7,
        terms: {
          ...EXPECTED_AHAB_443.terms,
          getWeightEngine: 7.5,
        },
      };

      const editedMass = computeAerospaceEditorMass(edited);
      expect(editedMass.available).toBe(true);
      if (!editedMass.available) return;
      expectEditorMassMatchesExpectation(edited, editedMass, expectedEdited);

      // 1. Duplicate
      const dupStore = duplicateAerospace(edited.id, 'Ahab XL Copy');
      expect(dupStore).not.toBeNull();
      const dupState = dupStore!.getState();
      const dupMass = computeAerospaceEditorMass(dupState);
      expect(dupMass.available).toBe(true);
      if (!dupMass.available) return;
      expectEditorMassMatchesExpectation(dupState, dupMass, expectedEdited);

      // 2. Draft persistence + hydrate
      const draftId = edited.id;
      clearAllAerospaceStores(false);
      const hydrated = hydrateOrCreateAerospace(draftId, {
        name: 'Fallback',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      }).getState();
      const hydratedMass = computeAerospaceEditorMass(hydrated);
      expect(hydratedMass.available).toBe(true);
      if (!hydratedMass.available) return;
      expectEditorMassMatchesExpectation(
        hydrated,
        hydratedMass,
        expectedEdited,
      );

      // 3. Serialize -> SQLite UnitRepository -> UnitLoaderService.loadCustomUnit
      const { reopened } = await serializePersistAndReopenAerospace(
        edited,
        repository,
        getByIdMock,
        'custom-ahab-443-xl',
        'AHB-443-XL-saved',
      );
      const reopenedMass = computeAerospaceEditorMass(reopened);
      expect(reopenedMass.available).toBe(true);
      if (!reopenedMass.available) return;
      expectEditorMassMatchesExpectation(
        reopened,
        reopenedMass,
        expectedEdited,
      );

      // 4. BLK export -> BlkParserService -> computeAerospaceConstructionMass & importBLKDefinition
      const blkRoundTrip = await exportBlkAndReRead(reopened);
      expect(blkRoundTrip.mass?.available).toBe(true);
      if (!blkRoundTrip.mass?.available) return;
      expect(blkRoundTrip.mass.terms).toEqual(expectedEdited.terms);
      expect(blkRoundTrip.mass.exact).toBe(expectedEdited.exact);
      expect(blkRoundTrip.mass.rounded).toBe(expectedEdited.rounded);
      expect(
        tonnageDifference(
          blkRoundTrip.document.tonnage,
          blkRoundTrip.mass.rounded,
        ),
      ).toBe(expectedEdited.remaining);
      expect(blkRoundTrip.reimported.success).toBe(true);
    });

    it('preserves Ahab AHB-443b IS Ferro-Aluminum and Heavy Ferro-Aluminum mass across live edit, duplicate, and SQLite save/reopen', async () => {
      const source = readSourceMassFromBlk(PINNED_BLKS.ahab443b.content);
      expect(source.mass.available).toBe(true);
      if (!source.mass.available) return;
      expect(source.mass.terms).toEqual(EXPECTED_AHAB_443B.terms);
      expect(source.mass.exact).toBe(90);
      expect(source.mass.rounded).toBe(90);

      const { state: blkState } = await importBlkAndLoadThroughPublicLoader(
        PINNED_BLKS.ahab443b.content,
        repository,
        getByIdMock,
        'AHB-443b-blk',
      );
      expect(blkState.armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_IS);
      const origMass = computeAerospaceEditorMass(blkState);
      expect(origMass.available).toBe(true);
      if (!origMass.available) return;
      expectEditorMassMatchesExpectation(
        blkState,
        origMass,
        EXPECTED_AHAB_443B,
      );

      // Armor mutation: IS Ferro-Aluminum (15.5t) -> Heavy Ferro-Aluminum preserves paid 15.5t
      // while allocated drops to 14.0t; trimming paid armorTonnage to 14.0t frees 1.5t.
      const store = createAerospaceFromFullState(blkState);
      store.getState().setArmorType(ArmorTypeEnum.HEAVY_FERRO);
      const afterTypeMass = computeAerospaceEditorMass(store.getState());
      expect(afterTypeMass.available).toBe(true);
      if (!afterTypeMass.available) return;
      expect(afterTypeMass.terms.getWeightArmor).toBe(15.5);
      expect(resolveAerospaceSourceArmor(afterTypeMass.document)).toMatchObject(
        {
          supported: true,
          weight: 15.5,
          allocatedWeight: 14,
          limits: { availablePoints: 307 },
        },
      );

      store.getState().setArmorTonnage(14);
      const edited = store.getState();
      const editedMass = computeAerospaceEditorMass(edited);
      expect(editedMass.available).toBe(true);
      if (!editedMass.available) return;
      expectSingleFieldDelta(
        origMass,
        editedMass,
        edited.tonnage,
        { getWeightArmor: -1.5 },
        -1.5,
      );

      const dup = duplicateAerospace(edited.id, 'AHB-443b HF Copy')!.getState();
      const dupMass = computeAerospaceEditorMass(dup);
      expect(dupMass.available).toBe(true);
      if (!dupMass.available) return;
      expect(dupMass.terms).toEqual(editedMass.terms);
      expect(dupMass.used).toBe(88.5);
      expect(dupMass.remaining).toBe(1.5);

      const { reopened } = await serializePersistAndReopenAerospace(
        edited,
        repository,
        getByIdMock,
        'custom-ahab-443b-hf',
        'AHB-443b-HF',
      );
      const reopenedMass = computeAerospaceEditorMass(reopened);
      expect(reopenedMass.available).toBe(true);
      if (!reopenedMass.available) return;
      expect(reopenedMass.terms).toEqual(editedMass.terms);
      expect(reopenedMass.used).toBe(88.5);
      expect(reopenedMass.remaining).toBe(1.5);
    });

    it('exports Ahab AHB-443b Ferro-Aluminum (code 19) and edited Heavy Ferro-Aluminum (code 20) as readable aerospace BLK armor', async () => {
      const { state: blkState } = await importBlkAndLoadThroughPublicLoader(
        PINNED_BLKS.ahab443b.content,
        repository,
        getByIdMock,
        'AHB-443b-blk-exp',
      );
      // EquipmentType.java:104 / BLKFile.java:921: aerospace Ferro-Aluminum is code 19, not Mek Ferro-Fibrous (1).
      const uneditedBlk = await exportBlkAndReRead(blkState);
      expect(uneditedBlk.document.armorType).toBe(19);
      expect(uneditedBlk.mass?.available).toBe(true);
      if (uneditedBlk.mass?.available) {
        expect(uneditedBlk.mass.terms).toEqual(EXPECTED_AHAB_443B.terms);
        expect(uneditedBlk.mass.rounded).toBe(90);
      }

      const store = createAerospaceStore(blkState);
      store.getState().setArmorType(ArmorTypeEnum.HEAVY_FERRO);
      // EquipmentType.java:105: aerospace Heavy Ferro-Aluminum is code 20, not Mek Heavy Ferro (6).
      const editedBlk = await exportBlkAndReRead(store.getState());
      expect(editedBlk.document.armorType).toBe(20);
      expect(editedBlk.mass?.available).toBe(true);
      if (editedBlk.mass?.available) {
        expect(editedBlk.mass.terms.getWeightArmor).toBe(14);
        expect(editedBlk.mass.rounded).toBe(88.5);
      }
    });

    it('distinguishes incomplete thrust, unresolved equipment, and unsupported DropShip BLK without fabricating mass', async () => {
      const canonical = await loadCanonicalAerospaceState('ahab-ahb-443');

      const zeroThrustStore = createAerospaceStore({
        ...canonical,
        id: 'ahab-zero-thrust',
      });
      zeroThrustStore.getState().setSafeThrust(2);
      expect(zeroThrustStore.getState().engineRating).toBe(0);
      const incomplete = computeAerospaceEditorMass(zeroThrustStore.getState());
      expect(incomplete.available).toBe(false);
      if (!incomplete.available) {
        expect(incomplete.status).toBe('incomplete');
        expect(incomplete.terms?.getWeightEngine).toBeUndefined();
      }

      const unknownGearStore = createAerospaceStore({
        ...canonical,
        id: 'ahab-unknown-gear',
      });
      unknownGearStore
        .getState()
        .addEquipment(makeUnknownEquipment(), AerospaceLocation.NOSE);
      const unsupported = computeAerospaceEditorMass(
        unknownGearStore.getState(),
      );
      expect(unsupported.available).toBe(false);
      if (!unsupported.available) {
        expect(unsupported.status).toBe('unsupported');
        expect(unsupported.unresolved).toContain(
          'unmapped-experimental-beam-999',
        );
        expect(unsupported.terms?.getWeightEngine).toBe(14.5);
      }

      const dropshipImport = await importBLKDefinition(
        PINNED_BLKS.dropshipCaspar.content,
      );
      expect(dropshipImport.success).toBe(false);
      if (!dropshipImport.success) {
        expect(dropshipImport.error.message).toMatch(
          /unsupported BLK unit type/i,
        );
      }
    });
  });

  describe('King Karnov Transport KC-6 (FixedWingSupport)', () => {
    it('matches independent TestSupportVehicle source terms on pinned BLK and flags incomplete legacy catalog JSON', async () => {
      const source = readSourceMassFromBlk(PINNED_BLKS.kingKarnovKc6.content);
      expect(source.mass.available).toBe(true);
      if (!source.mass.available) return;
      expect(source.mass.terms).toEqual(EXPECTED_KING_KARNOV_KC6.terms);
      expect(source.mass.exact).toBe(EXPECTED_KING_KARNOV_KC6.exact);
      expect(source.mass.rounded).toBe(EXPECTED_KING_KARNOV_KC6.rounded);
      expect(
        tonnageDifference(source.document.tonnage, source.mass.rounded),
      ).toBe(0);

      const stock = await loadCanonicalAerospaceState(
        'king-karnov-transport-kc-6',
      );
      const stockMass = computeAerospaceEditorMass(stock);
      if (!stockMass.available) throw new Error(stockMass.reason);
      expectEditorMassMatchesExpectation(
        stock,
        stockMass,
        EXPECTED_KING_KARNOV_KC6,
      );
      const catalogMass = computeAerospaceEditorMass({
        ...stock,
        structuralTechRating: undefined,
        engineTechRating: undefined,
        armorTechRating: undefined,
      });
      expect(catalogMass.available).toBe(false);
      if (!catalogMass.available) {
        expect(catalogMass.verifier).toBe('TestSupportVehicle');
        expect(catalogMass.status).toBe('incomplete');
        const codes = catalogMass.gaps.map((g) => g.code);
        expect(codes).toContain('missing-fws-structural-tech-rating');
        expect(codes).toContain('missing-fws-engine-tech-rating');
        expect(codes).toContain('missing-fws-armor-tech-rating');
      }
    });

    it('computes complete live editor mass directly from BLK-imported King Karnov KC-6 state without side-channel options', async () => {
      const { state } = await importBlkAndLoadThroughPublicLoader(
        PINNED_BLKS.kingKarnovKc6.content,
        repository,
        getByIdMock,
        'KC-6-blk',
      );
      expect(state).toMatchObject({
        isFixedWingSupport: true,
        barRating: 7,
        structuralTechRating: 3,
        engineTechRating: 3,
        armorTechRating: 3,
        engineRating: 500,
        safeThrust: 3,
        maxThrust: 5,
        structuralIntegrity: 3,
        transporters: ['cargobay:59.5:1:1::-1:0'],
      });

      const liveMass = computeAerospaceEditorMass(state);
      expect(liveMass.available).toBe(true);
      if (!liveMass.available) return;
      expect(liveMass.verifier).toBe('TestSupportVehicle');
      expectEditorMassMatchesExpectation(
        state,
        liveMass,
        EXPECTED_KING_KARNOV_KC6,
      );
    });

    it('tracks exact raw term and total deltas for isolated single-field live mutations on King Karnov KC-6', async () => {
      const { state: baseline } = await importBlkAndLoadThroughPublicLoader(
        PINNED_BLKS.kingKarnovKc6.content,
        repository,
        getByIdMock,
        'KC-6-mut',
      );
      const beforeMass = computeAerospaceEditorMass(baseline);
      expect(beforeMass.available).toBe(true);
      if (!beforeMass.available) return;

      const cases: readonly {
        readonly label: string;
        readonly mutate: (
          store: ReturnType<typeof createAerospaceStore>,
        ) => void;
        readonly termDeltas: Readonly<Record<string, number>>;
        readonly totalDelta: number;
        readonly stateCheck: (state: typeof baseline) => void;
      }[] = [
        {
          label: 'armorTechRating D(3) -> E(4) (BAR 7: 133*0.04=5.32 -> 5.5t)',
          mutate: (store) =>
            store.getState().setSupportRating('armorTechRating', 4),
          termDeltas: { getWeightArmor: -0.5 },
          totalDelta: -0.5,
          stateCheck: (state) => {
            expect(state.armorTechRating).toBe(4);
          },
        },
        {
          label:
            'safeThrust 3 -> 2 (rating 500 -> 400, SI 3 -> 2, engine 58.5 -> 36.0t)',
          mutate: (store) => store.getState().setSafeThrust(2),
          termDeltas: { getWeightEngine: -22.5 },
          totalDelta: -22.5,
          stateCheck: (state) => {
            expect(state.safeThrust).toBe(2);
            expect(state.maxThrust).toBe(3);
            expect(state.engineRating).toBe(400);
            expect(state.structuralIntegrity).toBe(2);
          },
        },
        {
          label:
            'structuralTechRating D(3) -> E(4) (200*0.15*0.85*1.2*2=61.2 -> 61.5t)',
          mutate: (store) =>
            store.getState().setSupportRating('structuralTechRating', 4),
          termDeltas: { getWeightStructure: -10.5 },
          totalDelta: -10.5,
          stateCheck: (state) => {
            expect(state.structuralTechRating).toBe(4);
          },
        },
        {
          label: 'Nose armor 34 -> 44 (+10 pts, 143*0.045=6.435 -> 6.5t)',
          mutate: (store) =>
            store.getState().setArcArmor(AerospaceLocation.NOSE, 44),
          termDeltas: { getWeightArmor: 0.5 },
          totalDelta: 0.5,
          stateCheck: (state) => {
            expect(state.armorAllocation[AerospaceLocation.NOSE]).toBe(44);
          },
        },
        {
          label:
            'addEquipment Medium Laser on ICE FWS (+1t weapon, +3t HS, +0.5t amp)',
          mutate: (store) =>
            store
              .getState()
              .addEquipment(makeMediumLaser(), AerospaceLocation.NOSE),
          termDeltas: {
            getWeightWeapon: 1,
            getWeightHeatSinks: 3,
            getWeightPowerAmp: 0.5,
          },
          totalDelta: 4.5,
          stateCheck: (state) => {
            expect(state.equipment).toHaveLength(baseline.equipment.length + 1);
          },
        },
      ];

      for (const testCase of cases) {
        const store = createAerospaceStore({
          ...baseline,
          id: `kc6-mut-${testCase.label}`,
        });
        testCase.mutate(store);
        const afterState = store.getState();
        testCase.stateCheck(afterState);
        const afterMass = computeAerospaceEditorMass(afterState);
        expect({
          label: testCase.label,
          available: afterMass.available,
        }).toEqual({ label: testCase.label, available: true });
        if (!afterMass.available) continue;
        expectSingleFieldDelta(
          beforeMass,
          afterMass,
          baseline.tonnage,
          testCase.termDeltas,
          testCase.totalDelta,
        );
      }
    });

    it('preserves mutated King Karnov KC-6 armorTechRating across duplicate, draft hydrate, and SQLite save/reopen', async () => {
      const { state: baseline } = await importBlkAndLoadThroughPublicLoader(
        PINNED_BLKS.kingKarnovKc6.content,
        repository,
        getByIdMock,
        'KC-6-rt-orig',
      );
      const store = createAerospaceFromFullState(baseline);
      store.getState().setSupportRating('armorTechRating', 4);
      const edited = store.getState();

      const expectedEdited = {
        ...EXPECTED_KING_KARNOV_KC6,
        exact: 199.5,
        rounded: 199.5,
        remaining: 0.5,
        terms: {
          ...EXPECTED_KING_KARNOV_KC6.terms,
          getWeightArmor: 5.5,
        },
      };

      const dupState = duplicateAerospace(
        edited.id,
        'KC-6 Tech E Copy',
      )!.getState();
      expect(dupState.armorTechRating).toBe(4);
      expect(dupState.transporters).toEqual(['cargobay:59.5:1:1::-1:0']);

      const draftId = edited.id;
      clearAllAerospaceStores(false);
      const hydrated = hydrateOrCreateAerospace(draftId, {
        name: 'Fallback',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      }).getState();
      expect(hydrated.armorTechRating).toBe(4);
      expect(hydrated.transporters).toEqual(['cargobay:59.5:1:1::-1:0']);

      const { reopened } = await serializePersistAndReopenAerospace(
        edited,
        repository,
        getByIdMock,
        'custom-kc6-tech-e',
        'KC-6-Tech-E',
      );
      expect(reopened.armorTechRating).toBe(4);
      expect(reopened.transporters).toEqual(['cargobay:59.5:1:1::-1:0']);

      for (const candidate of [dupState, hydrated, reopened]) {
        const mass = computeAerospaceEditorMass(candidate);
        expect(mass.available).toBe(true);
        if (mass.available) {
          expectEditorMassMatchesExpectation(candidate, mass, expectedEdited);
        }
      }
    });

    it('exports mutated King Karnov KC-6 armorTechRating (E=4) through BLK export/re-read with 5.5t BAR armor and 199.5t total', async () => {
      const { state: baseline } = await importBlkAndLoadThroughPublicLoader(
        PINNED_BLKS.kingKarnovKc6.content,
        repository,
        getByIdMock,
        'KC-6-blk-exp-orig',
      );
      const store = createAerospaceStore(baseline);
      store.getState().setSupportRating('armorTechRating', 4);
      const { reopened } = await serializePersistAndReopenAerospace(
        store.getState(),
        repository,
        getByIdMock,
        'custom-kc6-blk-exp',
        'KC-6-Blk-Exp',
      );
      expect(reopened.armorTechRating).toBe(4);

      // BLKFile.java:922: armor_tech_rating must reflect live edited armorTechRating (4), not structuralTechRating (3).
      const blkRoundTrip = await exportBlkAndReRead(reopened);
      expect(blkRoundTrip.document.rawTags.armor_tech_rating).toBe('4');
      expect(blkRoundTrip.mass?.available).toBe(true);
      if (blkRoundTrip.mass?.available) {
        expect(blkRoundTrip.mass.terms).toEqual({
          ...EXPECTED_KING_KARNOV_KC6.terms,
          getWeightArmor: 5.5,
        });
        expect(blkRoundTrip.mass.exact).toBe(199.5);
        expect(blkRoundTrip.mass.rounded).toBe(199.5);
        expect(
          tonnageDifference(
            blkRoundTrip.document.tonnage,
            blkRoundTrip.mass.rounded,
          ),
        ).toBe(0.5);
      }
    });

    it('flags missing armorTechRating as incomplete when cleared and preserves undefined across SQLite save/reopen', async () => {
      const { state: baseline } = await importBlkAndLoadThroughPublicLoader(
        PINNED_BLKS.kingKarnovKc6.content,
        repository,
        getByIdMock,
        'KC-6-clear-rating',
      );
      const store = createAerospaceStore(baseline);
      store.getState().setSupportRating('armorTechRating', undefined);
      const cleared = store.getState();

      const mass = computeAerospaceEditorMass(cleared);
      expect(mass.available).toBe(false);
      if (!mass.available) {
        expect(mass.status).toBe('incomplete');
        expect(mass.gaps.map((g) => g.code)).toContain(
          'missing-fws-armor-tech-rating',
        );
      }

      const { reopened } = await serializePersistAndReopenAerospace(
        cleared,
        repository,
        getByIdMock,
        'custom-kc6-cleared',
        'KC-6-Cleared',
      );
      expect(reopened.armorTechRating).toBeUndefined();
      expect(reopened.structuralTechRating).toBe(3);
    });
  });

  describe('Dragonstar Assault Transport (3060) (SmallCraft with complete facts)', () => {
    it('matches independent pinned-Java TestSmallCraft source terms and totals on BLK source', () => {
      const source = readSourceMassFromBlk(PINNED_BLKS.dragonstar3060.content);
      expect(source.mass.available).toBe(true);
      if (!source.mass.available) return;
      expect(source.mass.terms).toEqual(EXPECTED_DRAGONSTAR_3060.terms);
      expect(source.mass.exact).toBe(EXPECTED_DRAGONSTAR_3060.exact);
      expect(source.mass.rounded).toBe(EXPECTED_DRAGONSTAR_3060.rounded);
      expect(
        tonnageDifference(source.document.tonnage, source.mass.rounded),
      ).toBe(0);
    });

    it('preserves SmallCraft designType, lifeBoats, escapePods, and transporters through BLK import and public loader', async () => {
      const { definition, state: blkState } =
        await importBlkAndLoadThroughPublicLoader(
          PINNED_BLKS.dragonstar3060.content,
          repository,
          getByIdMock,
          'Dragonstar-blk-facts',
        );
      // BLKSmallCraftFile.java + BLKFile.java:1308: <designtype>1</designtype> must survive BLK import.
      expect(definition.designType).toBe(1);
      expect(blkState).toMatchObject({
        tonnage: 150,
        safeThrust: 5,
        maxThrust: 8,
        engineRating: 0,
        structuralIntegrity: 6,
        designType: 1,
        lifeBoats: 0,
        escapePods: 0,
      });
      expect(blkState.transporters).toEqual([
        'battlearmorbay:3.0:2:1::-1:0',
        '2ndclassquarters:0.0:0:-1::-1:0',
        'crewquarters:0.0:0:-1::-1:0',
        '1stclassquarters:0.0:0:-1::-1:0',
        'steeragequarters:20.0:0:-1::-1:0',
        'cargobay:4.5:0:6::-1:0',
      ]);
    });

    it('computes complete live editor mass directly from BLK-imported and canonical-loaded Dragonstar state without side-channel options', async () => {
      const { state: blkState } = await importBlkAndLoadThroughPublicLoader(
        PINNED_BLKS.dragonstar3060.content,
        repository,
        getByIdMock,
        'Dragonstar-blk-mass',
      );
      const blkEditorMass = computeAerospaceEditorMass(blkState);
      expect(blkEditorMass.available).toBe(true);
      if (blkEditorMass.available) {
        expect(blkEditorMass.verifier).toBe('TestSmallCraft');
        expectEditorMassMatchesExpectation(
          blkState,
          blkEditorMass,
          EXPECTED_DRAGONSTAR_3060,
        );
      }

      const canonicalState = await loadCanonicalAerospaceState(
        'dragonstar-assault-transport-3060',
      );
      const canonicalMass = computeAerospaceEditorMass(canonicalState);
      expect(canonicalMass.available).toBe(true);
      if (canonicalMass.available) {
        expectEditorMassMatchesExpectation(
          canonicalState,
          canonicalMass,
          EXPECTED_DRAGONSTAR_3060,
        );
      }
    });

    it('tracks exact raw term and total deltas for isolated single-field live mutations on Dragonstar SmallCraft', async () => {
      const { state: baseline } = await importBlkAndLoadThroughPublicLoader(
        PINNED_BLKS.dragonstar3060.content,
        repository,
        getByIdMock,
        'Dragonstar-mut',
      );
      const beforeMass = computeAerospaceEditorMass(baseline);
      expect(beforeMass.available).toBe(true);
      if (!beforeMass.available) return;

      const cases: readonly {
        readonly label: string;
        readonly mutate: (
          store: ReturnType<typeof createAerospaceStore>,
        ) => void;
        readonly termDeltas: Readonly<Record<string, number>>;
        readonly totalDelta: number;
        readonly stateCheck: (state: typeof baseline) => void;
      }[] = [
        {
          label:
            'safeThrust 5 -> 6 (engine +9.5t, free HS 8 -> 9 so HS -1.0t, net +8.5t)',
          mutate: (store) => store.getState().setSafeThrust(6),
          termDeltas: {
            getWeightEngine: 9.5,
            getWeightHeatSinks: -1,
          },
          totalDelta: 8.5,
          stateCheck: (state) => {
            expect(state.safeThrust).toBe(6);
            expect(state.maxThrust).toBe(9);
            expect(state.engineRating).toBe(0);
            expect(state.structuralIntegrity).toBe(6);
          },
        },
        {
          label:
            'structuralIntegrity 6 -> 8 (structure +0.5t, paid armor 16.5t preserved, allocated -0.5t via 4*SI bonus)',
          mutate: (store) => store.getState().setStructuralIntegrity(8),
          termDeltas: {
            getWeightStructure: 0.5,
          },
          totalDelta: 0.5,
          stateCheck: (state) => {
            expect(state.structuralIntegrity).toBe(8);
            expect(state.armorTonnage).toBe(16.5);
            const mass = computeAerospaceEditorMass(state);
            expect(mass.available).toBe(true);
            if (mass.available) {
              expect(resolveAerospaceSourceArmor(mass.document)).toMatchObject({
                supported: true,
                weight: 16.5,
                allocatedWeight: 16,
                limits: { availablePoints: 296 },
              });
            }
          },
        },
        {
          label: 'fuelTons 6 -> 10 (800 pts -> ceilHalf(10*1.02)=10.5t, +4.0t)',
          mutate: (store) => store.getState().setFuelTons(10),
          termDeltas: { getWeightFuel: 4 },
          totalDelta: 4,
          stateCheck: (state) => {
            expect(state.fuelTons).toBe(10);
            expect(state.fuelPoints).toBe(800);
          },
        },
        {
          label: 'heatSinks 20 -> 25 (+5.0t)',
          mutate: (store) => store.getState().setHeatSinks(25),
          termDeltas: { getWeightHeatSinks: 5 },
          totalDelta: 5,
          stateCheck: (state) => {
            expect(state.heatSinks).toBe(25);
          },
        },
        {
          label:
            'Nose armor 86 -> 102 (+16 pts: paid 16.5t preserved; allocated 17.5t, over-allocated)',
          mutate: (store) =>
            store.getState().setArcArmor(AerospaceLocation.NOSE, 102),
          termDeltas: {},
          totalDelta: 0,
          stateCheck: (state) => {
            expect(state.armorAllocation[AerospaceLocation.NOSE]).toBe(102);
            expect(state.armorTonnage).toBe(16.5);
            const mass = computeAerospaceEditorMass(state);
            expect(mass.available).toBe(true);
            if (mass.available) {
              expect(resolveAerospaceSourceArmor(mass.document)).toMatchObject({
                supported: true,
                weight: 16.5,
                allocatedWeight: 17.5,
                allocatedPoints: 304,
                limits: { availablePoints: 288 },
              });
            }
          },
        },
        {
          label: 'armorTonnage 16.5 -> 17.5 (+1.0t paid armor budget)',
          mutate: (store) => store.getState().setArmorTonnage(17.5),
          termDeltas: { getWeightArmor: 1 },
          totalDelta: 1,
          stateCheck: (state) => {
            expect(state.armorTonnage).toBe(17.5);
          },
        },
        {
          label: 'addEquipment Medium Laser (+1.0t weapon)',
          mutate: (store) =>
            store
              .getState()
              .addEquipment(makeMediumLaser(), AerospaceLocation.NOSE),
          termDeltas: { getWeightWeapon: 1 },
          totalDelta: 1,
          stateCheck: (state) => {
            expect(state.equipment).toHaveLength(baseline.equipment.length + 1);
          },
        },
      ];

      for (const testCase of cases) {
        const store = createAerospaceStore({
          ...baseline,
          id: `dragonstar-mut-${testCase.label}`,
        });
        testCase.mutate(store);
        const afterState = store.getState();
        testCase.stateCheck(afterState);
        const afterMass = computeAerospaceEditorMass(afterState);
        expect({
          label: testCase.label,
          available: afterMass.available,
        }).toEqual({ label: testCase.label, available: true });
        if (!afterMass.available) continue;
        expectSingleFieldDelta(
          beforeMass,
          afterMass,
          baseline.tonnage,
          testCase.termDeltas,
          testCase.totalDelta,
        );
      }
    });

    it('preserves mutated Dragonstar SmallCraft across duplicate, draft hydrate, and SQLite save/reopen', async () => {
      const { state: baseline } = await importBlkAndLoadThroughPublicLoader(
        PINNED_BLKS.dragonstar3060.content,
        repository,
        getByIdMock,
        'Dragonstar-rt-orig',
      );
      const store = createAerospaceFromFullState(baseline);
      store.getState().setSafeThrust(6);
      const edited = store.getState();

      const expectedEdited = {
        ...EXPECTED_DRAGONSTAR_3060,
        safeThrust: 6,
        maxThrust: 9,
        exact: 158.5,
        rounded: 158.5,
        remaining: -8.5,
        terms: {
          ...EXPECTED_DRAGONSTAR_3060.terms,
          getWeightEngine: 58.5,
          getWeightHeatSinks: 11,
        },
      };

      const dupState = duplicateAerospace(
        edited.id,
        'Dragonstar 6T Copy',
      )!.getState();
      expect(dupState.transporters).toEqual(edited.transporters);

      const draftId = edited.id;
      clearAllAerospaceStores(false);
      const hydrated = hydrateOrCreateAerospace(draftId, {
        name: 'Fallback',
        tonnage: 100,
        techBase: TechBase.INNER_SPHERE,
        isSmallCraft: true,
      }).getState();
      expect(hydrated.transporters).toEqual(edited.transporters);

      const { reopened } = await serializePersistAndReopenAerospace(
        edited,
        repository,
        getByIdMock,
        'custom-dragonstar-6t',
        'Dragonstar-6T',
      );
      expect(reopened.transporters).toEqual(edited.transporters);

      for (const candidate of [dupState, hydrated, reopened]) {
        const mass = computeAerospaceEditorMass(candidate);
        expect(mass.available).toBe(true);
        if (mass.available) {
          expectEditorMassMatchesExpectation(candidate, mass, expectedEdited);
        }
      }
    });

    it('exports mutated Dragonstar SmallCraft with quarters, bays, designType, life_boat, and escape_pod through BLK export/re-read', async () => {
      const { state: baseline } = await importBlkAndLoadThroughPublicLoader(
        PINNED_BLKS.dragonstar3060.content,
        repository,
        getByIdMock,
        'Dragonstar-blk-exp-orig',
      );
      const store = createAerospaceStore(baseline);
      store.getState().setSafeThrust(6);
      const { reopened } = await serializePersistAndReopenAerospace(
        store.getState(),
        repository,
        getByIdMock,
        'custom-dragonstar-blk-exp',
        'Dragonstar-Blk-Exp',
      );

      // BLKFile.java:858-878,1307-1318: quarters transporters, designType, life_boat, escape_pod must survive BLK export.
      const blkRoundTrip = await exportBlkAndReRead(reopened);
      expect(blkRoundTrip.mass?.available).toBe(true);
      if (blkRoundTrip.mass?.available) {
        expect(blkRoundTrip.mass.terms).toEqual({
          ...EXPECTED_DRAGONSTAR_3060.terms,
          getWeightEngine: 58.5,
          getWeightHeatSinks: 11,
        });
        expect(blkRoundTrip.mass.exact).toBe(158.5);
        expect(blkRoundTrip.mass.rounded).toBe(158.5);
        expect(
          tonnageDifference(
            blkRoundTrip.document.tonnage,
            blkRoundTrip.mass.rounded,
          ),
        ).toBe(-8.5);
      }
      expect(blkRoundTrip.document.designType).toBe(1);
      expect(blkRoundTrip.document.lifeBoat).toBe(0);
      expect(blkRoundTrip.document.escapePod).toBe(0);
    });

    it('honestly marks edited SmallCraft crew as incomplete quarters without fabricating mass and keeps independent partial terms', async () => {
      const { state: baseline } = await importBlkAndLoadThroughPublicLoader(
        PINNED_BLKS.dragonstar3060.content,
        repository,
        getByIdMock,
        'Dragonstar-crew-edit',
      );
      const store = createAerospaceStore(baseline);
      store.getState().setCrew(makeSmallCraftCrew(26, 4, 0));
      const crewEdited = store.getState();

      expect(
        crewEdited.transporters?.some((line) =>
          line.split(':')[0].toLowerCase().includes('quarters'),
        ),
      ).toBe(false);
      expect(crewEdited.transporters).toContain('battlearmorbay:3.0:2:1::-1:0');
      expect(crewEdited.transporters).toContain('cargobay:4.5:0:6::-1:0');

      const mass = computeAerospaceEditorMass(crewEdited);
      expect(mass.available).toBe(false);
      if (!mass.available) {
        expect(mass.verifier).toBe('TestSmallCraft');
        expect(mass.status).toBe('incomplete');
        expect(mass.gaps.map((g) => g.code)).toContain(
          'missing-small-craft-quarters',
        );
        expect(mass.terms?.getWeightQuarters).toBeUndefined();
        expect(mass.terms?.getWeightStructure).toBe(2);
        expect(mass.terms?.getWeightEngine).toBe(49);
        expect(mass.terms?.getWeightWeapon).toBe(14);
      }

      const { reopened } = await serializePersistAndReopenAerospace(
        crewEdited,
        repository,
        getByIdMock,
        'custom-dragonstar-crew-edited',
        'Dragonstar-Crew-Edited',
      );
      expect(reopened.transporters).toEqual(crewEdited.transporters);
      expect(reopened.crew).toEqual(crewEdited.crew);
    });
  });
});
