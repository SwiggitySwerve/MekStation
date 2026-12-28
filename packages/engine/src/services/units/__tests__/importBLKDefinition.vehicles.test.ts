/**
 * Vehicle BLK import projection fidelity & single-owner authority tests.
 *
 * Verifies that `importBLKDefinition` / `projectVehicleBlkDefinition` delegate
 * support-vehicle BAR and vehicle patchwork decisions to the shared handler
 * and patchwork projection owners (`SupportArmorCodes.ts`, `vehicleHandlerBV.ts`,
 * `vehiclePatchworkProjection.ts`), preserve distinct armor material vs explicit
 * protection rating, match direct handler BV through the public imported
 * definition path (`importBLKDefinition` -> `calculateUnitBV`), preserve the
 * sparse contract for legitimate sources, and fail closed on `armorSourceError`,
 * malformed BAR ratings, missing armor locations, and missing patchwork facts.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `loaders/BLKFile.java:484-532` (`loadSVArmor`)
 *   - `loaders/BLKTankFile.java:284-314` (`setupArmorTypeAndTechLevel`)
 *   - `loaders/BLKVTOLFile.java:141-159` (VTOL armor & patchwork)
 *   - `units/SupportTank.java:61-81`, `SupportVTOL.java:58-78`, `LargeSupportTank.java:59`
 *   - `units/Entity.java:13153-13162,15450-15453` (`getArmorWeight`, `getBARRating`)
 *   - `equipment/EquipmentType.java:92,95,128-136` (`T_ARMOR_PATCHWORK`, `T_ARMOR_COMMERCIAL`, `T_ARMOR_SV_BAR_2..10`)
 *   - `equipment/ArmorType.java:92-102,687-690` (`svArmor`, `forEntity`, Commercial BAR 5)
 *   - `battleValue/BVCalculator.java:363-434` (`processArmor`)
 * - `mm-data`: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */

import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import { createMockBlkDocument as createSparseSupportDoc } from '../handlers/__tests__/SupportVehicleUnitHandler.test-helpers';
import { createSupportVehicleHandler } from '../handlers/SupportVehicleUnitHandler';
import { createVehicleHandler } from '../handlers/VehicleUnitHandler';
import { createVTOLHandler } from '../handlers/VTOLUnitHandler';
import { importBLKDefinition } from '../importBLKDefinition';
import { BlkProjectionError } from '../importBLKDefinition.helpers';
import { projectVehicleBlkDefinition } from '../importBLKDefinition.vehicles';
import vehicleFixtures from '../unitLoaderService/__tests__/fixtures/vehicles.pinned.json';
import { parseBlkOrThrow as parseBlkText } from './parseBlk.test-helpers';

const vehicleHandler = createVehicleHandler();
const vtolHandler = createVTOLHandler();
const supportHandler = createSupportVehicleHandler();

function makeBlk(fields: Readonly<Record<string, string | undefined>>): string {
  return Object.entries(fields)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
    .join('\n\n');
}

function findVehicleFixture(suffix: string): string {
  const row = vehicleFixtures.rows.find((entry) => entry.path.endsWith(suffix));
  if (!row?.content) {
    throw new Error(`Missing pinned vehicle BLK fixture: ${suffix}`);
  }
  return row.content;
}

async function importOk(blkText: string) {
  const imported = await importBLKDefinition(blkText);
  if (!imported.success) {
    throw new Error(
      `Expected import success: ${imported.error.message} (${imported.error.validationErrors?.join('; ') ?? ''})`,
    );
  }
  return imported.data.definition;
}

function supportTankBlk(
  overrides: Readonly<Record<string, string | undefined>> = {},
): string {
  return makeBlk({
    UnitType: 'SupportTank',
    Name: 'Support Fidelity Probe',
    Model: 'SF-1',
    year: '3075',
    type: 'IS Level 3',
    tonnage: '50',
    motion_type: 'Tracked',
    cruiseMP: '4',
    engine_type: '0',
    structural_tech_rating: '3',
    armor_tech_rating: '3',
    armor: '16\n16\n16\n16',
    ...overrides,
  });
}

