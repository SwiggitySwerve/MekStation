/**
 * Phase 2.1 — independent construction mass and legality examples.
 *
 * Every expected value below is hand-worked from pinned MegaMek
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587 (config/reference-policy/derivation.json
 * goalPins.megamek); none is read back from production code. Citations are
 * megamek/src/megamek/common/<path>:<line> at that SHA:
 *
 *  [ENG-TABLE]  equipment/Engine.java:67-81    ENGINE_RATINGS, indexed rating/5
 *  [ENG-MULT]   equipment/Engine.java:409-438  ICE x2, XL x0.5, Light x0.75,
 *                                              XXL /3, then round (half ton)
 *  [ENG-TANK]   equipment/Engine.java:440-448  tank fusion/fission x1.5 after
 *                                              rounding; hover min 20% of tonnage
 *  [HS-FREE]    equipment/Engine.java:480-494  weight-free sinks: fusion 10,
 *                                              fission 5, fuel cell 1, else 0
 *  [HS-WT]      verifier/TestMek.java:276-291  heatSinks - weightFree
 *  [HS-MIN]     verifier/TestMek.java:749-755  invalid when count < weightFree
 *  [GYRO]       verifier/TestMek.java:249-263  ceil(rating/100) x type, ceil half
 *  [COCKPIT]    verifier/TestMek.java:225-247  standard/industrial (default) 3 t
 *  [STRUCT]     verifier/Structure.java:65-109 standard t/10, endo t/20,
 *                                              industrial t/5, ceilMaxHalf
 *  [ARMOR]      verifier/TestEntity.java:588-598 points / multiplier / 16, ceil
 *  [FF]         equipment/ArmorType.java:416-417 IS ferro-fibrous multiplier 1.12
 *  [CEIL]       verifier/TestXMLOption.java:265-285 engine/structure/armor/
 *                                              controls/gyro ceilings HALF_TON
 *  [OVERWEIGHT] verifier/TestEntity.java:1078-1087 invalid when sum > tonnage
 *
 * Published-rule page citations are not given: no rulebook page was verified
 * for this wave, so the pinned reference is the sole source.
 */

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { calculateArmorWeight } from '@/utils/construction/armorCalculations';
import { type MechBuildConfig } from '@/utils/construction/constructionRules/types';
import { validateConstruction } from '@/utils/construction/constructionRules/validation';
import { calculateEngineWeight } from '@/utils/construction/engineCalculations';
import { calculateGyroWeight } from '@/utils/construction/gyroCalculations';
import { calculateStructureWeight } from '@/utils/construction/structureCalculations';
import { computeVehicleEngineWeight } from '@/utils/construction/vehicle/engine';
import {
  computeVehicleStructureWeight,
  VehicleStructureType,
} from '@/utils/construction/vehicle/structure';

const STEP = {
  structure: 'Internal Structure',
  engine: 'Engine',
  gyro: 'Gyro',
  cockpit: 'Cockpit',
  heatSinks: 'Heat Sinks',
  armor: 'Armor',
} as const;

function stepWeights(config: MechBuildConfig): Record<string, number> {
  const result = validateConstruction(config);
  return Object.fromEntries(result.steps.map((s) => [s.name, s.weight]));
}

/**
 * Example A: 50 t, Standard fusion 200, standard structure/gyro/cockpit,
 * 10 single heat sinks, 160 points standard armor.
 *  engine    ENGINE_RATINGS[40] = 8.5                      [ENG-TABLE]
 *  structure 50/10 = 5.0                                   [STRUCT]
 *  gyro      ceil(200/100) = 2 -> 2.0                      [GYRO]
 *  cockpit   3.0                                           [COCKPIT]
 *  sinks     10 - 10 = 0                                   [HS-FREE][HS-WT]
 *  armor     160/16 = 10.0                                 [ARMOR]
 *  total     28.5, remaining 21.5
 */
const EXAMPLE_A: MechBuildConfig = {
  tonnage: 50,
  engineRating: 200,
  engineType: EngineType.STANDARD,
  gyroType: GyroType.STANDARD,
  internalStructureType: InternalStructureType.STANDARD,
  armorType: ArmorTypeEnum.STANDARD,
  totalArmorPoints: 160,
  cockpitType: CockpitType.STANDARD,
  heatSinkType: HeatSinkType.SINGLE,
  totalHeatSinks: 10,
  jumpMP: 0,
};

/**
 * Example B: same tonnage and total as A, different components.
 *  engine    XL 250: ENGINE_RATINGS[50] = 12.5 x 0.5 = 6.25 -> 6.5 [ENG-MULT]
 *  structure endo steel 50/20 = 2.5                        [STRUCT]
 *  gyro      ceil(250/100) = 3 -> 3.0                      [GYRO]
 *  cockpit   3.0                                           [COCKPIT]
 *  sinks     14 - 10 = 4.0                                 [HS-WT]
 *  armor     152/16 = 9.5                                  [ARMOR]
 *  total     28.5, remaining 21.5
 */
