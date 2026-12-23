/**
 * Focused pure tests for Fixed-Wing Support (FWS) editor armor figures and
 * pinned MegaMekLab auto-allocation (`fwsEditorArmor.ts`).
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `TestSupportVehicle.java:585-639,773-774` (`maxArmorFactor`, `armorWeightPerPoint`, `getWeightArmor`)
 *   - `TestEntity.java:1127-1168,1196-1197` (`getRawArmorPoints`, `getArmorPoints`, `getMaximumArmorPoints`)
 *   - `Entity.java:13133-13164` (`getArmorWeight`)
 *   - `FixedWingSupport.java:57-114,131-133` (`isSupportVehicle`, `hasBARArmor`)
 *   - `BLKFile.java:484-532` (`loadSVArmor` BAR material vs protection & armor side)
 * - `megameklab` `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `UnitUtil.java:779-780,844-851` (`getMaximumArmorPoints`, `getMaximumArmorTonnage`)
 *   - `ArmorAllocationView.java:243-294` (`raw`, `available`, `wasted`, `kgPerPoint`)
 *   - `SVArmorTab.java:286-355` (`autoAllocateArmor` 30/25/25/20 + Nose remainder)
 * - `mm-data` `50f7efef0c9f775b0258f8283525ed4f906e1985` (canonical FWS BLKs)
 */

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import {
  createDefaultAerospaceState,
  createEmptyAerospaceArmorAllocation,
  type IAerospaceArmorAllocation,
} from '@/unit-editor/aerospaceState';

import {
  autoAllocateFwsArmor,
  getFwsArmorEditorFigures,
  type FwsArmorEditorState,
} from '../fwsEditorArmor';

function makeArcs(
  nose: number,
  leftWing = 0,
  rightWing = 0,
  aft = 0,
): IAerospaceArmorAllocation {
  return {
    [AerospaceLocation.NOSE]: nose,
    [AerospaceLocation.LEFT_WING]: leftWing,
    [AerospaceLocation.RIGHT_WING]: rightWing,
    [AerospaceLocation.AFT]: aft,
  };
}

function makePickState(
  overrides: Partial<FwsArmorEditorState> = {},
): FwsArmorEditorState {
  return {
    tonnage: 50,
    armorType: ArmorTypeEnum.STANDARD,
    armorTonnage: 1,
    armorAllocation: createEmptyAerospaceArmorAllocation(),
    usesBarArmor: true,
    barRating: 6,
    barMaterialRating: undefined,
    armorTechRating: 3,
    armorTypeByArc: undefined,
    ...overrides,
  };
}

