import fs from 'node:fs';
import path from 'node:path';

import {
  decodeBlkArmorType,
  encodeBlkArmorType,
} from '@/services/conversion/BlkArmorCodes';
import { mapArmorType } from '@/services/units/unitLoaderService/componentMappers';
import { ARMOR_IDENTITY_ROWS } from '@/types/formats/ArmorIdentity';
import { getNativeArmorBVMultiplier } from '@/utils/construction/battleValueDefensive';
import { ARMOR_TYPE } from '@/utils/serialization/CustomUnitSerializer.tags';

import { RulesLevel } from '../../enums/RulesLevel';
import { TechBase } from '../../enums/TechBase';
import {
  ARMOR_DEFINITIONS,
  ArmorTypeEnum,
  PATCHWORK_ARMOR,
  getArmorDefinition,
  getNativeArmorType,
  isNativeOnlyArmor,
} from '../ArmorType';
import { UNIFORM, ALL_NATIVE_ONLY } from './ArmorType.nativeOnly.test-helpers';

describe('uniform native-only armor constants', () => {
  it.each(UNIFORM)('$name matches the pinned constants', (e) => {
    const def = getArmorDefinition(e.type);
    expect(def).toBeDefined();
    expect(def?.name).toBe(e.name);
    expect(def?.sourceTag).toBe(e.tag);
    expect(def?.techBase).toBe(e.techBase);
    expect(def?.rulesLevel).toBe(e.rulesLevel);
    expect(def?.pointsPerTon).toBeCloseTo(e.pointsPerTon, 10);
    expect(def?.criticalSlots).toBe(e.criticalSlots);
    expect(def?.costMultiplier).toBe(e.costMultiplier);
    expect(def?.introductionYear).toBe(e.introductionYear);
    expect(def?.nativeOnly).toBe(true);
  });

  it.each(UNIFORM)(
    "$name BV multiplier is the existing BV owner's (Java armorMultiplier)",
    (e) => {
      expect(getNativeArmorBVMultiplier(e.blkCode)).toBe(e.bvMultiplier);
    },
  );

  it('keeps the six definitions in the table exactly once each', () => {
    for (const e of UNIFORM) {
      expect(ARMOR_DEFINITIONS.filter((d) => d.type === e.type)).toHaveLength(
        1,
      );
    }
  });
});

describe('Patchwork is per location', () => {
  it('has no single points-per-ton, slots or cost: no uniform definition', () => {
    expect(getArmorDefinition(ArmorTypeEnum.PATCHWORK)).toBeUndefined();
    expect(
      ARMOR_DEFINITIONS.some((d) => d.type === ArmorTypeEnum.PATCHWORK),
    ).toBe(false);
  });

  it('names the type with the pinned identity (ArmorType.java:2066-2083)', () => {
    expect(PATCHWORK_ARMOR).toMatchObject({
      type: ArmorTypeEnum.PATCHWORK,
      name: 'Patchwork',
      sourceTag: 'PATCHWORK',
      techBase: TechBase.INNER_SPHERE, // TechBase.ALL :2074
      rulesLevel: RulesLevel.ADVANCED, // setStaticTechLevel :2079
      introductionYear: 1950, // prototype DATE_PS :2075, not approximate :2076
      perLocation: true,
      nativeOnly: true,
    });
    expect(PATCHWORK_ARMOR).not.toHaveProperty('pointsPerTon');
    expect(PATCHWORK_ARMOR).not.toHaveProperty('criticalSlots');
    expect(PATCHWORK_ARMOR).not.toHaveProperty('costMultiplier');
  });

  it('uses the existing BV owner per location type, so the type itself has no multiplier', () => {
    expect(getNativeArmorBVMultiplier(7)).toBe(1);
  });
});

describe('behaviour is unchanged: the types can only be named', () => {
  it('flags exactly the nine types as native-only', () => {
    for (const type of Object.values(ArmorTypeEnum)) {
      expect(isNativeOnlyArmor(type)).toBe(
        ALL_NATIVE_ONLY.includes(type as never),
      );
    }
  });

  it.each(ALL_NATIVE_ONLY)(
    '%s is not reachable from a source tag (loader falls back to Standard)',
    (type) => {
      const tag = (
        type === ArmorTypeEnum.PATCHWORK
          ? PATCHWORK_ARMOR
          : getArmorDefinition(type)
      )?.sourceTag as string;
      expect(tag).toBeTruthy();
      expect(getNativeArmorType(tag)).toBeUndefined();
      expect(mapArmorType(tag, TechBase.INNER_SPHERE)).toBe(
        ArmorTypeEnum.STANDARD,
      );
      expect(mapArmorType(tag, TechBase.CLAN)).toBe(ArmorTypeEnum.STANDARD);
    },
  );

  it.each(UNIFORM)(
    '$name has a BLK code (EquipmentType.java) that encodes but is not decoded',
    (e) => {
      expect(encodeBlkArmorType(e.type)).toBe(e.blkCode);
      expect(decodeBlkArmorType(e.blkCode, false)).toBeUndefined();
      expect(decodeBlkArmorType(e.blkCode, true)).toBeUndefined();
    },
  );

  it('encodes Patchwork as T_ARMOR_PATCHWORK (7) and does not decode it', () => {
    expect(encodeBlkArmorType(ArmorTypeEnum.PATCHWORK)).toBe(7);
    expect(decodeBlkArmorType(7, false)).toBeUndefined();
  });

  it.each(ALL_NATIVE_ONLY)('%s serializes to its source tag', (type) => {
    const tag = (
      type === ArmorTypeEnum.PATCHWORK
        ? PATCHWORK_ARMOR
        : getArmorDefinition(type)
    )?.sourceTag;
    expect(ARMOR_TYPE[type]).toBe(tag);
  });
});

describe('names agree with the wire contract and the shared vocabulary', () => {
  const schema = JSON.parse(
    fs.readFileSync(
      path.join(
        process.cwd(),
        'public/data/equipment/_schema/unit-schema.json',
      ),
      'utf8',
    ),
  ) as { $defs: { standardArmorType: { enum: string[] } } };
  const contractTags = new Set(schema.$defs.standardArmorType.enum);

  it.each(ALL_NATIVE_ONLY)('%s tag is a unit-contract armor.type', (type) => {
    const tag = (
      type === ArmorTypeEnum.PATCHWORK
        ? PATCHWORK_ARMOR
        : getArmorDefinition(type)
    )?.sourceTag as string;
    expect(contractTags.has(tag)).toBe(true);
  });

  it.each(ALL_NATIVE_ONLY)(
    '%s has an armor identity owner row with its tag and enum key',
    (type) => {
      // The owner is the `armor` row list in mtf-component-vocabulary.json
      // (one row per unit-contract armor.type; `enum` is the ArmorTypeEnum key).
      const tag = (
        type === ArmorTypeEnum.PATCHWORK
          ? PATCHWORK_ARMOR
          : getArmorDefinition(type)
      )?.sourceTag as string;
      const enumKey = Object.entries(ArmorTypeEnum).find(
        ([, value]) => value === type,
      )?.[0];
      const row = ARMOR_IDENTITY_ROWS.find((r) => r.tag === tag);
      expect(row).toBeDefined();
      expect(row?.enum).toBe(enumKey);
    },
  );
});