/** Pinned 50t Tracked SupportTank mixed Hardened + BAR 2 + Commercial (BAR 5) + Clan Ferro-Lamellor = 209 BV. */
const NATIVE_COMMERCIAL_BAR_MIXED_209_BLK = makeBlk({
  UnitType: 'SupportTank',
  Name: 'Patchwork BV Probe',
  Model: 'PW-BV',
  year: '3145',
  type: 'IS Level 3',
  tonnage: '50',
  motion_type: 'Tracked',
  cruiseMP: '4',
  engine_type: '0',
  structural_tech_rating: '3',
  armor_tech_rating: '3',
  armor_type: '7',
  Front_armor_type: '4',
  Front_armor_tech: '0',
  Right_barrating: '2',
  Left_armor_type: '10',
  Left_armor_tech: '0',
  Rear_armor_type: '16',
  Rear_armor_tech: '2',
  armor: '16\n16\n16\n10',
});

/** Pinned mm-data@50f7efef0c9f775b0258f8283525ed4f906e1985: HMRV Salvage Bed (no <barrating>, BAR 0 -> 166 BV). */
const HMRV_SALVAGE_BED_BLK = makeBlk({
  UnitType: 'LargeSupportTank',
  Name: 'HMRV (Hazardous Materials Recovery Vehicle)',
  Model: 'Salvage Bed',
  year: '2822',
  type: 'IS Level 3',
  motion_type: 'Tracked',
  transporters: 'cargobay:100.0:1:1::-1:0',
  cruiseMP: '0',
  engine_type: '8',
  armor_type: '0',
  armor_tech_rating: '4',
  armor_tech_level: '1',
  armor: '30\n40\n40\n40\n40\n54',
  'Body Equipment': 'SV Chassis Mod [Trailer]',
  'Front Equipment': 'Searchlight',
  'Front Right Equipment': 'Lift Hoist/Arresting Hoist\nSearchlight',
  'Front Left Equipment': 'Lift Hoist/Arresting Hoist\nSearchlight',
  'Rear Right Equipment': '',
  'Rear Left Equipment': '',
  'Rear Equipment': 'Backhoe\nSearchlight\nSearchlight',
  structural_tech_rating: '4',
  engine_tech_rating: '4',
  tonnage: '150.0',
  fuel: '0.0',
});

