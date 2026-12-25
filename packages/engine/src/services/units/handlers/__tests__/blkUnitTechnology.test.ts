/**
 * Focused tests for P2 native BLK source technology retention and header dedup.
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json` `goalPins`:
 * `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`,
 * `mm-data` `50f7efef0c9f775b0258f8283525ed4f906e1985`):
 * - `loaders/BLKFile.java:654-742` (`setTechLevel` switch, bare IS 3025, Mixed, Level 5)
 * - `loaders/BLKBattleArmorFile.java:203-209` (`T_CLAN_TW` fallback equipment prefix)
 * - `units/Entity.java:1971-2008` (`isClan`, `getTechBase`, `isMixedTech`)
 * - `TechConstants.java:57-71,90-94` (`T_*` compound and `T_SIMPLE_*` constants)
 * - `SimpleTechLevel.java:46-51,98-122` (compound <-> simple conversions)
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { parseBattleArmorBlkHeader } from '@/utils/construction/battlearmor/sourceHeader';
import {
  UNOFFICIAL_RULES_LEVEL,
  UnitTechnologyDecodeError,
  decodeBlkUnitTechnology,
  toCompoundTechLevel,
  toSimpleRulesOrdinal,
  type CompoundTechLevel,
  type IUnitTechnologyIdentity,
  type SimpleRulesOrdinal,
  type SourceRulesLevel,
} from '@/utils/construction/unitTechnology';

import mixedFixtures from '../../__tests__/fixtures/mixed-blk-technology.pinned.json';
import { importBLKDefinition } from '../../importBLKDefinition';
import { getUnitTypeRegistry } from '../../UnitTypeRegistry';
import { createAerospaceHandler } from '../AerospaceUnitHandler';
import { createBattleArmorHandler } from '../BattleArmorUnitHandler';
import { getUnitSourceTechnology } from '../blkUnitTechnology';
import { createConventionalFighterHandler } from '../ConventionalFighterUnitHandler';
import { createInfantryHandler } from '../InfantryUnitHandler';
import { initializeUnitTypeHandlers } from '../initializeHandlers';
import { createProtoMechHandler } from '../ProtoMechUnitHandler';
import { createSmallCraftHandler } from '../SmallCraftUnitHandler';
import { createSupportVehicleHandler } from '../SupportVehicleUnitHandler';
import { isClanSourceChassis } from '../unitHandlerShared';
import { createVehicleHandler } from '../VehicleUnitHandler';
import { createVTOLHandler } from '../VTOLUnitHandler';
import { createMockBlkDocument as createSparseBaDoc } from './BattleArmorUnitHandler.test-helpers';
import { createMockBlkDocument as createSparseConvFighterDoc } from './ConventionalFighterUnitHandler.test-helpers';
import aerospaceFixtures from './fixtures/aerospace-capital-validity.json';
import fixedWingFixtures from './fixtures/fixed-wing-support.json';
import protoFixtures from './fixtures/native-protomek.json';
import personnelFixtures from './fixtures/personnel-validity.json';
import supportLocationFixtures from './fixtures/support-handler-locations.pinned-sources.json';
import supportValidityFixtures from './fixtures/support-handler-validity.pinned-sources.json';
import vehicleLocationFixtures from './fixtures/vehicle-handler-locations.pinned-sources.json';
import { createMockBlkDocument as createSparseSmallCraftDoc } from './SmallCraftUnitHandler.test-helpers';
import { createMockBlkDocument as createSparseVtolDoc } from './VTOLUnitHandler.test-helpers';

const parser = new BlkParserService();

beforeAll(() => {
  initializeUnitTypeHandlers();
});

const ALL_FIXTURES: readonly {
  readonly path: string;
  readonly content: string;
}[] = [
  ...aerospaceFixtures.rows,
  ...fixedWingFixtures.rows,
  ...personnelFixtures.rows,
  ...vehicleLocationFixtures.rows,
  ...supportLocationFixtures.rows,
  ...supportValidityFixtures.rows,
  ...protoFixtures,
];

function fixtureSource(pathFragment: string): string {
  const row = ALL_FIXTURES.find((r) => r.path.includes(pathFragment));
  if (!row) {
    throw new Error(`Missing committed pinned fixture: ${pathFragment}`);
  }
  return row.content;
}

function replaceTag(content: string, tag: string, value: string): string {
  const pattern = new RegExp(`<${tag}>[\\s\\S]*?</${tag}>`, 'i');
  if (!pattern.test(content)) {
    throw new Error(`Expected <${tag}> block in fixture`);
  }
  return content.replace(pattern, `<${tag}>\n${value}\n</${tag}>`);
}

function parseDoc(content: string): IBlkDocument {
  const parsed = parser.parse(content);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${JSON.stringify(parsed.error)}`);
  }
  return parsed.data.document;
}

function loadNative(content: string) {
  const doc = parseDoc(content);
  const handler = getUnitTypeRegistry().getHandlerForDocument(doc);
  if (!handler) {
    throw new Error(`No handler registered for ${doc.unitType}`);
  }
  const result = handler.parse(doc);
  if (!result.success) {
    throw new Error(
      `Handler ${handler.displayName} parse failed: ${JSON.stringify(result.error)}`,
    );
  }
  return { doc, handler, unit: result.data.unit };
}

describe('P2 native BLK source technology (BLKFile.java:654-742)', () => {
  describe('retains Mixed chassis, Level 5, bare IS 3025, bare Clan, and family Level 4', () => {
    it('preserves Mixed chassis and isMixedTech across pinned mixed-blk-technology fixtures', () => {
      for (const source of mixedFixtures.fixtures) {
        const { unit } = loadNative(source.blk);
        const expected = decodeBlkUnitTechnology(
          parseDoc(source.blk).type,
          parseDoc(source.blk).year,
        );
        expect(getUnitSourceTechnology(unit)).toEqual(expected);
        expect(getUnitSourceTechnology(unit).isMixedTech).toBe(true);
        expect(toCompoundTechLevel(getUnitSourceTechnology(unit))).toBe(
          toCompoundTechLevel(expected),
        );
      }
    });

    it.each([
      [
        'Tank bare IS + 3025 -> Introductory (0)',
        fixtureSource('Ranger Armored Fighting Vehicle VV22.blk'),
        'IS',
        '3025',
        RulesLevel.STANDARD,
        {
          chassisTechBase: TechBase.INNER_SPHERE,
          rulesLevel: RulesLevel.INTRODUCTORY,
          isMixedTech: false,
        },
        0,
        0,
      ],
      [
        'Tank bare IS + 3026 -> Standard (1)',
        fixtureSource('Ranger Armored Fighting Vehicle VV22.blk'),
        'IS',
        '3026',
        RulesLevel.STANDARD,
        {
          chassisTechBase: TechBase.INNER_SPHERE,
          rulesLevel: RulesLevel.STANDARD,
          isMixedTech: false,
        },
        1,
        1,
      ],
      [
        'SupportTank IS Level 5 -> Unofficial (9)',
        fixtureSource('Hector Road Train Trailer Module (Liquid).blk'),
        'IS Level 5',
        '3065',
        RulesLevel.STANDARD,
        {
          chassisTechBase: TechBase.INNER_SPHERE,
          rulesLevel: UNOFFICIAL_RULES_LEVEL,
          isMixedTech: false,
        },
        9,
        4,
      ],
      [
        'VTOL Clan Level 5 -> Unofficial (10)',
        fixtureSource('Skadi Swift Attack VTOL.blk'),
        'Clan Level 5',
        '3075',
        RulesLevel.STANDARD,
        {
          chassisTechBase: TechBase.CLAN,
          rulesLevel: UNOFFICIAL_RULES_LEVEL,
          isMixedTech: false,
        },
        10,
        4,
      ],
      [
        'Tank Mixed (Clan Chassis) Advanced -> Clan Advanced mixed (6)',
        fixtureSource('Ranger Armored Fighting Vehicle VV22.blk'),
        'Mixed (Clan Chassis) Advanced',
        '3070',
        RulesLevel.ADVANCED,
        {
          chassisTechBase: TechBase.CLAN,
          rulesLevel: RulesLevel.ADVANCED,
          isMixedTech: true,
        },
        6,
        2,
      ],
      [
        'Tank Mixed (IS Chassis) Experimental -> IS Experimental mixed (7)',
        fixtureSource('Ranger Armored Fighting Vehicle VV22.blk'),
        'Mixed (IS Chassis) Experimental',
        '3080',
        RulesLevel.EXPERIMENTAL,
        {
          chassisTechBase: TechBase.INNER_SPHERE,
          rulesLevel: RulesLevel.EXPERIMENTAL,
          isMixedTech: true,
        },
        7,
        3,
      ],
      [
        'SmallCraft IS Level 4 -> Experimental (7) while unit.rulesLevel stays Standard',
        fixtureSource('Intrepid Assault Craft (2331).blk'),
        'IS Level 4',
        '3085',
        RulesLevel.STANDARD,
        {
          chassisTechBase: TechBase.INNER_SPHERE,
          rulesLevel: RulesLevel.EXPERIMENTAL,
          isMixedTech: false,
        },
        7,
        3,
      ],
      [
        'AeroSpaceFighter Clan Level 5 -> Unofficial (10) while unit.rulesLevel stays Standard',
        fixtureSource('Tomahawk THK-63-EC.blk'),
        'Clan Level 5',
        '3085',
        RulesLevel.STANDARD,
        {
          chassisTechBase: TechBase.CLAN,
          rulesLevel: UNOFFICIAL_RULES_LEVEL,
          isMixedTech: false,
        },
        10,
        4,
      ],
      [
        'BattleArmor Clan Level 4 -> Experimental (8) while unit.rulesLevel stays Standard',
        fixtureSource('Achileus BA (Sqd 4) [David].blk'),
        'Clan Level 4',
        '3075',
        RulesLevel.STANDARD,
        {
          chassisTechBase: TechBase.CLAN,
          rulesLevel: RulesLevel.EXPERIMENTAL,
          isMixedTech: false,
        },
        8,
        3,
      ],
      [
        'Infantry bare Clan -> Standard (2) while unit.rulesLevel stays Introductory',
        fixtureSource('Clan Anti-Infantry Clan Jade Falcon Police.blk'),
        'Clan',
        '3055',
        RulesLevel.INTRODUCTORY,
        {
          chassisTechBase: TechBase.CLAN,
          rulesLevel: RulesLevel.STANDARD,
          isMixedTech: false,
        },
        2,
        1,
      ],
      [
        'Infantry IS Level 5 -> Unofficial (9) while unit.rulesLevel stays Introductory',
        fixtureSource('Clan Anti-Infantry Clan Jade Falcon Police.blk'),
        'IS Level 5',
        '3065',
        RulesLevel.INTRODUCTORY,
        {
          chassisTechBase: TechBase.INNER_SPHERE,
          rulesLevel: UNOFFICIAL_RULES_LEVEL,
          isMixedTech: false,
        },
        9,
        4,
      ],
    ] as readonly (readonly [
      string,
      string,
      string,
      string,
      RulesLevel,
      IUnitTechnologyIdentity,
      CompoundTechLevel,
      SimpleRulesOrdinal,
    ])[])(
      '%s',
      (
        _label,
        baseBlk,
        typeValue,
        yearValue,
        expectedUnitRulesLevel,
        expectedIdentity,
        expectedCompound,
        expectedOrdinal,
      ) => {
        const edited = replaceTag(
          replaceTag(baseBlk, 'type', typeValue),
          'year',
          yearValue,
        );
        const { unit } = loadNative(edited);

        expect(unit.rulesLevel).toBe(expectedUnitRulesLevel);
        expect(unit.techBase).toBe(expectedIdentity.chassisTechBase);
        expect(getUnitSourceTechnology(unit)).toEqual(expectedIdentity);
        expect(toCompoundTechLevel(getUnitSourceTechnology(unit))).toBe(
          expectedCompound,
        );
        expect(
          toSimpleRulesOrdinal(
            toCompoundTechLevel(getUnitSourceTechnology(unit)),
          ),
        ).toBe(expectedOrdinal);
      },
    );
  });

  describe('avoids stale WeakMap/non-enumerable state and keeps pure/sparse units clean', () => {
    it('survives object spread and JSON serialization on ground vehicles', () => {
      const level5Tank = replaceTag(
        fixtureSource('Hector Road Train Trailer Module (Liquid).blk'),
        'type',
        'IS Level 5',
      );
      const { unit } = loadNative(level5Tank);
      const spread = { ...unit, failedEquipment: ['Probe'] };
      const cloned = JSON.parse(JSON.stringify(unit)) as typeof unit;

      const expected: IUnitTechnologyIdentity = {
        chassisTechBase: TechBase.INNER_SPHERE,
        rulesLevel: UNOFFICIAL_RULES_LEVEL,
        isMixedTech: false,
      };
      expect(getUnitSourceTechnology(spread)).toEqual(expected);
      expect(getUnitSourceTechnology(cloned)).toEqual(expected);
      expect(toCompoundTechLevel(getUnitSourceTechnology(cloned))).toBe(9);
    });

    it('re-reads nativeAerospaceConstruction and nativePersonnelConstruction live without stale snapshots', () => {
      const aeroBase = fixtureSource('Tomahawk THK-63-EC.blk');
      const { unit: aeroUnit } = loadNative(aeroBase);
      expect('sourceTechnology' in aeroUnit).toBe(false);

      const editedAeroDoc = parseDoc(
        replaceTag(aeroBase, 'type', 'Mixed (Clan Chassis) Experimental'),
      );
      expect(
        getUnitSourceTechnology({
          ...aeroUnit,
          nativeAerospaceConstruction: editedAeroDoc,
        }),
      ).toEqual({
        chassisTechBase: TechBase.CLAN,
        rulesLevel: RulesLevel.EXPERIMENTAL,
        isMixedTech: true,
      });

      const baBase = fixtureSource('Achileus BA (Sqd 4) [David].blk');
      const { unit: baUnit } = loadNative(baBase);
      expect('sourceTechnology' in baUnit).toBe(false);

      const editedBaDoc = parseDoc(
        replaceTag(replaceTag(baBase, 'type', 'IS'), 'year', '3025'),
      );
      expect(
        getUnitSourceTechnology({
          ...baUnit,
          nativePersonnelConstruction: editedBaDoc,
        }),
      ).toEqual({
        chassisTechBase: TechBase.INNER_SPHERE,
        rulesLevel: RulesLevel.INTRODUCTORY,
        isMixedTech: false,
      });
    });

    it('omits sourceTechnology on pure units whose binary fields match and on units retaining native docs', () => {
      const tank = loadNative(
        fixtureSource('Ranger Armored Fighting Vehicle VV22.blk'),
      ).unit;
      const proto = loadNative(fixtureSource('Centaur 2.blk')).unit;
      const smallCraft = loadNative(
        replaceTag(
          fixtureSource('Intrepid Assault Craft (2331).blk'),
          'type',
          'IS Level 4',
        ),
      ).unit;

      expect('sourceTechnology' in tank).toBe(false);
      expect('sourceTechnology' in proto).toBe(false);
      expect('sourceTechnology' in smallCraft).toBe(false);
      expect(getUnitSourceTechnology(proto)).toEqual({
        chassisTechBase: TechBase.CLAN,
        rulesLevel: proto.rulesLevel,
        isMixedTech: false,
      });
    });

    it('preserves sparse mock compatibility for legacy unsupported type tags', () => {
      const baRes = createBattleArmorHandler().parse(
        createSparseBaDoc({ type: 'Mixed Level 2' }),
      );
      expect(baRes.success).toBe(true);
      if (baRes.success) {
        expect(baRes.data.unit.techBase).toBe(TechBase.INNER_SPHERE);
        expect(baRes.data.unit.rulesLevel).toBe(RulesLevel.STANDARD);
        expect(getUnitSourceTechnology(baRes.data.unit)).toEqual({
          chassisTechBase: TechBase.INNER_SPHERE,
          rulesLevel: RulesLevel.STANDARD,
          isMixedTech: false,
        });
      }

      const cfRes = createConventionalFighterHandler().parse(
        createSparseConvFighterDoc({ type: 'Unknown' }),
      );
      expect(cfRes.success).toBe(true);
      if (cfRes.success) {
        expect(cfRes.data.unit.techBase).toBe(TechBase.INNER_SPHERE);
        expect(cfRes.data.unit.rulesLevel).toBe(RulesLevel.STANDARD);
      }

      const vtolRes = createVTOLHandler().parse(
        createSparseVtolDoc({ type: 'Level 1' }),
      );
      expect(vtolRes.success).toBe(true);
      if (vtolRes.success) {
        expect(vtolRes.data.unit.rulesLevel).toBe(RulesLevel.INTRODUCTORY);
      }

      const sparseSmallCraft = createSmallCraftHandler().parse(
        createSparseSmallCraftDoc({ type: 'IS Level 4' }),
      );
      expect(sparseSmallCraft.success).toBe(true);
      if (sparseSmallCraft.success) {
        expect(sparseSmallCraft.data.unit.rulesLevel).toBe(RulesLevel.STANDARD);
        expect(getUnitSourceTechnology(sparseSmallCraft.data.unit)).toEqual({
          chassisTechBase: TechBase.INNER_SPHERE,
          rulesLevel: RulesLevel.EXPERIMENTAL,
          isMixedTech: false,
        });
      }
    });

    it('still refuses qualified Mixed Unofficial in handler.parse per BLK import policy', () => {
      const base = fixtureSource('Ranger Armored Fighting Vehicle VV22.blk');
      for (const chassis of ['IS', 'Clan'] as const) {
        const doc = parseDoc(
          replaceTag(base, 'type', `Mixed (${chassis} Chassis) Unofficial`),
        );
        const res = createVehicleHandler().parse(doc);
        expect(res.success).toBe(false);
        if (!res.success) {
          expect(res.error.errors[0]).toMatch(/Unofficial.*RulesLevel/);
        }
      }
    });
  });

  describe('rejects malformed technology inputs when required', () => {
    it.each(['Mixed', 'Unknown', 'is level 2', 'Clan Level 1'] as const)(
      'keeps legacy parse behavior on native Tank/Aero with unsupported <%s> while getUnitSourceTechnology rejects it',
      (malformedType) => {
        const tankBlk = replaceTag(
          fixtureSource('Ranger Armored Fighting Vehicle VV22.blk'),
          'type',
          malformedType,
        );
        const tankRes = createVehicleHandler().parse(parseDoc(tankBlk));
        expect(tankRes.success).toBe(true);
        if (tankRes.success) {
          expect(() => getUnitSourceTechnology(tankRes.data.unit)).toThrow(
            UnitTechnologyDecodeError,
          );
          const clonedTank = JSON.parse(
            JSON.stringify(tankRes.data.unit),
          ) as typeof tankRes.data.unit;
          expect(() => getUnitSourceTechnology(clonedTank)).toThrow(
            UnitTechnologyDecodeError,
          );
        }

        const aeroBlk = replaceTag(
          fixtureSource('Tomahawk THK-63-EC.blk'),
          'type',
          malformedType,
        );
        const aeroRes = createAerospaceHandler().parse(parseDoc(aeroBlk));
        expect(aeroRes.success).toBe(true);
        if (aeroRes.success) {
          expect(() => getUnitSourceTechnology(aeroRes.data.unit)).toThrow(
            UnitTechnologyDecodeError,
          );
        }
      },
    );

    it('rejects malformed explicit sourceTechnology overrides and illegal binary fallbacks', () => {
      const base = {
        techBase: TechBase.INNER_SPHERE,
        rulesLevel: RulesLevel.STANDARD,
      };
      expect(() =>
        getUnitSourceTechnology({
          ...base,
          sourceTechnology: {
            chassisTechBase: TechBase.CLAN,
            rulesLevel: RulesLevel.INTRODUCTORY,
            isMixedTech: false,
          },
        }),
      ).toThrow(UnitTechnologyDecodeError);
      expect(() =>
        getUnitSourceTechnology({
          ...base,
          sourceTechnology: {
            chassisTechBase: TechBase.INNER_SPHERE,
            rulesLevel: RulesLevel.INTRODUCTORY,
            isMixedTech: true,
          },
        }),
      ).toThrow(UnitTechnologyDecodeError);
      expect(() =>
        getUnitSourceTechnology({
          ...base,
          sourceTechnology: {
            chassisTechBase: TechBase.INNER_SPHERE,
            rulesLevel: 'Bogus' as SourceRulesLevel,
            isMixedTech: false,
          },
        }),
      ).toThrow(UnitTechnologyDecodeError);
      expect(() =>
        getUnitSourceTechnology({
          techBase: TechBase.CLAN,
          rulesLevel: RulesLevel.INTRODUCTORY,
        }),
      ).toThrow(UnitTechnologyDecodeError);
    });

    it('allows explicit valid sourceTechnology override on any unit', () => {
      const { unit } = loadNative(
        fixtureSource('Hector Road Train Trailer Module (Liquid).blk'),
      );
      const override: IUnitTechnologyIdentity = {
        chassisTechBase: TechBase.CLAN,
        rulesLevel: UNOFFICIAL_RULES_LEVEL,
        isMixedTech: true,
      };
      expect(
        getUnitSourceTechnology({ ...unit, sourceTechnology: override }),
      ).toEqual(override);
      expect(
        toCompoundTechLevel(
          getUnitSourceTechnology({ ...unit, sourceTechnology: override }),
        ),
      ).toBe(10);
    });
  });

  describe('BattleArmor sourceHeader & isClanSourceChassis deduplication', () => {
    it('matches decodeBlkUnitTechnology and T_CLAN_TW prefix for all 19 canonical BLK headers', () => {
      const baseDoc = parseDoc(
        fixtureSource('Achileus BA (Sqd 4) [David].blk'),
      );
      const allCanonicalTypes = [
        'IS',
        'IS Level 1',
        'IS Level 2',
        'IS Level 3',
        'IS Level 4',
        'IS Level 5',
        'Clan',
        'Clan Level 2',
        'Clan Level 3',
        'Clan Level 4',
        'Clan Level 5',
        'Mixed (IS Chassis)',
        'Mixed (IS Chassis) Advanced',
        'Mixed (IS Chassis) Experimental',
        'Mixed (IS Chassis) Unofficial',
        'Mixed (Clan Chassis)',
        'Mixed (Clan Chassis) Advanced',
        'Mixed (Clan Chassis) Experimental',
        'Mixed (Clan Chassis) Unofficial',
      ] as const;

      for (const blkType of allCanonicalTypes) {
        const expected = decodeBlkUnitTechnology(blkType, 3064);
        const parsed = parseBattleArmorBlkHeader({
          ...baseDoc,
          type: blkType,
          rawTags: { ...baseDoc.rawTags, type: blkType },
        });
        expect(parsed.ok).toBe(true);
        if (parsed.ok) {
          expect(parsed.header.isClanChassis).toBe(
            expected.chassisTechBase === TechBase.CLAN,
          );
          expect(parsed.header.isMixedTech).toBe(expected.isMixedTech);
          expect(parsed.header.fallbackPrefix).toBe(
            toCompoundTechLevel(expected) === 2 ? 'Clan ' : 'IS ',
          );
        }
        expect(isClanSourceChassis(blkType)).toBe(
          expected.chassisTechBase === TechBase.CLAN,
        );
      }
    });

    it('rejects unsupported BLK tech headers in parseBattleArmorBlkHeader', () => {
      const baseDoc = parseDoc(
        fixtureSource('Achileus BA (Sqd 4) [David].blk'),
      );
      for (const bad of [
        '',
        'Mixed',
        'Clan Level 1',
        'is level 2',
        'Unknown',
      ]) {
        const parsed = parseBattleArmorBlkHeader({
          ...baseDoc,
          type: bad,
          rawTags: { ...baseDoc.rawTags, type: bad },
        });
        expect(parsed.ok).toBe(false);
        if (!parsed.ok) {
          expect(parsed.unavailable).toMatch(
            /Unsupported BattleArmor BLK tech/,
          );
        }
      }
    });

    it('preserves case-insensitive MTF and legacy chassis checks in isClanSourceChassis', () => {
      expect(isClanSourceChassis('CLAN')).toBe(true);
      expect(isClanSourceChassis('mixed (clan chassis)')).toBe(true);
      expect(isClanSourceChassis('Inner Sphere')).toBe(false);
      expect(isClanSourceChassis('Mixed (IS Chassis)')).toBe(false);
      expect(isClanSourceChassis('Mixed')).toBe(false);
      expect(isClanSourceChassis('Mixed Level 2')).toBe(false);
      expect(isClanSourceChassis('Clan Level 1')).toBe(true);
      expect(isClanSourceChassis('Unknown')).toBe(false);
    });

    it('covers SupportVehicle, Infantry, and ProtoMech handlers directly', () => {
      const support = createSupportVehicleHandler().parse(
        parseDoc(
          replaceTag(
            fixtureSource('Hector Road Train Trailer Module (Liquid).blk'),
            'type',
            'IS',
          ).replace(/<year>[\s\S]*?<\/year>/i, '<year>\n3025\n</year>'),
        ),
      );
      expect(support.success).toBe(true);
      if (support.success) {
        expect(
          toCompoundTechLevel(getUnitSourceTechnology(support.data.unit)),
        ).toBe(0);
        expect(support.data.unit.unitType).toBe(UnitType.SUPPORT_VEHICLE);
      }

      const infantry = createInfantryHandler().parse(
        parseDoc(
          fixtureSource('Clan Anti-Infantry Clan Jade Falcon Police.blk'),
        ),
      );
      expect(infantry.success).toBe(true);
      if (infantry.success) {
        expect(
          getUnitSourceTechnology(infantry.data.unit).chassisTechBase,
        ).toBe(TechBase.CLAN);
      }

      const proto = createProtoMechHandler().parse(
        parseDoc(fixtureSource('Centaur 2.blk')),
      );
      expect(proto.success).toBe(true);
      if (proto.success) {
        expect(getUnitSourceTechnology(proto.data.unit).chassisTechBase).toBe(
          TechBase.CLAN,
        );
      }
    });

    it('preserves sourceTechnology alongside failedEquipment and across importBLKDefinition', async () => {
      const baseTank = fixtureSource(
        'Ranger Armored Fighting Vehicle VV22.blk',
      );
      const level5BrokenTank = replaceTag(
        baseTank,
        'type',
        'IS Level 5',
      ).replace(
        '</Front Equipment>',
        'ISUnknownTechProbe9999\n</Front Equipment>',
      );
      const { unit } = loadNative(level5BrokenTank);
      expect(unit.failedEquipment).toEqual(['ISUnknownTechProbe9999']);
      expect(unit.isValid).toBe(false);
      expect(unit.rulesLevel).toBe(RulesLevel.STANDARD);
      expect(getUnitSourceTechnology(unit)).toEqual({
        chassisTechBase: TechBase.INNER_SPHERE,
        rulesLevel: UNOFFICIAL_RULES_LEVEL,
        isMixedTech: false,
      });
      expect(toCompoundTechLevel(getUnitSourceTechnology(unit))).toBe(9);

      const importedLevel5 = await importBLKDefinition(
        replaceTag(baseTank, 'type', 'IS Level 5'),
      );
      expect(importedLevel5.success).toBe(true);
      if (importedLevel5.success) {
        const def = importedLevel5.data.definition as Record<string, unknown>;
        expect(def.techBase).toBe('INNER_SPHERE');
        expect(def.rulesLevel).toBe('UNOFFICIAL');
        expect(def).not.toHaveProperty('techBaseMode');
        expect(def).not.toHaveProperty('isMixedTech');
        const handlerUnit = (def.blkSource as { handlerUnit: typeof unit })
          .handlerUnit;
        expect(
          getUnitSourceTechnology(
            JSON.parse(JSON.stringify(handlerUnit)) as typeof unit,
          ),
        ).toEqual({
          chassisTechBase: TechBase.INNER_SPHERE,
          rulesLevel: UNOFFICIAL_RULES_LEVEL,
          isMixedTech: false,
        });
      }

      const fixedWing = loadNative(
        replaceTag(
          fixtureSource('Boomerang Spotter Plane.blk'),
          'type',
          'IS Level 5',
        ),
      ).unit;
      expect(toCompoundTechLevel(getUnitSourceTechnology(fixedWing))).toBe(9);

      const dropShip = loadNative(
        replaceTag(fixtureSource('M3 Drone CASPAR.blk'), 'type', 'IS Level 4'),
      ).unit;
      expect(dropShip.rulesLevel).toBe(RulesLevel.STANDARD);
      expect(toCompoundTechLevel(getUnitSourceTechnology(dropShip))).toBe(7);

      const warShip = loadNative(
        replaceTag(
          fixtureSource('Vincent Corvette Mk42.blk'),
          'type',
          'Mixed (Clan Chassis) Advanced',
        ),
      ).unit;
      expect(getUnitSourceTechnology(warShip)).toEqual({
        chassisTechBase: TechBase.CLAN,
        rulesLevel: RulesLevel.ADVANCED,
        isMixedTech: true,
      });
      expect(toCompoundTechLevel(getUnitSourceTechnology(warShip))).toBe(6);
    });
  });
});