describe('getFwsArmorEditorFigures and autoAllocateFwsArmor', () => {
  describe('structural Pick and full AerospaceState compatibility', () => {
    it('accepts a full AerospaceState as well as a minimal structural Pick', () => {
      const fullState = {
        ...createDefaultAerospaceState({
          name: 'Full State FWS',
          tonnage: 50,
          techBase: TechBase.INNER_SPHERE,
          isConventional: true,
          isFixedWingSupport: true,
        }),
        usesBarArmor: true,
        barRating: 6,
        armorTechRating: 3,
        armorTonnage: 1,
        armorAllocation: makeArcs(10, 6, 6, 4),
      };

      const fullFigures = getFwsArmorEditorFigures(fullState);
      const pickFigures = getFwsArmorEditorFigures(
        makePickState({
          tonnage: 50,
          usesBarArmor: true,
          barRating: 6,
          armorTechRating: 3,
          armorTonnage: 1,
          armorAllocation: makeArcs(10, 6, 6, 4),
        }),
      );

      expect(fullFigures).toEqual({
        maximumPoints: 54,
        availablePoints: 26,
        rawPoints: 26,
        maximumTonnage: 2.5,
        kgPerPoint: 38,
        installedTonnage: 1,
      });
      expect(pickFigures).toEqual(fullFigures);
    });
  });

  describe('canonical BAR Fixed-Wing Support figures and pinned auto-allocation', () => {
    it.each([
      // [name, tonnage, bar, atr, armorTonnage, allocPts, maxPts, rawPts, availPts, maxTons, kgPerPt, installedTons, autoAlloc]
      [
        'Boomerang Spotter Plane (0 t valid zero)',
        4.999,
        2,
        3,
        0,
        0,
        8,
        0,
        0,
        0.104,
        13,
        0,
        [0, 0, 0, 0],
      ],
      [
        'Boomerang Spotter Plane (0.104 t small kg max)',
        4.999,
        2,
        3,
        0.104,
        8,
        8,
        8,
        8,
        0.104,
        13,
        0.104,
        [3, 2, 2, 1],
      ],
      ['Jetta Coruna 4X', 35, 2, 3, 1, 39, 39, 76, 39, 1, 13, 1, [14, 9, 9, 7]],
      [
        'S 2772 Airplane',
        130,
        2,
        2,
        1,
        62,
        134,
        62,
        62,
        2.5,
        16,
        1,
        [20, 15, 15, 12],
      ],
      [
        'Colt Medium Fighter',
        40,
        5,
        3,
        1.5,
        44,
        44,
        46,
        44,
        1.5,
        32,
        1.5,
        [14, 11, 11, 8],
      ],
      [
        'Caravan Heavy Transport',
        200,
        6,
        3,
        7,
        184,
        204,
        184,
        184,
        8,
        38,
        7,
        [56, 46, 46, 36],
      ],
      [
        'King Karnov KC-6',
        200,
        7,
        3,
        6,
        133,
        204,
        133,
        133,
        9.5,
        45,
        6,
        [41, 33, 33, 26],
      ],
      [
        'Zugvogel Prime',
        200,
        10,
        4,
        11.5,
        204,
        204,
        205,
        204,
        11.5,
        56,
        11.5,
        [62, 51, 51, 40],
      ],
      [
        'Stork Light Refueling',
        80,
        10,
        3,
        5.5,
        84,
        84,
        87,
        84,
        5.5,
        63,
        5.5,
        [26, 21, 21, 16],
      ],
      [
        'Tsuru VIP Aircraft',
        100,
        10,
        3,
        6.5,
        103,
        104,
        103,
        103,
        7,
        63,
        6.5,
        [33, 25, 25, 20],
      ],
      [
        'Vendetta Medium Fighter',
        60,
        10,
        3,
        3.5,
        55,
        64,
        55,
        55,
        4.5,
        63,
        3.5,
        [18, 13, 13, 11],
      ],
    ] as const)(
      '%s matches pinned MegaMek/MegaMekLab figures and 30/25/25/20 + Nose auto-allocation',
      (
        _name,
        tonnage,
        bar,
        atr,
        armorTonnage,
        allocPts,
        maxPts,
        rawPts,
        availPts,
        maxTons,
        kgPerPt,
        installedTons,
        [nose, leftWing, rightWing, aft],
      ) => {
        const state = makePickState({
          tonnage,
          usesBarArmor: true,
          barRating: bar,
          armorTechRating: atr,
          armorTonnage,
          armorAllocation: makeArcs(allocPts),
        });

        const figures = getFwsArmorEditorFigures(state);
        expect(figures).toEqual({
          maximumPoints: maxPts,
          availablePoints: availPts,
          rawPoints: rawPts,
          maximumTonnage: maxTons,
          kgPerPoint: kgPerPt,
          installedTonnage: installedTons,
        });
        expect(figures.reason).toBeUndefined();

        const allocated = autoAllocateFwsArmor(state);
        expect(allocated).toEqual({
          [AerospaceLocation.NOSE]: nose,
          [AerospaceLocation.LEFT_WING]: leftWing,
          [AerospaceLocation.RIGHT_WING]: rightWing,
          [AerospaceLocation.AFT]: aft,
        });
        expect(nose + leftWing + rightWing + aft).toBe(availPts);
      },
    );

    it('preserves valid zero Tech Rating A (0) and exact IEEE-754 integer kgPerPoint for BAR 9 @ D (57 kg/pt)', () => {
      const bar2TechA = getFwsArmorEditorFigures(
        makePickState({
          tonnage: 50,
          usesBarArmor: true,
          barRating: 2,
          armorTechRating: 0,
          armorTonnage: 1,
          armorAllocation: makeArcs(25),
        }),
      );
      expect(bar2TechA).toEqual({
        maximumPoints: 54,
        availablePoints: 25,
        rawPoints: 25,
        maximumTonnage: 2.5,
        kgPerPoint: 40,
        installedTonnage: 1,
      });

      // 0.057 * 1000 === 56.99999999999999 in binary64; must round to 57 kg/pt.
      const bar9TechD = getFwsArmorEditorFigures(
        makePickState({
          tonnage: 50,
          usesBarArmor: true,
          barRating: 9,
          armorTechRating: 3,
          armorTonnage: 1,
          armorAllocation: makeArcs(17),
        }),
      );
      expect(bar9TechD).toEqual({
        maximumPoints: 54,
        availablePoints: 17,
        rawPoints: 17,
        maximumTonnage: 3.5,
        kgPerPoint: 57,
        installedTonnage: 1,
      });
    });

    it('allocates single-point remainder to Nose and caps over-budget tonnage at maximumPoints', () => {
      // 1 point: floor(0.3)=0, floor(0.25)=0, floor(0.25)=0, floor(0.2)=0 -> remainder 1 goes to Nose.
      const onePoint = autoAllocateFwsArmor(
        makePickState({
          tonnage: 4.999,
          usesBarArmor: true,
          barRating: 2,
          armorTechRating: 3,
          armorTonnage: 0.013,
          armorAllocation: createEmptyAerospaceArmorAllocation(),
        }),
      );
      expect(onePoint).toEqual(makeArcs(1, 0, 0, 0));

      // 10 points: 3/2/2/2 + 1 remainder -> 4/2/2/2 (fighter split would give 3/2/2/1 = 8).
      const tenPoints = autoAllocateFwsArmor(
        makePickState({
          tonnage: 50,
          usesBarArmor: true,
          barRating: 4,
          armorTechRating: 1, // 0.050 t/pt -> 0.5 t = 10 pts
          armorTonnage: 0.5,
          armorAllocation: createEmptyAerospaceArmorAllocation(),
        }),
      );
      expect(tenPoints).toEqual(makeArcs(4, 2, 2, 2));

      // Over-budget tonnage on 80 t (max 84) caps auto-allocation at 84.
      const overCap = autoAllocateFwsArmor(
        makePickState({
          tonnage: 80,
          usesBarArmor: true,
          barRating: 10,
          armorTechRating: 3,
          armorTonnage: 10,
          armorAllocation: createEmptyAerospaceArmorAllocation(),
        }),
      );
      expect(overCap).toEqual(makeArcs(26, 21, 21, 16));
    });
  });

  describe('BAR material vs protection separation and legacy BAR states', () => {
    it('uses explicit barMaterialRating instead of protection barRating for all BAR figures', () => {
      // 50 t FWS, BAR 10 material (0.052 t/pt at Tech F) with protection barRating 5 (would be 0.026 t/pt).
      const state = makePickState({
        tonnage: 50,
        usesBarArmor: true,
        barMaterialRating: 10,
        barRating: 5,
        armorTechRating: 5,
        armorTonnage: 1,
        armorAllocation: makeArcs(16),
      });

      expect(getFwsArmorEditorFigures(state)).toEqual({
        maximumPoints: 54,
        availablePoints: 19,
        rawPoints: 19,
        maximumTonnage: 3,
        kgPerPoint: 52,
        installedTonnage: 1,
      });
      // 19 pts: floor(5.7)=5, floor(4.75)=4, floor(4.75)=4, floor(3.8)=3 -> rem 3 to Nose => 8/4/4/3
      expect(autoAllocateFwsArmor(state)).toEqual(makeArcs(8, 4, 4, 3));
    });

    it('supports explicit barMaterialRating when barRating is omitted and legacy BAR when usesBarArmor is omitted', () => {
      const noProtectionBar = getFwsArmorEditorFigures(
        makePickState({
          tonnage: 50,
          usesBarArmor: true,
          barMaterialRating: 7,
          barRating: undefined,
          armorTechRating: 3,
          armorTonnage: 1,
          armorAllocation: makeArcs(16),
        }),
      );
      expect(noProtectionBar).toEqual({
        maximumPoints: 54,
        availablePoints: 22,
        rawPoints: 22,
        maximumTonnage: 2.5,
        kgPerPoint: 45,
        installedTonnage: 1,
      });

      const legacyBar = getFwsArmorEditorFigures(
        makePickState({
          tonnage: 50,
          usesBarArmor: undefined,
          armorType: ArmorTypeEnum.STANDARD,
          barMaterialRating: undefined,
          barRating: 7,
          armorTechRating: 3,
          armorTonnage: 1,
          armorAllocation: makeArcs(16),
        }),
      );
      expect(legacyBar).toEqual(noProtectionBar);
    });

    it('fails closed on invalid barMaterialRating without falling back to valid barRating', () => {
      for (const badMaterial of [0, 1, 11, 5.5, Number.NaN]) {
        const state = makePickState({
          tonnage: 50,
          usesBarArmor: true,
          barMaterialRating: badMaterial,
          barRating: 6,
          armorTechRating: 3,
          armorTonnage: 1,
          armorAllocation: makeArcs(16),
        });

        const figures = getFwsArmorEditorFigures(state);
        expect(figures.maximumPoints).toBe(54);
        expect(figures.availablePoints).toBeUndefined();
        expect(figures.rawPoints).toBeUndefined();
        expect(figures.maximumTonnage).toBeUndefined();
        expect(figures.kgPerPoint).toBeUndefined();
        expect(figures.installedTonnage).toBeUndefined();
        expect(figures.reason).toBeDefined();
        expect(autoAllocateFwsArmor(state)).toBeNull();
      }
    });

    it('fails closed on contradictory non-BAR state carrying barMaterialRating', () => {
      const state = makePickState({
        tonnage: 50,
        usesBarArmor: false,
        armorType: ArmorTypeEnum.STANDARD,
        barMaterialRating: 6,
        barRating: 10,
        armorTechRating: 3,
        armorTonnage: 1,
        armorAllocation: makeArcs(16),
      });

      const figures = getFwsArmorEditorFigures(state);
      expect(figures.maximumPoints).toBe(54);
      expect(figures.availablePoints).toBeUndefined();
      expect(figures.rawPoints).toBeUndefined();
      expect(figures.maximumTonnage).toBeUndefined();
      expect(figures.kgPerPoint).toBeUndefined();
      expect(figures.installedTonnage).toBeUndefined();
      expect(figures.reason).toMatch(/bar/i);
      expect(autoAllocateFwsArmor(state)).toBeNull();
    });
  });

  describe('non-BAR uniform FWS armor uses supportArmorBudget, side owners, and small kg rounding', () => {
    it.each([
      // [label, tonnage, armorType, armorTonnage, allocPts, maxPts, rawPts, availPts, maxTons, kgPerPt, installedTons]
      [
        '50 t Standard @ 3.0 t (47 avail, NOT 48; installed 16 pts = 1.0 t)',
        50,
        ArmorTypeEnum.STANDARD,
        3,
        16,
        54,
        47,
        47,
        3.5,
        63,
        1,
      ],
      [
        '80 t Standard @ 5.0 t (79 avail, maxTons 5.5 t; installed 84 pts = 5.5 t)',
        80,
        ArmorTypeEnum.STANDARD,
        5,
        84,
        84,
        79,
        79,
        5.5,
        63,
        5.5,
      ],
      [
        '40 t Commercial @ 1.0 t (23 avail, NOT 24; installed 24 pts = 1.0 t)',
        40,
        ArmorTypeEnum.COMMERCIAL,
        1,
        24,
        44,
        23,
        23,
        2,
        42,
        1,
      ],
      [
        '20 t Commercial @ 1.0 t (max 24 needs 1.5 t)',
        20,
        ArmorTypeEnum.COMMERCIAL,
        1,
        12,
        24,
        23,
        23,
        1.5,
        42,
        0.5,
      ],
      [
        '150 t IS Ferro-Fibrous @ 7.5 t (133 avail, NOT 134; maxTons 9.0 t)',
        150,
        ArmorTypeEnum.FERRO_FIBROUS_IS,
        7.5,
        19,
        154,
        133,
        133,
        9,
        56,
        1.5,
      ],
      [
        '100 t Clan Ferro-Fibrous @ 5.5 t (105 raw capped at 104, 1 wasted)',
        100,
        ArmorTypeEnum.FERRO_FIBROUS_CLAN,
        5.5,
        19,
        104,
        105,
        104,
        5.5,
        52,
        1,
      ],
      [
        '4.999 t Small Standard @ 0.125 t (1 avail, max 0.504 t, 1 pt installed 0.063 t)',
        4.999,
        ArmorTypeEnum.STANDARD,
        0.125,
        1,
        8,
        1,
        1,
        0.504,
        63,
        0.063,
      ],
      [
        '4.999 t Small Commercial @ 0.252 t (6 avail, max 0.336 t, 13 pts installed 0.542 t)',
        4.999,
        ArmorTypeEnum.COMMERCIAL,
        0.252,
        13,
        8,
        6,
        6,
        0.336,
        42,
        0.542,
      ],
      [
        '4.999 t Small Heavy FF @ 0.303 t (6 avail, max 0.4 t, 8 pts installed 0.404 t)',
        4.999,
        ArmorTypeEnum.HEAVY_FERRO,
        0.303,
        8,
        8,
        6,
        6,
        0.4,
        50,
        0.404,
      ],
      [
        '5.0 t Medium boundary Standard @ 0.5 t (7 avail, max 1.0 t, 1 pt installed 0.5 t)',
        5,
        ArmorTypeEnum.STANDARD,
        0.5,
        1,
        9,
        7,
        7,
        1,
        63,
        0.5,
      ],
    ] as const)(
      '%s',
      (
        _label,
        tonnage,
        armorType,
        armorTonnage,
        allocPts,
        maxPts,
        rawPts,
        availPts,
        maxTons,
        kgPerPt,
        installedTons,
      ) => {
        const figures = getFwsArmorEditorFigures(
          makePickState({
            tonnage,
            usesBarArmor: false,
            armorType,
            barRating: 10,
            armorTechRating: undefined, // Non-BAR ignores armorTechRating
            armorTonnage,
            armorAllocation: makeArcs(allocPts),
          }),
        );

        expect(figures).toEqual({
          maximumPoints: maxPts,
          availablePoints: availPts,
          rawPoints: rawPts,
          maximumTonnage: maxTons,
          kgPerPoint: kgPerPt,
          installedTonnage: installedTons,
        });
      },
    );

    it('preserves opposite-side Clan vs IS Ferro-Fibrous density and native kg charge on Mixed-Tech IS chassis', () => {
      const mixedBase: Partial<FwsArmorEditorState> = {
        tonnage: 4.999,
        usesBarArmor: false,
        barRating: undefined,
        armorTechRating: undefined,
        techBase: TechBase.INNER_SPHERE,
        techBaseMode: TechBaseMode.MIXED,
        chassisTechBase: TechBase.INNER_SPHERE,
        armorTonnage: 0.416,
        armorAllocation: makeArcs(19),
      };

      const clanFf = getFwsArmorEditorFigures(
        makePickState({
          ...mixedBase,
          armorType: ArmorTypeEnum.FERRO_FIBROUS_CLAN,
        }),
      );
      const isFf = getFwsArmorEditorFigures(
        makePickState({
          ...mixedBase,
          armorType: ArmorTypeEnum.FERRO_FIBROUS_IS,
        }),
      );

      expect(clanFf).toEqual({
        maximumPoints: 8,
        availablePoints: 8,
        rawPoints: 8,
        maximumTonnage: 0.416,
        kgPerPoint: 52,
        installedTonnage: 0.99,
      });
      expect(isFf).toEqual({
        maximumPoints: 8,
        availablePoints: 7,
        rawPoints: 7,
        maximumTonnage: 0.448,
        kgPerPoint: 56,
        installedTonnage: 1.061,
      });
    });
  });

  describe('installedTonnage tracks allocated arcs independently from desired armorTonnage budget', () => {
    it('returns installedTonnage 0 with positive budget and positive installedTonnage with zero budget', () => {
      const zeroAllocated = getFwsArmorEditorFigures(
        makePickState({
          tonnage: 50,
          usesBarArmor: true,
          barRating: 10,
          armorTechRating: 3,
          armorTonnage: 3,
          armorAllocation: createEmptyAerospaceArmorAllocation(),
        }),
      );
      expect(zeroAllocated).toEqual({
        maximumPoints: 54,
        availablePoints: 47,
        rawPoints: 47,
        maximumTonnage: 3.5,
        kgPerPoint: 63,
        installedTonnage: 0,
      });

      const zeroBudget = getFwsArmorEditorFigures(
        makePickState({
          tonnage: 50,
          usesBarArmor: true,
          barRating: 10,
          armorTechRating: 3,
          armorTonnage: 0,
          armorAllocation: makeArcs(16),
        }),
      );
      expect(zeroBudget).toEqual({
        maximumPoints: 54,
        availablePoints: 0,
        rawPoints: 0,
        maximumTonnage: 3.5,
        kgPerPoint: 63,
        installedTonnage: 1.5,
      });
      expect(
        autoAllocateFwsArmor(
          makePickState({
            tonnage: 50,
            usesBarArmor: true,
            barRating: 10,
            armorTechRating: 3,
            armorTonnage: 0,
            armorAllocation: makeArcs(16),
          }),
        ),
      ).toEqual(createEmptyAerospaceArmorAllocation());
    });

    it('fails closed on invalid allocated arc values while retaining valid hull/budget figures', () => {
      for (const badArc of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
        const state = makePickState({
          tonnage: 50,
          usesBarArmor: true,
          barRating: 6,
          armorTechRating: 3,
          armorTonnage: 1,
          armorAllocation: makeArcs(badArc),
        });
        const figures = getFwsArmorEditorFigures(state);
        expect(figures.maximumPoints).toBe(54);
        expect(figures.availablePoints).toBe(26);
        expect(figures.rawPoints).toBe(26);
        expect(figures.maximumTonnage).toBe(2.5);
        expect(figures.kgPerPoint).toBe(38);
        expect(figures.installedTonnage).toBeUndefined();
        expect(figures.reason).toBeDefined();
      }
    });
  });

  describe('fail-closed boundaries preserve hull cap when density or patchwork is unavailable', () => {
    it('fails closed on missing or invalid BAR armorTechRating without falling back to Tech F or structuralTechRating', () => {
      for (const badAtr of [undefined, -1, 6, 2.5, Number.NaN]) {
        const fullState = {
          ...createDefaultAerospaceState({
            name: 'Missing ATR FWS',
            tonnage: 80,
            techBase: TechBase.INNER_SPHERE,
            isConventional: true,
            isFixedWingSupport: true,
          }),
          usesBarArmor: true,
          barRating: 10,
          structuralTechRating: 3,
          armorTechRating: badAtr,
          armorTonnage: 5.5,
          armorAllocation: makeArcs(84),
        };

        const figures = getFwsArmorEditorFigures(fullState);
        expect(figures.maximumPoints).toBe(84);
        expect(figures.availablePoints).toBeUndefined();
        expect(figures.rawPoints).toBeUndefined();
        expect(figures.maximumTonnage).toBeUndefined();
        expect(figures.kgPerPoint).toBeUndefined();
        expect(figures.installedTonnage).toBeUndefined();
        expect(figures.reason).toMatch(/armor tech rating/i);
        expect(autoAllocateFwsArmor(fullState)).toBeNull();
      }
    });

    it('fails closed on missing BAR rating or unsupported BAR x Tech Rating table cells', () => {
      const missingBar = makePickState({
        tonnage: 50,
        usesBarArmor: true,
        barRating: undefined,
        barMaterialRating: undefined,
        armorTechRating: 3,
        armorTonnage: 1,
        armorAllocation: makeArcs(16),
      });
      expect(getFwsArmorEditorFigures(missingBar)).toEqual({
        maximumPoints: 54,
        availablePoints: undefined,
        rawPoints: undefined,
        maximumTonnage: undefined,
        kgPerPoint: undefined,
        installedTonnage: undefined,
        reason: expect.stringMatching(/bar/i),
      });
      expect(autoAllocateFwsArmor(missingBar)).toBeNull();

      for (const [bar, atr] of [
        [10, 0],
        [10, 2],
        [6, 1],
        [4, 0],
      ] as const) {
        const unsupportedCell = makePickState({
          tonnage: 50,
          usesBarArmor: true,
          barRating: bar,
          armorTechRating: atr,
          armorTonnage: 2,
          armorAllocation: makeArcs(16),
        });
        const figures = getFwsArmorEditorFigures(unsupportedCell);
        expect(figures.maximumPoints).toBe(54);
        expect(figures.availablePoints).toBeUndefined();
        expect(figures.rawPoints).toBeUndefined();
        expect(figures.maximumTonnage).toBeUndefined();
        expect(figures.kgPerPoint).toBeUndefined();
        expect(figures.installedTonnage).toBeUndefined();
        expect(figures.reason).toMatch(new RegExp(`BAR ${bar}`, 'i'));
        expect(autoAllocateFwsArmor(unsupportedCell)).toBeNull();
      }
    });

    it('fails closed on patchwork (either ArmorTypeEnum.PATCHWORK or armorTypeByArc present) while preserving hull cap', () => {
      const patchworkCases = [
        makePickState({
          tonnage: 60,
          usesBarArmor: false,
          armorType: ArmorTypeEnum.PATCHWORK,
          armorTonnage: 2,
          armorAllocation: makeArcs(20),
        }),
        makePickState({
          tonnage: 60,
          usesBarArmor: true,
          barRating: 6,
          armorTechRating: 3,
          armorType: ArmorTypeEnum.STANDARD,
          armorTypeByArc: { NOSE: 0, RIGHT_WING: 10, LEFT_WING: 10, AFT: 0 },
          armorTonnage: 2,
          armorAllocation: makeArcs(20),
        }),
      ];

      for (const state of patchworkCases) {
        const figures = getFwsArmorEditorFigures(state);
        expect(figures.maximumPoints).toBe(64);
        expect(figures.availablePoints).toBeUndefined();
        expect(figures.rawPoints).toBeUndefined();
        expect(figures.maximumTonnage).toBeUndefined();
        expect(figures.kgPerPoint).toBeUndefined();
        expect(figures.installedTonnage).toBeUndefined();
        expect(figures.reason).toMatch(/patchwork/i);
        expect(autoAllocateFwsArmor(state)).toBeNull();
      }
    });

    it('fails closed on unrecognized runtime armorType without falling back to Standard', () => {
      const state = makePickState({
        tonnage: 50,
        usesBarArmor: false,
        barRating: undefined,
        armorType: 'UNKNOWN_ARMOR' as ArmorTypeEnum,
        armorTonnage: 2,
        armorAllocation: makeArcs(16),
      });
      const figures = getFwsArmorEditorFigures(state);
      expect(figures.maximumPoints).toBe(54);
      expect(figures.availablePoints).toBeUndefined();
      expect(figures.rawPoints).toBeUndefined();
      expect(figures.maximumTonnage).toBeUndefined();
      expect(figures.kgPerPoint).toBeUndefined();
      expect(figures.installedTonnage).toBeUndefined();
      expect(figures.reason).toBeDefined();
      expect(autoAllocateFwsArmor(state)).toBeNull();
    });

    it('fails closed on invalid armorTonnage while keeping hull cap, density, max tonnage, and installedTonnage', () => {
      for (const badTons of [-0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
        const state = makePickState({
          tonnage: 50,
          usesBarArmor: true,
          barRating: 6,
          armorTechRating: 3,
          armorTonnage: badTons,
          armorAllocation: makeArcs(16),
        });
        const figures = getFwsArmorEditorFigures(state);
        expect(figures.maximumPoints).toBe(54);
        expect(figures.maximumTonnage).toBe(2.5);
        expect(figures.kgPerPoint).toBe(38);
        expect(figures.installedTonnage).toBe(1);
        expect(figures.rawPoints).toBeUndefined();
        expect(figures.availablePoints).toBeUndefined();
        expect(figures.reason).toMatch(/armor tonnage/i);
        expect(autoAllocateFwsArmor(state)).toBeNull();
      }
    });

    it('fails closed completely on invalid non-positive or non-finite hull tonnage', () => {
      for (const badTonnage of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
        const state = makePickState({
          tonnage: badTonnage,
          usesBarArmor: true,
          barRating: 6,
          armorTechRating: 3,
          armorTonnage: 1,
          armorAllocation: makeArcs(16),
        });
        const figures = getFwsArmorEditorFigures(state);
        expect(figures.maximumPoints).toBeUndefined();
        expect(figures.availablePoints).toBeUndefined();
        expect(figures.rawPoints).toBeUndefined();
        expect(figures.maximumTonnage).toBeUndefined();
        expect(figures.kgPerPoint).toBeUndefined();
        expect(figures.installedTonnage).toBeUndefined();
        expect(figures.reason).toBeDefined();
        expect(autoAllocateFwsArmor(state)).toBeNull();
      }
    });
  });
});
