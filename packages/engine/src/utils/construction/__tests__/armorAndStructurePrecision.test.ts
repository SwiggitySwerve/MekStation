/**
 * Component-level rounding precision tests for BattleMech armor and structure weights.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `Entity.java:13160-13162` & `RoundWeight.java:56,62-68,119-121` (armor `RoundWeight.standard`)
 * - `Structure.java:65-108`, `TestMek.java:118-138`, `TestEntity.java:339-349`
 *   (structure uses raw `TestEntity.ceil` / `ceilMaxHalf` with `Ceil.HALF_TON`,
 *   NOT `RoundWeight.truncate`, so Tripod & FrankenMek half-ton results stay exact to Java)
 */

import type { ISerializedStructure } from '@/types/unit/UnitSerialization';

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';

import {
  calculateArmorPoints,
  calculateArmorWeight,
} from '../armorCalculations';
import {
  calculateStructureWeight,
  calculateVerifierStructureWeight,
} from '../structureCalculations';

describe('calculateArmorWeight precision (Entity.java:13160-13162)', () => {
  it('truncates sub-gram binary64 point noise before half-ton ceiling', () => {
    expect(calculateArmorWeight(160 + 3e-14, ArmorTypeEnum.STANDARD)).toBe(10);
    expect(
      calculateArmorWeight(192 + 3e-14, ArmorTypeEnum.FERRO_FIBROUS_CLAN),
    ).toBe(10);
  });

  it('preserves genuine positive overshoots including sub-point gram overshoots', () => {
    // 161 / 16 = 10.0625 → ceil 0.5 → 10.5
    expect(calculateArmorWeight(161, ArmorTypeEnum.STANDARD)).toBe(10.5);
    expect(calculateArmorWeight(160.001, ArmorTypeEnum.STANDARD)).toBe(10.5);
    expect(calculateArmorWeight(193, ArmorTypeEnum.FERRO_FIBROUS_CLAN)).toBe(
      10.5,
    );
  });

  it('normalizes zero and rejects invalid numeric inputs', () => {
    expect(calculateArmorWeight(0, ArmorTypeEnum.STANDARD)).toBe(0);
    expect(
      Object.is(calculateArmorWeight(-0, ArmorTypeEnum.STANDARD), -0),
    ).toBe(false);
    for (const invalid of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      -1,
    ]) {
      expect(
        Number.isNaN(calculateArmorWeight(invalid, ArmorTypeEnum.STANDARD)),
      ).toBe(true);
      expect(
        Number.isNaN(calculateArmorPoints(invalid, ArmorTypeEnum.STANDARD)),
      ).toBe(true);
    }
  });
});

describe('calculateStructureWeight pinned Java Ceil.HALF_TON and invalid-input rejection', () => {
  const uniform35: ISerializedStructure = {
    type: 'STANDARD',
    typeByLocation: {
      HEAD: 'STANDARD',
      CENTER_TORSO: 'STANDARD',
      RIGHT_TORSO: 'STANDARD',
      LEFT_TORSO: 'STANDARD',
      RIGHT_ARM: 'STANDARD',
      LEFT_ARM: 'STANDARD',
      RIGHT_LEG: 'STANDARD',
      LEFT_LEG: 'STANDARD',
    },
    locationTonnage: {
      HEAD: 35,
      CENTER_TORSO: 35,
      RIGHT_TORSO: 35,
      LEFT_TORSO: 35,
      RIGHT_ARM: 35,
      LEFT_ARM: 35,
      RIGHT_LEG: 35,
      LEFT_LEG: 35,
    },
  };

  it('protects local structures from a final half-ton jump caused only by representation noise', () => {
    const tripod = { configuration: MechConfiguration.TRIPOD };
    expect(
      calculateStructureWeight(125, InternalStructureType.STANDARD, tripod),
    ).toBe(27.5);
    expect(
      calculateStructureWeight(125, InternalStructureType.REINFORCED, tripod),
    ).toBe(27.5);
    expect(
      calculateStructureWeight(125, InternalStructureType.INDUSTRIAL, tripod),
    ).toBe(55);
    expect(
      calculateStructureWeight(35, InternalStructureType.STANDARD, {
        frankenStructure: uniform35,
      }),
    ).toBe(3.5);
    expect(
      calculateStructureWeight(125.001, InternalStructureType.STANDARD, tripod),
    ).toBe(28);
    expect(
      calculateStructureWeight(55, InternalStructureType.STANDARD, tripod),
    ).toBe(6.5);
  });

  it('preserves pinned Java TestEntity.ceilMaxHalf / ceil for Tripod and FrankenMek edge cases', () => {
    // Structure.java:72-108 + TestEntity.java:339-349 (NO RoundWeight.truncate):
    // 125 t Tripod Standard/Reinforced: 25 * 1.1 = 27.500000000000004 -> 28.0 t
    // 125 t Tripod Industrial: 50 * 1.1 = 55.00000000000001 -> 55.5 t
    expect(
      calculateVerifierStructureWeight(125, InternalStructureType.STANDARD, {
        configuration: MechConfiguration.TRIPOD,
      }),
    ).toBe(28);
    expect(
      calculateVerifierStructureWeight(125, InternalStructureType.REINFORCED, {
        configuration: MechConfiguration.TRIPOD,
      }),
    ).toBe(28);
    expect(
      calculateVerifierStructureWeight(125, InternalStructureType.INDUSTRIAL, {
        configuration: MechConfiguration.TRIPOD,
      }),
    ).toBe(55.5);

    // TestMek.java:118-138 + TestEntity.java:339-341 (NO RoundWeight.truncate):
    // Uniform 35 t (3.5 t donor) summed across 8 sections = 3.5000000000000004 -> 4.0 t
    expect(
      calculateVerifierStructureWeight(35, InternalStructureType.STANDARD, {
        configuration: MechConfiguration.BIPED,
        frankenStructure: uniform35,
      }),
    ).toBe(4);

    // Genuine positive-over control: 55 t Tripod Standard (5.5 * 1.1 = 6.05 -> 6.5 t)
    expect(
      calculateVerifierStructureWeight(55, InternalStructureType.STANDARD, {
        configuration: MechConfiguration.TRIPOD,
      }),
    ).toBe(6.5);
  });

  it.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    -50,
  ])(
    'rejects invalid chassis tonnage %s without forging zero or negative mass',
    (invalid) => {
      expect(
        Number.isNaN(
          calculateStructureWeight(invalid, InternalStructureType.STANDARD),
        ),
      ).toBe(true);
      expect(
        Number.isNaN(
          calculateStructureWeight(invalid, InternalStructureType.STANDARD, {
            configuration: MechConfiguration.BIPED,
            frankenStructure: uniform35,
          }),
        ),
      ).toBe(true);
    },
  );

  it.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    -10,
  ])('rejects invalid FrankenMek donor location tonnage %s', (invalidDonor) => {
    expect(
      Number.isNaN(
        calculateStructureWeight(50, InternalStructureType.STANDARD, {
          configuration: MechConfiguration.BIPED,
          frankenStructure: {
            ...uniform35,
            locationTonnage: {
              ...uniform35.locationTonnage,
              HEAD: invalidDonor,
            },
          },
        }),
      ),
    ).toBe(true);
  });
});