describe('importBLKDefinition vehicle support and patchwork authority', () => {
  describe('direct handler vs public imported-definition BV equivalence', () => {
    it('preserves distinct armor material and explicit protection rating (Hardened + BAR 7, Commercial + BAR 8, Standard + BAR 10)', async () => {
      for (const [armorTypeCode, expectedTag, barRating] of [
        ['4', 'HARDENED', 7],
        ['10', 'COMMERCIAL', 8],
        ['0', 'STANDARD', 10],
      ] as const) {
        const blk = supportTankBlk({
          armor_type: armorTypeCode,
          barrating: String(barRating),
        });
        const parsed = supportHandler.parse(parseBlkText(blk));
        expect(parsed.success).toBe(true);
        if (!parsed.success) return;

        const definition = await importOk(blk);
        expect(definition.armor).toMatchObject({
          type: expectedTag,
          barRating,
          byLocation: { FRONT: 16, RIGHT: 16, LEFT: 16, REAR: 16 },
        });
        expect(calculateUnitBV(definition)).toBe(
          supportHandler.calculateBV(parsed.data.unit),
        );
      }
    });

    it('matches handler BV for changed BAR rating (7) on BAR 2 material (code 43) via BLK and via unit override', async () => {
      // BLK with distinct material (T_ARMOR_SV_BAR_2 = 43) and explicit rating 7 (BLKFile.java:501-513).
      const blk = supportTankBlk({
        armor_type: '43',
        barrating: '7',
      });
      const doc = parseBlkText(blk);
      const parsed = supportHandler.parse(doc);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const directBV = supportHandler.calculateBV(parsed.data.unit);
      const definition = await importOk(blk);
      expect(definition.armor).toEqual({
        type: 'BAR',
        barRating: 7,
        barMaterialRating: 2,
        byLocation: { FRONT: 16, RIGHT: 16, LEFT: 16, REAR: 16 },
      });
      expect(calculateUnitBV(definition)).toBe(directBV);

      // Direct projection of a handler unit whose BAR rating was changed from 2 -> 7 on BAR 2 material
      // must follow unit.barRating instead of re-reading raw document.rawTags.
      const bar2Blk = supportTankBlk({
        armor_type: '43',
        barrating: '2',
      });
      const bar2Doc = parseBlkText(bar2Blk);
      const bar2Parsed = supportHandler.parse(bar2Doc);
      expect(bar2Parsed.success).toBe(true);
      if (!bar2Parsed.success) return;

      const changedUnit = { ...bar2Parsed.data.unit, barRating: 7 };
      const projected = projectVehicleBlkDefinition(bar2Doc, changedUnit);
      expect(projected.armor).toEqual({
        type: 'BAR',
        barRating: 7,
        barMaterialRating: 2,
        byLocation: { FRONT: 16, RIGHT: 16, LEFT: 16, REAR: 16 },
      });
      expect(
        calculateUnitBV({
          id: changedUnit.id,
          unitType: changedUnit.unitType,
          tonnage: changedUnit.tonnage,
          year: bar2Doc.year,
          ...projected,
        }),
      ).toBe(supportHandler.calculateBV(changedUnit));
      expect(supportHandler.calculateBV(changedUnit)).not.toBe(
        supportHandler.calculateBV(bar2Parsed.data.unit),
      );
    });

    it('preserves handler-resolved BAR 5 on sparse synthetic support documents without raw BAR tags', () => {
      const sparseDoc = createSparseSupportDoc({
        tonnage: 20,
        motionType: 'Tracked',
        cruiseMP: 4,
        armor: [10, 10, 10, 10],
        equipmentByLocation: {},
        rawTags: {},
      });
      const parsed = supportHandler.parse(sparseDoc);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const projected = projectVehicleBlkDefinition(
        sparseDoc,
        parsed.data.unit,
      );
      expect(projected.armor).toEqual({
        type: 'BAR',
        barRating: 5,
        byLocation: { FRONT: 10, RIGHT: 10, LEFT: 10, REAR: 10 },
      });
      expect(
        calculateUnitBV({
          id: parsed.data.unit.id,
          unitType: parsed.data.unit.unitType,
          tonnage: parsed.data.unit.tonnage,
          year: sparseDoc.year,
          ...projected,
        }),
      ).toBe(supportHandler.calculateBV(parsed.data.unit));
    });

    it('preserves sparse contract (omits barRating) when native support armor omits <barrating>', async () => {
      for (const [armorTypeCode, expectedTag] of [
        ['0', 'STANDARD'],
        ['4', 'HARDENED'],
        ['43', 'BAR'],
        ['10', 'COMMERCIAL'],
      ] as const) {
        const blk = supportTankBlk({ armor_type: armorTypeCode });
        const parsed = supportHandler.parse(parseBlkText(blk));
        expect(parsed.success).toBe(true);
        if (!parsed.success) return;

        const definition = await importOk(blk);
        expect(definition.armor).toEqual({
          type: expectedTag,
          ...(armorTypeCode === '43' ? { barMaterialRating: 2 } : {}),
          byLocation: { FRONT: 16, RIGHT: 16, LEFT: 16, REAR: 16 },
        });
        expect(definition.armor).not.toHaveProperty('barRating');
        expect(calculateUnitBV(definition)).toBe(
          supportHandler.calculateBV(parsed.data.unit),
        );
      }
    });

    it('matches handler on comma-formatted <barrating> (BuildingBlock.java:245-291)', async () => {
      const blk = supportTankBlk({
        armor_type: '51',
        barrating: '1,0',
      });
      const parsed = supportHandler.parse(parseBlkText(blk));
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const definition = await importOk(blk);
      expect(definition.armor).toMatchObject({ type: 'BAR', barRating: 10 });
      expect(calculateUnitBV(definition)).toBe(
        supportHandler.calculateBV(parsed.data.unit),
      );
    });

    it('matches handler BV 209 for native Commercial + BAR + Hardened + Clan Ferro-Lamellor patchwork without leaking stray top-level barrating', async () => {
      const parsed = supportHandler.parse(
        parseBlkText(NATIVE_COMMERCIAL_BAR_MIXED_209_BLK),
      );
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      expect(supportHandler.calculateBV(parsed.data.unit)).toBe(209);
      const definition = await importOk(NATIVE_COMMERCIAL_BAR_MIXED_209_BLK);
      expect(definition.armor).toEqual({
        type: 'PATCHWORK',
        byLocation: { FRONT: 16, RIGHT: 16, LEFT: 16, REAR: 10 },
        typeByLocation: { FRONT: 4, RIGHT: 43, LEFT: 10, REAR: 16 },
        barRatingByLocation: { FRONT: 10, RIGHT: 2, LEFT: 5, REAR: 10 },
      });
      expect(definition.armor).not.toHaveProperty('barRating');
      expect(calculateUnitBV(definition)).toBe(209);

      // BLKFile.java:485-500: patchwork ignores any stray top-level <barrating>.
      const withStrayBar = `${NATIVE_COMMERCIAL_BAR_MIXED_209_BLK}\n\n<barrating>\n9\n</barrating>`;
      const strayDef = await importOk(withStrayBar);
      expect(strayDef.armor).not.toHaveProperty('barRating');
      expect(calculateUnitBV(strayDef)).toBe(209);
    });

    it('matches handler BV for Combat Tank (303) and VTOL (153) patchwork BLKs', async () => {
      const tankBlk = makeBlk({
        UnitType: 'Tank',
        Name: 'Patchwork Tank Probe',
        Model: 'PW-T1',
        year: '3145',
        type: 'IS Level 3',
        tonnage: '50',
        motion_type: 'Tracked',
        cruiseMP: '4',
        engine_type: '0',
        armor_type: '7',
        Front_armor_type: '4',
        Front_armor_tech: '0',
        Right_armor_type: '3',
        Right_armor_tech: '0',
        Left_armor_type: '0',
        Left_armor_tech: '0',
        Rear_armor_type: '0',
        Rear_armor_tech: '0',
        Turret_armor_type: '16',
        Turret_armor_tech: '2',
        armor: '20\n10\n10\n10\n10',
      });
      const tankParsed = vehicleHandler.parse(parseBlkText(tankBlk));
      expect(tankParsed.success).toBe(true);
      if (!tankParsed.success) return;
      const tankDef = await importOk(tankBlk);
      expect(tankDef.armor).toEqual({
        type: 'PATCHWORK',
        byLocation: { FRONT: 20, RIGHT: 10, LEFT: 10, REAR: 10, TURRET: 10 },
        typeByLocation: { FRONT: 4, RIGHT: 3, LEFT: 0, REAR: 0, TURRET: 16 },
      });
      expect(tankDef.armor).not.toHaveProperty('barRatingByLocation');
      expect(calculateUnitBV(tankDef)).toBe(303);
      expect(calculateUnitBV(tankDef)).toBe(
        vehicleHandler.calculateBV(tankParsed.data.unit),
      );

      const vtolBlk = makeBlk({
        UnitType: 'VTOL',
        Name: 'Patchwork VTOL Probe',
        Model: 'PW-V1',
        year: '3145',
        type: 'IS Level 3',
        tonnage: '20',
        motion_type: 'VTOL',
        cruiseMP: '8',
        engine_type: '0',
        armor_type: '7',
        Front_armor_type: '4',
        Right_armor_type: '0',
        Left_armor_type: '0',
        Rear_armor_type: '0',
        Rotor_armor_type: '2',
        armor: '10\n8\n8\n6\n2',
      });
      const vtolParsed = vtolHandler.parse(parseBlkText(vtolBlk));
      expect(vtolParsed.success).toBe(true);
      if (!vtolParsed.success) return;
      const vtolDef = await importOk(vtolBlk);
      expect(vtolDef.armor).toEqual({
        type: 'PATCHWORK',
        byLocation: { FRONT: 10, RIGHT: 8, LEFT: 8, REAR: 6, ROTOR: 2 },
        typeByLocation: { FRONT: 4, RIGHT: 0, LEFT: 0, REAR: 0, ROTOR: 2 },
      });
      expect(calculateUnitBV(vtolDef)).toBe(153);
      expect(calculateUnitBV(vtolDef)).toBe(
        vtolHandler.calculateBV(vtolParsed.data.unit),
      );
    });

    it('matches handler BV on normal pinned support and combat BLKs', async () => {
      const hmrvParsed = supportHandler.parse(
        parseBlkText(HMRV_SALVAGE_BED_BLK),
      );
      expect(hmrvParsed.success).toBe(true);
      if (!hmrvParsed.success) return;
      const hmrvDef = await importOk(HMRV_SALVAGE_BED_BLK);
      expect(hmrvDef.armor).not.toHaveProperty('barRating');
      expect(calculateUnitBV(hmrvDef)).toBe(166);
      expect(calculateUnitBV(hmrvDef)).toBe(
        supportHandler.calculateBV(hmrvParsed.data.unit),
      );

      const boreasBlk = findVehicleFixture(
        'Boreas Cavalry Hovercraft Prime.blk',
      );
      const boreasParsed = supportHandler.parse(parseBlkText(boreasBlk));
      expect(boreasParsed.success).toBe(true);
      if (!boreasParsed.success) return;
      const boreasDef = await importOk(boreasBlk);
      expect(calculateUnitBV(boreasDef)).toBe(
        supportHandler.calculateBV(boreasParsed.data.unit),
      );

      const tamerlaneBlk = findVehicleFixture(
        'Tamerlane Strike Sled (Flamer).blk',
      );
      const tamerlaneParsed = vehicleHandler.parse(parseBlkText(tamerlaneBlk));
      expect(tamerlaneParsed.success).toBe(true);
      if (!tamerlaneParsed.success) return;
      const tamerlaneDef = await importOk(tamerlaneBlk);
      expect(calculateUnitBV(tamerlaneDef)).toBe(
        vehicleHandler.calculateBV(tamerlaneParsed.data.unit),
      );

      const skadiBlk = findVehicleFixture('Skadi Swift Attack VTOL.blk');
      const skadiParsed = vtolHandler.parse(parseBlkText(skadiBlk));
      expect(skadiParsed.success).toBe(true);
      if (!skadiParsed.success) return;
      const skadiDef = await importOk(skadiBlk);
      expect(calculateUnitBV(skadiDef)).toBe(
        vtolHandler.calculateBV(skadiParsed.data.unit),
      );
    });
  });

  describe('fail-closed on armorSourceError, malformed BAR, missing armor locations, and missing patchwork facts', () => {
    it('fails closed when native SupportTank omits both <armor_type> and <barrating> (BLKFile.java:518)', async () => {
      const result = await importBLKDefinition(supportTankBlk());
      expect(result).toMatchObject({
        success: false,
        error: {
          validationErrors: expect.arrayContaining([
            expect.stringMatching(/armor_type/i),
          ]),
        },
      });
    });

    it('fails closed when native SupportTank has malformed <armor_type>', async () => {
      const result = await importBLKDefinition(
        supportTankBlk({ armor_type: 'bogus', barrating: '7' }),
      );
      expect(result).toMatchObject({
        success: false,
        error: {
          validationErrors: expect.arrayContaining([
            expect.stringMatching(/armor_type/i),
          ]),
        },
      });
    });

    it.each([
      [
        'non-integer barrating',
        { armor_type: '48', barrating: 'not-a-number' },
      ],
      ['out-of-range low barrating', { armor_type: '43', barrating: '1' }],
      ['out-of-range high barrating', { armor_type: '51', barrating: '11' }],
      ['out-of-range bar fallback', { armor_type: '51', bar: '11' }],
      [
        'malformed barrating taking precedence over valid bar',
        { armor_type: '48', barrating: 'bad', bar: '7' },
      ],
    ] as const)('fails closed on %s', async (_label, overrides) => {
      const result = await importBLKDefinition(supportTankBlk(overrides));
      expect(result).toMatchObject({
        success: false,
        error: {
          validationErrors: expect.arrayContaining([
            expect.stringMatching(/BAR/i),
          ]),
        },
      });
    });

    it('fails closed when projectVehicleBlkDefinition receives unit.armorSourceError or invalid unit.barRating', () => {
      const doc = parseBlkText(
        supportTankBlk({ armor_type: '48', barrating: '7' }),
      );
      const parsed = supportHandler.parse(doc);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      expect(() =>
        projectVehicleBlkDefinition(doc, {
          ...parsed.data.unit,
          armorSourceError: 'corrupt support armor source',
        }),
      ).toThrow(BlkProjectionError);

      for (const badBar of [-1, 1, 11, Number.NaN, 4.5]) {
        expect(() =>
          projectVehicleBlkDefinition(doc, {
            ...parsed.data.unit,
            barRating: badBar,
          }),
        ).toThrow(BlkProjectionError);
      }
    });

    it('fails closed when an installed armor location is missing or invalid instead of defaulting to zero', () => {
      const doc = parseBlkText(
        supportTankBlk({ armor_type: '48', barrating: '7' }),
      );
      const parsed = supportHandler.parse(doc);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const missingRear = { ...parsed.data.unit.armorByLocation };
      delete (missingRear as Record<string, number>).Rear;
      expect(() =>
        projectVehicleBlkDefinition(doc, {
          ...parsed.data.unit,
          armorByLocation: missingRear,
        }),
      ).toThrow(BlkProjectionError);

      for (const badPoints of [undefined, Number.NaN, -2, 1.5]) {
        expect(() =>
          projectVehicleBlkDefinition(doc, {
            ...parsed.data.unit,
            armorByLocation: {
              ...parsed.data.unit.armorByLocation,
              Rear: badPoints as unknown as number,
            },
          }),
        ).toThrow(BlkProjectionError);
      }

      // Excluding Body when structureLocations is omitted avoids phantom BODY: 0.
      const withoutStructureLocations = {
        ...parsed.data.unit,
        structureLocations: undefined,
        armorByLocation: {
          Front: 16,
          Right: 16,
          Left: 16,
          Rear: 16,
          Body: 0,
        } as unknown as typeof parsed.data.unit.armorByLocation,
      };
      const projected = projectVehicleBlkDefinition(
        doc,
        withoutStructureLocations,
      );
      expect(projected.armor).toEqual({
        type: 'BAR',
        barRating: 7,
        byLocation: { FRONT: 16, RIGHT: 16, LEFT: 16, REAR: 16 },
      });

      // Empty armored locations (only Body) must fail closed.
      expect(() =>
        projectVehicleBlkDefinition(doc, {
          ...parsed.data.unit,
          structureLocations: ['Body'],
          armorByLocation: {
            Body: 0,
          } as unknown as typeof parsed.data.unit.armorByLocation,
        }),
      ).toThrow(BlkProjectionError);
    });

    it('fails closed on missing or invalid patchwork armor facts for combat and support vehicles', async () => {
      const tankMissingTurret = makeBlk({
        UnitType: 'Tank',
        Name: 'Missing Patchwork Tank',
        Model: 'PW-MISS',
        year: '3145',
        type: 'IS Level 3',
        tonnage: '50',
        motion_type: 'Tracked',
        cruiseMP: '4',
        engine_type: '0',
        armor_type: '7',
        Front_armor_type: '4',
        Right_armor_type: '0',
        Left_armor_type: '0',
        Rear_armor_type: '0',
        armor: '20\n10\n10\n10\n10',
      });
      expect(await importBLKDefinition(tankMissingTurret)).toMatchObject({
        success: false,
        error: {
          validationErrors: expect.arrayContaining([
            expect.stringMatching(/Turret/i),
          ]),
        },
      });

      const vtolMissingRotor = makeBlk({
        UnitType: 'VTOL',
        Name: 'Missing Patchwork VTOL',
        Model: 'PW-V-MISS',
        year: '3145',
        type: 'IS Level 3',
        tonnage: '20',
        motion_type: 'VTOL',
        cruiseMP: '8',
        engine_type: '0',
        armor_type: '7',
        Front_armor_type: '4',
        Right_armor_type: '0',
        Left_armor_type: '0',
        Rear_armor_type: '0',
        armor: '10\n8\n8\n6\n2',
      });
      expect(await importBLKDefinition(vtolMissingRotor)).toMatchObject({
        success: false,
        error: {
          validationErrors: expect.arrayContaining([
            expect.stringMatching(/Rotor/i),
          ]),
        },
      });

      const supportMissingRear = supportTankBlk({
        armor_type: '7',
        Front_armor_type: '4',
        Right_barrating: '2',
        Left_armor_type: '10',
      });
      expect(await importBLKDefinition(supportMissingRear)).toMatchObject({
        success: false,
        error: {
          validationErrors: expect.arrayContaining([
            expect.stringMatching(/Rear/i),
          ]),
        },
      });

      const supportContradictory = supportTankBlk({
        armor_type: '7',
        Front_armor_type: '4',
        Right_barrating: '2',
        Right_armor_type: '48',
        Left_armor_type: '10',
        Rear_armor_type: '0',
      });
      expect(await importBLKDefinition(supportContradictory)).toMatchObject({
        success: false,
        error: {
          validationErrors: expect.arrayContaining([
            expect.stringMatching(/Contradictory/i),
          ]),
        },
      });

      // Direct projection of patchwork support unit missing patchworkArmors fails closed.
      const patchDoc = parseBlkText(NATIVE_COMMERCIAL_BAR_MIXED_209_BLK);
      const patchParsed = supportHandler.parse(patchDoc);
      expect(patchParsed.success).toBe(true);
      if (!patchParsed.success) return;

      expect(() =>
        projectVehicleBlkDefinition(patchDoc, {
          ...patchParsed.data.unit,
          patchworkArmors: undefined,
        }),
      ).toThrow(BlkProjectionError);
    });
  });
});