const EXAMPLE_B: MechBuildConfig = {
  ...EXAMPLE_A,
  engineRating: 250,
  engineType: EngineType.XL_IS,
  internalStructureType: InternalStructureType.ENDO_STEEL_IS,
  totalArmorPoints: 152,
  totalHeatSinks: 14,
};

describe('Phase 2.1 construction mass — independent BattleMech examples', () => {
  it('Example A components and total match the hand-worked values', () => {
    const result = validateConstruction(EXAMPLE_A);
    expect(stepWeights(EXAMPLE_A)).toMatchObject({
      [STEP.structure]: 5,
      [STEP.engine]: 8.5,
      [STEP.gyro]: 2,
      [STEP.cockpit]: 3,
      [STEP.heatSinks]: 0,
      [STEP.armor]: 10,
    });
    expect(result.totalWeight).toBe(28.5);
    expect(result.remainingTonnage).toBe(21.5);
    expect(result.isValid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('Example B reaches the same total as A with different components', () => {
    const a = validateConstruction(EXAMPLE_A);
    const b = validateConstruction(EXAMPLE_B);
    expect(stepWeights(EXAMPLE_B)).toMatchObject({
      [STEP.structure]: 2.5,
      [STEP.engine]: 6.5,
      [STEP.gyro]: 3,
      [STEP.cockpit]: 3,
      [STEP.heatSinks]: 4,
      [STEP.armor]: 9.5,
    });
    expect(b.totalWeight).toBe(28.5);
    expect(b.totalWeight).toBe(a.totalWeight);
    expect(b.remainingTonnage).toBe(a.remainingTonnage);
    expect(b.isValid).toBe(true);
    // The equal total must not come from equal parts: four of six differ.
    const wa = stepWeights(EXAMPLE_A);
    const wb = stepWeights(EXAMPLE_B);
    const differing = Object.values(STEP).filter((n) => wa[n] !== wb[n]);
    expect(differing.sort()).toEqual(
      [
        STEP.armor,
        STEP.engine,
        STEP.gyro,
        STEP.heatSinks,
        STEP.structure,
      ].sort(),
    );
  });
});

describe('Phase 2.1 construction mass — half-ton rounding edges', () => {
  it.each([
    // [ENG-TABLE][ENG-MULT][CEIL]
    ['XL 250: 12.5 x 0.5 = 6.25 -> 6.5', 250, EngineType.XL_IS, 6.5],
    ['XXL 300: 19.0 / 3 = 6.33 -> 6.5', 300, EngineType.XXL, 6.5],
    ['Light 255: 13.0 x 0.75 = 9.75 -> 10.0', 255, EngineType.LIGHT, 10],
    ['Light 245: 12.0 x 0.75 = 9.0 exact', 245, EngineType.LIGHT, 9],
    ['ICE 200: 8.5 x 2 = 17.0', 200, EngineType.ICE, 17],
    ['Standard 300: table 19.0', 300, EngineType.STANDARD, 19],
  ])('engine %s', (_label, rating, type, expected) => {
    expect(calculateEngineWeight(rating, type)).toBe(expected);
  });

  it.each([
    // [GYRO][CEIL]: the rating ceiling is per hundred, then the type multiplier.
    ['standard 201: ceil(2.01) = 3', 201, GyroType.STANDARD, 3],
    ['XL 250: 3 / 2 = 1.5', 250, GyroType.XL, 1.5],
    ['XL 350: 4 / 2 = 2.0', 350, GyroType.XL, 2],
    ['compact 250: 3 x 1.5 = 4.5', 250, GyroType.COMPACT, 4.5],
    ['heavy-duty 210: 3 x 2 = 6.0', 210, GyroType.HEAVY_DUTY, 6],
  ])('gyro %s', (_label, rating, type, expected) => {
    expect(calculateGyroWeight(rating, type)).toBe(expected);
  });

  it.each([
    // [STRUCT][CEIL]
    ['endo 55: 2.75 -> 3.0', 55, InternalStructureType.ENDO_STEEL_IS, 3],
    ['endo 65: 3.25 -> 3.5', 65, InternalStructureType.ENDO_STEEL_IS, 3.5],
    ['standard 55: 5.5 exact', 55, InternalStructureType.STANDARD, 5.5],
    ['industrial 55: 11.0 exact', 55, InternalStructureType.INDUSTRIAL, 11],
  ])('structure %s', (_label, tonnage, type, expected) => {
    expect(calculateStructureWeight(tonnage, type)).toBe(expected);
  });

  it.each([
    // [ARMOR][FF][CEIL]: 16 x 1.12 = 17.92 points per ton for IS ferro.
    ['standard 160: 10.0 exact', 160, ArmorTypeEnum.STANDARD, 10],
    ['standard 161: 10.0625 -> 10.5', 161, ArmorTypeEnum.STANDARD, 10.5],
    ['IS ferro 179: 9.989 -> 10.0', 179, ArmorTypeEnum.FERRO_FIBROUS_IS, 10],
    ['IS ferro 180: 10.045 -> 10.5', 180, ArmorTypeEnum.FERRO_FIBROUS_IS, 10.5],
  ])('armor %s', (_label, points, type, expected) => {
    expect(calculateArmorWeight(points, type)).toBe(expected);
  });
});

describe('Phase 2.1 construction legality — invalid BattleMech designs', () => {
  it('rejects a fusion design with fewer heat sinks than the engine provides free [HS-MIN]', () => {
    const result = validateConstruction({ ...EXAMPLE_A, totalHeatSinks: 9 });
    expect(result.isValid).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([expect.stringMatching(/heat sink/i)]),
    );
  });

  /**
   * 20 t, Standard fusion 100, 20 single heat sinks, 69 points standard armor.
   *  engine 3.0 [ENG-TABLE idx 20]; structure 2.0; gyro 1.0; cockpit 3.0;
   *  sinks 20 - 10 = 10.0; armor 69/16 = 4.3125 -> 4.5.  Sum 23.5 > 20.
   */
  it('rejects an overweight design and reports the exact overage [OVERWEIGHT]', () => {
    const config: MechBuildConfig = {
      ...EXAMPLE_A,
      tonnage: 20,
      engineRating: 100,
      totalArmorPoints: 69,
      totalHeatSinks: 20,
    };
    const result = validateConstruction(config);
    expect(result.totalWeight).toBe(23.5);
    expect(result.remainingTonnage).toBe(-3.5);
    expect(result.isValid).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([expect.stringMatching(/exceeds tonnage/i)]),
    );
  });
});

describe('Phase 2.1 construction — non-fusion weight-free heat sinks', () => {
  /**
   * 50 t IndustrialMech: ICE 200, industrial structure, standard gyro,
   * industrial cockpit, 10 single heat sinks, 96 points standard armor.
   *  engine    8.5 x 2 = 17.0                              [ENG-MULT]
   *  structure 50/5 = 10.0                                 [STRUCT]
   *  gyro      2.0                                         [GYRO]
   *  cockpit   3.0 (industrial is the switch default)      [COCKPIT]
   *  sinks     10 - 0 = 10.0 (ICE has no free sinks)       [HS-FREE][HS-WT]
   *  armor     96/16 = 6.0                                 [ARMOR]
   *  total     48.0
   */
  const ICE_INDUSTRIAL: MechBuildConfig = {
    ...EXAMPLE_A,
    engineType: EngineType.ICE,
    internalStructureType: InternalStructureType.INDUSTRIAL,
    cockpitType: CockpitType.INDUSTRIAL,
    totalArmorPoints: 96,
  };

  it('charges every heat sink on an ICE engine', () => {
    expect(stepWeights(ICE_INDUSTRIAL)).toMatchObject({
      [STEP.engine]: 17,
      [STEP.structure]: 10,
      [STEP.gyro]: 2,
      [STEP.cockpit]: 3,
      [STEP.heatSinks]: 10,
      [STEP.armor]: 6,
    });
    expect(validateConstruction(ICE_INDUSTRIAL).totalWeight).toBe(48);
  });

  it('does not require ten heat sinks on an ICE engine [HS-MIN]', () => {
    const result = validateConstruction({
      ...ICE_INDUSTRIAL,
      totalHeatSinks: 0,
    });
    expect(result.errors.filter((e) => /heat sink/i.test(e))).toEqual([]);
  });
});

describe('Phase 2.1 construction mass — non-mech control (combat vehicle)', () => {
  const tracked50 = { tonnage: 50, motionType: GroundMotionType.TRACKED };

  it('shields a tank fusion engine after the first rounding [ENG-TANK]', () => {
    // 8.5 -> round 8.5 -> x1.5 = 12.75 -> 13.0; the same engine is 8.5 in a Mek.
    expect(
      computeVehicleEngineWeight(200, EngineType.STANDARD, tracked50),
    ).toBe(13);
    expect(calculateEngineWeight(200, EngineType.STANDARD)).toBe(8.5);
  });

  it('does not shield an ICE engine [ENG-MULT][ENG-TANK]', () => {
    expect(computeVehicleEngineWeight(200, EngineType.ICE, tracked50)).toBe(17);
  });

  it('applies the hover 20% engine minimum [ENG-TANK]', () => {
    // ICE 50: ENGINE_RATINGS[10] = 1.5 x 2 = 3.0, raised to 50/5 = 10.0.
    expect(
      computeVehicleEngineWeight(50, EngineType.ICE, {
        tonnage: 50,
        motionType: GroundMotionType.HOVER,
      }),
    ).toBe(10);
  });

  it('weighs standard tank structure at tonnage/10 [STRUCT]', () => {
    // verifier/TestTank.java:87-95 builds a standard Structure for a combat tank.
    expect(
      computeVehicleStructureWeight(
        55,
        VehicleStructureType.STANDARD,
        GroundMotionType.TRACKED,
      ),
    ).toBe(5.5);
  });
});
