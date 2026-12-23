/**
 * Focused tests for the single aerospace engine rating, thrust-from-rating,
 * and coupled editor engine identity owner (`engineRating.ts`) and agreement
 * across `aerospaceEngineTons`, `aerospaceState`/`useAerospaceStore`,
 * `importBLKDefinition.aerospace`, and `editorMassMappings`/`editorMassDocument`.
 *
 * Pinned authority (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `BLKAeroSpaceFighterFile.java:110-145`
 *   - `BLKConvFighterFile.java:101-122`
 *   - `BLKFixedWingSupportFile.java:96-106`
 *   - `BLKSmallCraftFile.java:147-152`
 *   - `Aero.java:1861-1874,2513-2515`
 *   - `ConvFighter.java:152-165`
 *   - `FixedWingSupport.java:296-298`
 *   - `SmallCraft.java:128-130,925-927`
 *   - `Engine.java:67-81,409-438,601-604`
 *   - `TestAero.java:369-388,510-519`
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `ASStructureTab.java:253-268`
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { projectAerospaceBlkDefinition } from '@/services/units/importBLKDefinition.aerospace';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { EngineType } from '@/types/construction/EngineType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import {
  AerospaceCockpitType,
  AerospaceEngineType,
  AerospaceSubType,
  type IAerospace,
  type IConventionalFighter,
  type ISmallCraft,
} from '@/types/unit/AerospaceInterfaces';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  aerospaceEngineRatingForDesign as storeRatingForDesign,
  aerospaceEngineTypeForEngine as storeEngineTypeForEngine,
  aerospaceSafeThrustForRating as storeSafeThrustForRating,
  createDefaultAerospaceState,
  engineTypeForAerospaceEngine as storeEngineForAero,
} from '@/unit-editor/aerospaceState';

import { projectAerospaceEditorMassDocument } from '../editorMassDocument';
import { resolveActiveEngineType } from '../editorMassMappings';
import {
  aerospaceEngineRatingForDesign,
  aerospaceEngineTypeForEngine,
  aerospaceSafeThrustForRating,
  computeAerospaceEngineRating,
  computeAerospaceSafeThrustFromRating,
  engineTypeForAerospaceEngine,
  isClanAerospaceChassis,
  normalizeAerospaceEngineRating,
  resolveAerospaceActiveEngineType,
} from '../engineRating';
import { aerospaceEngineTons } from '../sourceWeight';

function makeBlkDoc(overrides: Partial<IBlkDocument>): IBlkDocument {
  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType: 'AeroSpaceFighter',
    mappedUnitType: UnitType.AEROSPACE,
    name: 'Test',
    model: 'T-1',
    year: 3050,
    type: 'IS Level 2',
    motionType: 'Aerodyne',
    tonnage: 50,
    safeThrust: 5,
    heatsinks: 10,
    sinkType: 0,
    fuel: 400,
    engineType: 0,
    armorType: 0,
    armor: [20, 15, 15, 10],
    equipmentByLocation: {},
    rawTags: {},
    ...overrides,
  };
}

function makeFighterUnit(overrides: Partial<IAerospace> = {}): IAerospace {
  return {
    id: 'test-asf',
    name: 'Test ASF',
    chassis: 'Test',
    model: 'T-1',
    year: 3050,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: 2 as never,
    tonnage: 90,
    unitType: UnitType.AEROSPACE,
    motionType: AerospaceMotionType.AERODYNE,
    movement: { safeThrust: 5, maxThrust: 8 },
    fuel: 400,
    structuralIntegrity: 9,
    engineType: 0,
    cockpitType: AerospaceCockpitType.STANDARD,
    heatSinks: 10,
    heatSinkType: 0,
    armorType: 0,
    armorByArc: { nose: 20, leftWing: 15, rightWing: 15, aft: 10 },
    totalArmorPoints: 60,
    hasBombBay: false,
    bombCapacity: 0,
    equipment: [],
    ...overrides,
  } as IAerospace;
}

function makeConvUnit(
  overrides: Partial<IConventionalFighter> = {},
): IConventionalFighter {
  return {
    id: 'test-cf',
    name: 'Test CF',
    chassis: 'Test',
    model: 'CF-1',
    year: 3050,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: 2 as never,
    tonnage: 50,
    unitType: UnitType.CONVENTIONAL_FIGHTER,
    motionType: AerospaceMotionType.AERODYNE,
    movement: { safeThrust: 6, maxThrust: 9 },
    fuel: 480,
    structuralIntegrity: 6,
    engineType: 1,
    heatSinks: 10,
    heatSinkType: 0,
    armorType: 0,
    armorByArc: { nose: 20, leftWing: 15, rightWing: 15, aft: 10 },
    totalArmorPoints: 60,
    hasBombBay: false,
    bombCapacity: 0,
    equipment: [],
    ...overrides,
  } as IConventionalFighter;
}

function makeSmallCraftUnit(overrides: Partial<ISmallCraft> = {}): ISmallCraft {
  return {
    id: 'test-sc',
    name: 'Test SC',
    chassis: 'Test',
    model: 'SC-1',
    year: 3050,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: 2 as never,
    tonnage: 100,
    unitType: UnitType.SMALL_CRAFT,
    motionType: AerospaceMotionType.AERODYNE,
    movement: { safeThrust: 4, maxThrust: 6 },
    fuel: 800,
    structuralIntegrity: 10,
    heatSinks: 10,
    heatSinkType: 0,
    armorType: 41,
    armorByArc: { nose: 20, leftSide: 15, rightSide: 15, aft: 10 },
    totalArmorPoints: 60,
    cargoCapacity: 0,
    equipment: [],
    ...overrides,
  } as ISmallCraft;
}

describe('aerospace engine rating & thrust single owner (MegaMek 48fcb2f64)', () => {
  it('re-exports the exact owner functions through aerospaceState facades', () => {
    expect(storeRatingForDesign).toBe(aerospaceEngineRatingForDesign);
    expect(storeSafeThrustForRating).toBe(aerospaceSafeThrustForRating);
    expect(storeEngineTypeForEngine).toBe(aerospaceEngineTypeForEngine);
    expect(storeEngineForAero).toBe(engineTypeForAerospaceEngine);
  });

  it('agrees across owner, store, BLK import, and aerospaceEngineTons on standard & large ASF examples', () => {
    // Ahab AHB-443: 90t, safeThrust 5, Standard Fusion -> rating 270, 14.5t
    const ahabDesign = {
      aerospaceSubType: AerospaceSubType.AEROSPACE_FIGHTER,
      tonnage: 90,
      safeThrust: 5,
      cockpitType: AerospaceCockpitType.STANDARD,
    };
    expect(
      computeAerospaceEngineRating({
        family: 'aerospaceFighter',
        tonnage: 90,
        safeThrust: 5,
      }),
    ).toBe(270);
    expect(aerospaceEngineRatingForDesign(ahabDesign)).toBe(270);
    expect(
      aerospaceSafeThrustForRating({ ...ahabDesign, engineRating: 270 }),
    ).toBe(5);
    expect(
      aerospaceEngineTons({
        family: 'aerospaceFighter',
        tonnage: 90,
        safeThrust: 5,
        engineType: EngineType.STANDARD,
        primitiveCockpit: false,
      }),
    ).toBe(14.5);
    const ahabProjected = projectAerospaceBlkDefinition(
      makeBlkDoc({ tonnage: 90, safeThrust: 5 }),
      makeFighterUnit({
        tonnage: 90,
        movement: { safeThrust: 5, maxThrust: 8 },
      }),
    );
    expect(ahabProjected.engine).toEqual({ type: 'FUSION', rating: 270 });

    // Large engine (>400): 100t ASF at 7T -> rating 500, 462.5t (no bogus 400 cap)
    const largeAsf = {
      aerospaceSubType: AerospaceSubType.AEROSPACE_FIGHTER,
      tonnage: 100,
      safeThrust: 7,
      cockpitType: AerospaceCockpitType.STANDARD,
    };
    expect(
      computeAerospaceEngineRating({
        family: 'aerospaceFighter',
        tonnage: 100,
        safeThrust: 7,
      }),
    ).toBe(500);
    expect(aerospaceEngineRatingForDesign(largeAsf)).toBe(500);
    expect(
      aerospaceSafeThrustForRating({ ...largeAsf, engineRating: 500 }),
    ).toBe(7);
    expect(
      aerospaceEngineTons({
        family: 'aerospaceFighter',
        tonnage: 100,
        safeThrust: 7,
        engineType: EngineType.STANDARD,
        primitiveCockpit: false,
      }),
    ).toBe(462.5);

    // Boundary safeThrust <= 2: raw Java is 0 (T=2) or negative (T=1); store clamps >= 0; engineTons undefined
    expect(
      computeAerospaceEngineRating({
        family: 'aerospaceFighter',
        tonnage: 50,
        safeThrust: 2,
      }),
    ).toBe(0);
    expect(
      computeAerospaceEngineRating({
        family: 'aerospaceFighter',
        tonnage: 50,
        safeThrust: 1,
      }),
    ).toBe(-50);
    expect(
      aerospaceEngineRatingForDesign({
        ...ahabDesign,
        tonnage: 50,
        safeThrust: 1,
      }),
    ).toBe(0);
    const invalidThrustBlk = projectAerospaceBlkDefinition(
      makeBlkDoc({ tonnage: 50, safeThrust: 1 }),
      makeFighterUnit({
        tonnage: 50,
        movement: { safeThrust: 1, maxThrust: 2 },
      }),
    );
    expect(invalidThrustBlk.engine).toEqual({ type: 'FUSION' });
    expect(
      aerospaceEngineTons({
        family: 'aerospaceFighter',
        tonnage: 50,
        safeThrust: 2,
        engineType: EngineType.STANDARD,
        primitiveCockpit: false,
      }),
    ).toBeUndefined();
  });

  it('agrees across owner, store, BLK import, and aerospaceEngineTons on primitive ASF examples', () => {
    // Firebird FR-1: 45t, 5T, primitive -> (5 - 2) * 45 = 135; round(135 * 1.2) = 162 -> ceil5 165 -> 6.0t
    const firebird = {
      aerospaceSubType: AerospaceSubType.AEROSPACE_FIGHTER,
      tonnage: 45,
      safeThrust: 5,
      cockpitType: AerospaceCockpitType.PRIMITIVE,
    };
    expect(
      computeAerospaceEngineRating({
        family: 'aerospaceFighter',
        tonnage: 45,
        safeThrust: 5,
        primitiveCockpit: true,
      }),
    ).toBe(165);
    expect(aerospaceEngineRatingForDesign(firebird)).toBe(165);
    expect(
      aerospaceSafeThrustForRating({ ...firebird, engineRating: 165 }),
    ).toBe(5);
    expect(
      aerospaceEngineTons({
        family: 'aerospaceFighter',
        tonnage: 45,
        safeThrust: 5,
        engineType: EngineType.STANDARD,
        primitiveCockpit: true,
      }),
    ).toBe(6);
    const firebirdBlk = projectAerospaceBlkDefinition(
      makeBlkDoc({
        tonnage: 45,
        safeThrust: 5,
        cockpitType: 3,
        rawTags: { cockpit_type: '3' },
      }),
      makeFighterUnit({
        tonnage: 45,
        movement: { safeThrust: 5, maxThrust: 8 },
        cockpitType: AerospaceCockpitType.PRIMITIVE,
      }),
    );
    expect(firebirdBlk.engine).toEqual({ type: 'FUSION', rating: 165 });

    // Exact multiple of 5 after 1.2x: 25t / 3T -> 25 * 1.2 = 30 -> 30 -> 1.0t; inverse 30/1.2 = 25 -> 3T
    expect(
      computeAerospaceEngineRating({
        family: 'aerospaceFighter',
        tonnage: 25,
        safeThrust: 3,
        primitiveCockpit: true,
      }),
    ).toBe(30);
    expect(
      computeAerospaceSafeThrustFromRating({
        family: 'aerospaceFighter',
        tonnage: 25,
        engineRating: 30,
        primitiveCockpit: true,
      }),
    ).toBe(3);
    expect(
      aerospaceEngineTons({
        family: 'aerospaceFighter',
        tonnage: 25,
        safeThrust: 3,
        engineType: EngineType.STANDARD,
        primitiveCockpit: true,
      }),
    ).toBe(1);
  });

  it('agrees across owner, store, BLK import, and aerospaceEngineTons on ConvFighter examples', () => {
    // Bluehawk MSF-42: 50t, 6T -> rating 300; ICE 38t, shielded Standard 28.5t
    const cfDesign = {
      aerospaceSubType: AerospaceSubType.CONVENTIONAL_FIGHTER,
      tonnage: 50,
      safeThrust: 6,
      cockpitType: AerospaceCockpitType.STANDARD,
    };
    expect(
      computeAerospaceEngineRating({
        family: 'conventionalFighter',
        tonnage: 50,
        safeThrust: 6,
      }),
    ).toBe(300);
    expect(aerospaceEngineRatingForDesign(cfDesign)).toBe(300);
    expect(
      aerospaceSafeThrustForRating({ ...cfDesign, engineRating: 300 }),
    ).toBe(6);
    expect(
      aerospaceEngineTons({
        family: 'conventionalFighter',
        tonnage: 50,
        safeThrust: 6,
        engineType: EngineType.ICE,
      }),
    ).toBe(38);
    expect(
      aerospaceEngineTons({
        family: 'conventionalFighter',
        tonnage: 50,
        safeThrust: 6,
        engineType: EngineType.STANDARD,
      }),
    ).toBe(28.5);
    const cfBlk = projectAerospaceBlkDefinition(
      makeBlkDoc({
        unitType: 'ConvFighter',
        mappedUnitType: UnitType.CONVENTIONAL_FIGHTER,
        tonnage: 50,
        safeThrust: 6,
        engineType: 1,
      }),
      makeConvUnit({ tonnage: 50, movement: { safeThrust: 6, maxThrust: 9 } }),
    );
    expect(cfBlk.engine).toEqual({ type: 'ICE', rating: 300 });
  });

  it('agrees across owner, store, BLK import, and aerospaceEngineTons on SmallCraft examples', () => {
    const scDesign = {
      aerospaceSubType: AerospaceSubType.SMALL_CRAFT,
      tonnage: 100,
      safeThrust: 4,
      cockpitType: AerospaceCockpitType.STANDARD,
    };
    expect(
      computeAerospaceEngineRating({ family: 'smallCraft' }),
    ).toBeUndefined();
    expect(aerospaceEngineRatingForDesign(scDesign)).toBe(0);
    expect(normalizeAerospaceEngineRating('smallCraft', 400)).toBe(0);
    expect(
      aerospaceSafeThrustForRating({ ...scDesign, engineRating: 400 }),
    ).toBe(4);
    expect(
      aerospaceEngineTons({
        family: 'smallCraft',
        tonnage: 100,
        safeThrust: 4,
        clan: false,
        originalBuildYear: 3050,
      }),
    ).toBe(26);
    const scBlk = projectAerospaceBlkDefinition(
      makeBlkDoc({
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        tonnage: 100,
        safeThrust: 4,
        armorType: 41,
      }),
      makeSmallCraftUnit(),
    );
    expect(scBlk.engine).toEqual({ type: 'ICE' });
  });

  it('agrees across owner, store, BLK import, and aerospaceEngineTons on FixedWingSupport examples', () => {
    // Boomerang Spotter Plane: 4.999t, 4T -> fractional rating 19.996; King Karnov: 200t, 3T -> 500 cap
    const boomerang = {
      aerospaceSubType: AerospaceSubType.CONVENTIONAL_FIGHTER,
      isFixedWingSupport: true,
      tonnage: 4.999,
      safeThrust: 4,
      cockpitType: AerospaceCockpitType.STANDARD,
    };
    expect(
      computeAerospaceEngineRating({
        family: 'fixedWingSupport',
        tonnage: 4.999,
        safeThrust: 4,
      }),
    ).toBeCloseTo(4.999 * 4, 8);
    expect(aerospaceEngineRatingForDesign(boomerang)).toBeCloseTo(4.999 * 4, 8);
    expect(
      aerospaceSafeThrustForRating({
        ...boomerang,
        engineRating: 4.999 * 4,
      }),
    ).toBe(4);
    const boomBlk = projectAerospaceBlkDefinition(
      makeBlkDoc({
        unitType: 'FixedWingSupport',
        mappedUnitType: UnitType.CONVENTIONAL_FIGHTER,
        tonnage: 4.999,
        safeThrust: 4,
        engineType: 1,
      }),
      makeConvUnit({
        tonnage: 4.999,
        movement: { safeThrust: 4, maxThrust: 6 },
        isFixedWingSupport: true,
      }),
    );
    expect(boomBlk.engine).toEqual({ type: 'ICE', rating: 4.999 * 4 });

    expect(
      computeAerospaceEngineRating({
        family: 'fixedWingSupport',
        tonnage: 200,
        safeThrust: 3,
      }),
    ).toBe(500);
    expect(normalizeAerospaceEngineRating('fixedWingSupport', 700)).toBe(500);
    expect(
      computeAerospaceSafeThrustFromRating({
        family: 'fixedWingSupport',
        tonnage: 200,
        engineRating: 700,
      }),
    ).toBe(2);
    expect(aerospaceEngineTons({ family: 'fixedWingSupport' })).toBeUndefined();
  });

  describe('pinned-Java edge parity between aerospaceEngineTons and engineRating owner', () => {
    // BLKAeroSpaceFighterFile.java:133: (SafeThrust - 2) * (int) a.getWeight()
    it('truncates fractional ASF tonnage in aerospaceEngineTons instead of ceiling raw fractional rating', () => {
      // (5 - 2) * trunc(45.5) = 135 -> 4.5t (old Math.ceil(136.5/5)*5 = 140 -> 5.0t)
      expect(
        aerospaceEngineTons({
          family: 'aerospaceFighter',
          tonnage: 45.5,
          safeThrust: 5,
          engineType: EngineType.STANDARD,
          primitiveCockpit: false,
        }),
      ).toBe(4.5);
    });

    // BLKConvFighterFile.java:118: SafeThrust * (int) a.getWeight()
    it('truncates fractional ConvFighter tonnage in aerospaceEngineTons', () => {
      // 5 * trunc(45.5) = 225 -> 10.0t * 1.5 shielding = 15.0t (old 45.5 * 5 = 227.5 -> undefined)
      expect(
        aerospaceEngineTons({
          family: 'conventionalFighter',
          tonnage: 45.5,
          safeThrust: 5,
          engineType: EngineType.STANDARD,
        }),
      ).toBe(15);
    });

    // BLKAeroSpaceFighterFile.java:133-141: ceil-to-5 applies only to primitive fighters
    it('does not ceil non-primitive sub-10 ASF ratings up to 10 in aerospaceEngineTons', () => {
      // (3 - 2) * 7 = 7 (< 10) -> undefined (old Math.ceil(7/5)*5 = 10 -> 0.5t)
      expect(
        aerospaceEngineTons({
          family: 'aerospaceFighter',
          tonnage: 7,
          safeThrust: 3,
          engineType: EngineType.STANDARD,
          primitiveCockpit: false,
        }),
      ).toBeUndefined();
    });

    // BLKConvFighterFile.java:118: ConvFighter has no primitive cockpit rating multiplier
    it('keeps ConvFighter forward and inverse rating symmetric even with stale PRIMITIVE cockpitType', () => {
      const staleConv = {
        aerospaceSubType: AerospaceSubType.CONVENTIONAL_FIGHTER,
        tonnage: 50,
        safeThrust: 5,
        cockpitType: AerospaceCockpitType.PRIMITIVE,
      };
      const rating = aerospaceEngineRatingForDesign(staleConv);
      expect(rating).toBe(250);
      expect(
        aerospaceSafeThrustForRating({ ...staleConv, engineRating: rating }),
      ).toBe(5);
    });
  });
});

describe('coupled editor engine identity single owner', () => {
  it('agrees across aerospaceEngineTypeForEngine, engineTypeForAerospaceEngine, resolveAerospaceActiveEngineType, and editorMassDocument', () => {
    expect(isClanAerospaceChassis({ techBase: TechBase.CLAN })).toBe(true);
    expect(isClanAerospaceChassis({ techBase: TechBase.INNER_SPHERE })).toBe(
      false,
    );
    expect(
      isClanAerospaceChassis({
        techBase: TechBase.INNER_SPHERE,
        techBaseMode: TechBaseMode.MIXED,
        chassisTechBase: TechBase.CLAN,
      }),
    ).toBe(true);
    expect(
      isClanAerospaceChassis({
        techBase: TechBase.CLAN,
        techBaseMode: TechBaseMode.MIXED,
        chassisTechBase: TechBase.INNER_SPHERE,
      }),
    ).toBe(false);

    // Coupled exact engine types preserve identity through editorMassMappings & document projection
    for (const [engineType, expectedAero, expectedCode] of [
      [EngineType.STANDARD, AerospaceEngineType.FUSION, 0],
      [EngineType.LIGHT, AerospaceEngineType.FUSION, 4],
      [EngineType.XXL, AerospaceEngineType.FUSION, 3],
      [EngineType.FISSION, AerospaceEngineType.FUSION, 7],
      [EngineType.XL_IS, AerospaceEngineType.XL, 2],
      [EngineType.XL_CLAN, AerospaceEngineType.XL, 2],
      [EngineType.COMPACT, AerospaceEngineType.COMPACT_FUSION, 5],
      [EngineType.ICE, AerospaceEngineType.ICE, 1],
      [EngineType.FUEL_CELL, AerospaceEngineType.FUEL_CELL, 6],
    ] as const) {
      expect(aerospaceEngineTypeForEngine(engineType)).toBe(expectedAero);
      expect(
        resolveAerospaceActiveEngineType(
          { engineType, aerospaceEngineType: expectedAero },
          false,
        ),
      ).toBe(engineType);
      expect(
        resolveActiveEngineType(
          { engineType, aerospaceEngineType: expectedAero },
          false,
        ),
      ).toBe(engineType);

      const store = createAerospaceStore(
        createDefaultAerospaceState({
          name: 'Engine Identity Check',
          tonnage: 50,
          techBase: TechBase.INNER_SPHERE,
        }),
      );
      store.getState().setEngineType(engineType);
      expect(store.getState().aerospaceEngineType).toBe(expectedAero);
      const projected = projectAerospaceEditorMassDocument(store.getState());
      expect(projected.document?.engineType).toBe(expectedCode);
    }

    // Diverged legacy draft pair prefers construction-canonical aerospaceEngineType
    expect(
      resolveAerospaceActiveEngineType(
        {
          engineType: EngineType.STANDARD,
          aerospaceEngineType: AerospaceEngineType.XL,
        },
        true,
      ),
    ).toBe(EngineType.XL_CLAN);
    expect(
      resolveAerospaceActiveEngineType(
        {
          engineType: EngineType.XL_CLAN,
          aerospaceEngineType: AerospaceEngineType.FUSION,
        },
        true,
      ),
    ).toBe(EngineType.STANDARD);
    expect(
      engineTypeForAerospaceEngine(AerospaceEngineType.XL, {
        techBase: TechBase.INNER_SPHERE,
        engineType: EngineType.XL_CLAN,
      }),
    ).toBe(EngineType.XL_CLAN);
  });
});