it.each(['WiGE', 'Glider', 'gLiDeR'])(
  'rates the engine of a %s tank as a WiGE (EntityMovementMode.java:285-286)',
  async (motionType) => {
    const blocks = {
      UnitType: 'Tank',
      Name: 'Probe',
      Model: '1',
      year: 3100,
      type: 'IS Level 3',
      motion_type: motionType,
      cruiseMP: 5,
      engine_type: 1,
      armor_type: 0,
      armor_tech_rating: 0,
      armor_tech_level: 1,
      armor: '20\n15\n15\n10\n15',
      tonnage: '40.0',
    };
    const source = Object.entries(blocks)
      .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
      .join('\n');

    await expect(importBLKDefinition(source)).resolves.toMatchObject({
      success: true,
      data: {
        definition: { motionType: 'WiGE', engine: { rating: 85 } },
        warnings: [],
      },
    });
  },
);

it.each(['bogus', 'cargobay:x:1'])(
  'loads a support vehicle with the damaged transporter %s as invalid',
  async (transporter) => {
    const source = vehicleFixtures.rows
      .find((row) => row.kind === 'SupportTank')!
      .content.replace(
        /<transporters>[^<]*<\/transporters>/,
        `<transporters>\n${transporter}\n</transporters>`,
      );
    await expect(importBLKDefinition(source)).resolves.toMatchObject({
      success: true,
      data: {
        definition: {
          isValid: false,
          validationErrors: [`Construction weight unavailable: ${transporter}`],
        },
      },
    });
  },
);
