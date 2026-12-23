/**
 * The componentMappers parsers are the one string -> enum owner per component type
 * (AGENTS.md invariant 1). CalculationService and ValidationService hand them
 * IEditableMech fields, which carry the canonical enum values, so each parser must
 * return its own enum values unchanged for either tech base.
 */
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { TechBase } from '@/types/enums/TechBase';

import {
  mapArmorType,
  mapEngineType,
  mapGyroType,
  mapHeatSinkType,
  resolveArmorType,
} from '../componentMappers';
import { deriveHeatSinkState } from '../normalizeUnitConfiguration';

const TECH_BASES = [TechBase.INNER_SPHERE, TechBase.CLAN];

describe('componentMappers parsers are total over their own enums', () => {
  it.each(TECH_BASES)('every EngineType value round-trips (%s)', (techBase) => {
    for (const value of Object.values(EngineType)) {
      expect(mapEngineType(value, techBase)).toBe(value);
    }
  });

  it('every GyroType value round-trips', () => {
    for (const value of Object.values(GyroType)) {
      expect(mapGyroType(value)).toBe(value);
    }
  });

  it('every HeatSinkType value round-trips', () => {
    for (const value of Object.values(HeatSinkType)) {
      expect(mapHeatSinkType(value)).toBe(value);
    }
  });

  it.each(TECH_BASES)(
    'every ArmorTypeEnum value round-trips (%s)',
    (techBase) => {
      for (const value of Object.values(ArmorTypeEnum)) {
        expect(resolveArmorType(value, techBase)).toBe(value);
        expect(mapArmorType(value, techBase)).toBe(value);
      }
    },
  );
});

describe('componentMappers legacy tags', () => {
  it('XXL resolves to XXL, never XL (MegaMek 48fcb2f64 Engine.java:422-423)', () => {
    expect(mapEngineType('XXL', TechBase.CLAN)).toBe(EngineType.XXL);
    expect(mapEngineType('XXL Engine (Clan)', TechBase.CLAN)).toBe(
      EngineType.XXL_CLAN,
    );
    expect(mapEngineType('XXL Engine (IS)', TechBase.INNER_SPHERE)).toBe(
      EngineType.XXL,
    );
  });

  it('bare XL follows the tech base; CLAN_XL is Clan', () => {
    expect(mapEngineType('XL', TechBase.INNER_SPHERE)).toBe(EngineType.XL_IS);
    expect(mapEngineType('XL', TechBase.CLAN)).toBe(EngineType.XL_CLAN);
    expect(mapEngineType('CLAN_XL', TechBase.INNER_SPHERE)).toBe(
      EngineType.XL_CLAN,
    );
  });

  it('armor source tags keep their identities', () => {
    expect(resolveArmorType('FERRO_LAMELLOR', TechBase.CLAN)).toBe(
      ArmorTypeEnum.FERRO_LAMELLOR,
    );
    expect(
      resolveArmorType('BALLISTIC_REINFORCED', TechBase.INNER_SPHERE),
    ).toBe(ArmorTypeEnum.BALLISTIC_REINFORCED);
    expect(resolveArmorType('Ferro-Fibrous', TechBase.CLAN)).toBe(
      ArmorTypeEnum.FERRO_FIBROUS_CLAN,
    );
    expect(resolveArmorType('Ferro-Fibrous', TechBase.INNER_SPHERE)).toBe(
      ArmorTypeEnum.FERRO_FIBROUS_IS,
    );
  });

  it('heat sink stored aliases map cleanly and unknown values fall back to Single', () => {
    expect(mapHeatSinkType('SINGLE')).toBe(HeatSinkType.SINGLE);
    expect(mapHeatSinkType('DOUBLE')).toBe(HeatSinkType.DOUBLE_IS);
    expect(mapHeatSinkType('DOUBLE_IS')).toBe(HeatSinkType.DOUBLE_IS);
    expect(mapHeatSinkType('Double IS')).toBe(HeatSinkType.DOUBLE_IS);
    expect(mapHeatSinkType('DHS')).toBe(HeatSinkType.DOUBLE_IS);
    expect(mapHeatSinkType('DOUBLE_CLAN')).toBe(HeatSinkType.DOUBLE_CLAN);
    expect(mapHeatSinkType('Double Clan')).toBe(HeatSinkType.DOUBLE_CLAN);
    expect(mapHeatSinkType('COMPACT')).toBe(HeatSinkType.COMPACT);
    expect(mapHeatSinkType('LASER')).toBe(HeatSinkType.LASER);

    // Fallback: unrecognized strings (including non-enum parenthesized strings)
    // do not get broadly normalized.
    expect(mapHeatSinkType('Unknown')).toBe(HeatSinkType.SINGLE);
    expect(mapHeatSinkType('')).toBe(HeatSinkType.SINGLE);
    expect(mapHeatSinkType('Double (Unknown)')).toBe(HeatSinkType.SINGLE);
  });

  it.each([
    [HeatSinkType.DOUBLE_IS, HeatSinkType.DOUBLE_IS],
    [HeatSinkType.DOUBLE_CLAN, HeatSinkType.DOUBLE_CLAN],
    ['COMPACT', HeatSinkType.COMPACT],
    ['Unknown', HeatSinkType.SINGLE],
  ])('loads %s without losing the sink count', (type, heatSinkType) => {
    expect(
      deriveHeatSinkState({
        id: 'test',
        chassis: 'Test',
        tonnage: 50,
        techBase: 'INNER_SPHERE',
        heatSinks: { type, count: 14 },
      }),
    ).toEqual({ heatSinkType, heatSinkCount: 14 });
  });
});
