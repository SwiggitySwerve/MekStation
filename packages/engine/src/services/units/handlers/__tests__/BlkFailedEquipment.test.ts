/**
 * Focused runtime integration tests for BLK handler failed-equipment checking
 * (`AbstractUnitTypeHandler` + `blkFailedEquipment` + `packages/engine/src/utils/validation/failedEquipment.ts`).
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json` `goalPins`:
 * `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`,
 * `mm-data` `50f7efef0c9f775b0258f8283525ed4f906e1985`):
 * - `units/Entity.java:710,5186-5188,5248-5250`
 * - `verifier/TestEntity.java:137-163,276-283,1624-1638`
 * - `verifier/TestXMLOption.java:66-68,79-80,168-175,193-195`
 * - `testresources/data/mekfiles/UnitVerifierOptions.xml:43-45,93-94,144-145`
 * - `verifier/TestTank.java:420`, `TestSupportVehicle.java:1213`,
 *   `TestAero.java:825`, `TestSmallCraft.java:575`,
 *   `TestAdvancedAerospace.java:676`, `TestBattleArmor.java:1084`,
 *   `TestProtoMek.java:265`, `TestInfantry.java:176-307`
 * - `loaders/BLKFile.java:248-395,404-482`
 * - `loaders/BLKTankFile.java:216-226,277`, `BLKVTOLFile.java:198`,
 *   `BLKSupportTankFile.java:201`, `BLKSupportVTOLFile.java:197`,
 *   `BLKLargeSupportTankFile.java:207`, `BLKAeroSpaceFighterFile.java:214`,
 *   `BLKConvFighterFile.java:176`, `BLKFixedWingSupportFile.java:175`,
 *   `BLKBattleArmorFile.java:169`
 * - `loaders/BLKSmallCraftFile.java:190-207`, `BLKDropshipFile.java:205-227`,
 *   `BLKJumpshipFile.java:244-267`, `BLKSpaceStationFile.java:241-258`,
 *   `BLKWarshipFile.java:275-301,413-427`, `BLKProtoMekFile.java:140-165,216-247`
 * - `units/FixedWingSupport.java:131-133`
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { IBaseUnit } from '@/types/unit/BaseUnitInterfaces';
import type { IUnitTypeHandler } from '@/types/unit/UnitTypeHandler';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getUnitTypeRegistry } from '@/services/units/UnitTypeRegistry';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { createAerospaceHandler } from '../AerospaceUnitHandler';
import { createBattleArmorHandler } from '../BattleArmorUnitHandler';
import { createConventionalFighterHandler } from '../ConventionalFighterUnitHandler';
import { createDropShipHandler } from '../DropShipUnitHandler';
import { FixedWingSupportUnitHandler } from '../FixedWingSupportUnitHandler';
import { createInfantryHandler } from '../InfantryUnitHandler';
import { initializeUnitTypeHandlers } from '../initializeHandlers';
import { createJumpShipHandler } from '../JumpShipUnitHandler';
import { createProtoMechHandler } from '../ProtoMechUnitHandler';
import { createSmallCraftHandler } from '../SmallCraftUnitHandler';
import { createSpaceStationHandler } from '../SpaceStationUnitHandler';
import { createSupportVehicleHandler } from '../SupportVehicleUnitHandler';
import { createVehicleHandler } from '../VehicleUnitHandler';
import { createVTOLHandler } from '../VTOLUnitHandler';
import { createWarShipHandler } from '../WarShipUnitHandler';
import aerospaceFixtures from './fixtures/aerospace-capital-validity.json';
import fixedWingFixtures from './fixtures/fixed-wing-support.json';
import protoFixtures from './fixtures/native-protomek.json';
import personnelFixtures from './fixtures/personnel-validity.json';
import supportLocationFixtures from './fixtures/support-handler-locations.pinned-sources.json';
import supportValidityFixtures from './fixtures/support-handler-validity.pinned-sources.json';
import vehicleLocationFixtures from './fixtures/vehicle-handler-locations.pinned-sources.json';

const parser = new BlkParserService();

beforeAll(() => {
  initializeUnitTypeHandlers();
});

const ALL_FIXTURE_ROWS: readonly {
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
  const row = ALL_FIXTURE_ROWS.find((r) => r.path.includes(pathFragment));
  if (!row) {
    throw new Error(`Missing committed pinned fixture: ${pathFragment}`);
  }
  return row.content;
}

function parseBlk(content: string): IBlkDocument {
  const parsed = parser.parse(content);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${JSON.stringify(parsed.error)}`);
  }
  return parsed.data.document;
}

function loadThroughRegistry(content: string) {
  const doc = parseBlk(content);
  const handler = getUnitTypeRegistry().getHandlerForDocument(doc);
  if (!handler) {
    throw new Error(`No handler registered for BLK unitType ${doc.unitType}`);
  }
  const result = handler.parse(doc);
  if (!result.success) {
    throw new Error(
      `Handler ${handler.displayName} parse failed: ${JSON.stringify(result.error)}`,
    );
  }
  const unit = result.data.unit;
  const validation = handler.validate(unit);
  return { doc, handler, unit, validation };
}

function appendToEquipmentBlock(
  content: string,
  tagName: string,
  itemLine: string,
): string {
  const closing = `</${tagName}>`;
  if (content.includes(closing)) {
    return content.replace(closing, `${itemLine}\n${closing}`);
  }
  return `${content.trimEnd()}\n\n<${tagName}>\n${itemLine}\n</${tagName}>\n`;
}

function appendSlotless(content: string, ...items: string[]): string {
  return appendToEquipmentBlock(
    content,
    'slotless_equipment',
    items.join('\n'),
  );
}

function failedEquipMessages(errors: readonly string[]): string[] {
  return errors.filter((e) => e.startsWith('Equipment that Failed to Load:'));
}

const VALID_CONV_FIGHTER_BLK = `<BlockVersion>
1
</BlockVersion>
<Version>
MAM0
</Version>
<UnitType>
ConvFighter
</UnitType>
<Name>
Probe
</Name>
<Model>
CF-1
</Model>
<year>
3050
</year>
<type>
IS Level 2
</type>
<tonnage>
20.0
</tonnage>
<SafeThrust>
5
</SafeThrust>
<heatsinks>
0
</heatsinks>
<sink_type>
0
</sink_type>
<fuel>
200
</fuel>
<engine_type>
1
</engine_type>
<armor_type>
0
</armor_type>
<armor>
16
12
12
8
</armor>
<Nose Equipment>
ISMachineGun
IS Machine Gun Ammo - Half
</Nose Equipment>
<Left Wing Equipment>
</Left Wing Equipment>
<Right Wing Equipment>
</Right Wing Equipment>
<Aft Equipment>
</Aft Equipment>
`;

const UNKNOWN_TOKEN = 'ISUnknownProbeEquipment9999';

describe('BLK handler failed-equipment runtime integration', () => {
  describe('valid controls across all BLK handler families produce zero failed-equipment errors', () => {
    it.each([
      ['Tank', fixtureSource('Ranger Armored Fighting Vehicle VV22.blk')],
      ['VTOL', fixtureSource('Skadi Swift Attack VTOL.blk')],
      [
        'SupportTank',
        fixtureSource('Hector Road Train Trailer Module (Liquid).blk'),
      ],
      [
        'LargeSupportTank',
        fixtureSource(
          'HMRV (Hazardous Materials Recovery Vehicle) Oppie O-65.blk',
        ),
      ],
      ['SupportVTOL', fixtureSource('HTE Micro-Copter.blk')],
      ['FixedWingSupport', fixtureSource('Boomerang Spotter Plane.blk')],
      ['AeroSpaceFighter', fixtureSource('Tomahawk THK-63-EC.blk')],
      ['ConvFighter', VALID_CONV_FIGHTER_BLK],
      ['SmallCraft', fixtureSource('Intrepid Assault Craft (2331).blk')],
      ['Dropship', fixtureSource('M3 Drone CASPAR.blk')],
      ['Jumpship', fixtureSource('Quetzalcoatl-Scout JumpShip.blk')],
      ['Warship', fixtureSource('Vincent Corvette Mk42.blk')],
      ['SpaceStation', fixtureSource('Drake SDS Control Station.blk')],
      ['BattleArmor', fixtureSource('Achileus BA (Sqd 4) [David].blk')],
      ['ProtoMek', fixtureSource('Centaur 2.blk')],
      [
        'Infantry',
        fixtureSource('Clan Anti-Infantry Clan Jade Falcon Police.blk'),
      ],
    ] as const)(
      '%s valid control has no failed equipment',
      (_label, content) => {
        const { unit, validation } = loadThroughRegistry(content);
        expect(unit.failedEquipment).toBeUndefined();
        expect(failedEquipMessages(validation.errors)).toEqual([]);
        expect(unit.isValid).toBe(validation.isValid);
        expect(unit.validationErrors).toEqual(validation.errors);
      },
    );
  });

  describe('every active BLK verifier consumer rejects unknown located equipment in parse & validate', () => {
    it.each([
      [
        'Tank (TestTank:420)',
        fixtureSource('Ranger Armored Fighting Vehicle VV22.blk'),
        'Front Equipment',
      ],
      [
        'VTOL (TestTank:420)',
        fixtureSource('Skadi Swift Attack VTOL.blk'),
        'Front Equipment',
      ],
      [
        'SupportTank (TestSupportVehicle:1213)',
        fixtureSource('Hector Road Train Trailer Module (Liquid).blk'),
        'Body Equipment',
      ],
      [
        'LargeSupportTank (TestSupportVehicle:1213)',
        fixtureSource('Dromedary Water Transport.blk'),
        'Front Equipment',
      ],
      [
        'SupportVTOL (TestSupportVehicle:1213)',
        fixtureSource('HTE Micro-Copter.blk'),
        'Body Equipment',
      ],
      [
        'FixedWingSupport (TestSupportVehicle:1213)',
        fixtureSource('Boomerang Spotter Plane.blk'),
        'Nose Equipment',
      ],
      [
        'AeroSpaceFighter (TestAero:825)',
        fixtureSource('Tomahawk THK-63-EC.blk'),
        'Nose Equipment',
      ],
      ['ConvFighter (TestAero:825)', VALID_CONV_FIGHTER_BLK, 'Nose Equipment'],
      [
        'SmallCraft (TestSmallCraft:575)',
        fixtureSource('Intrepid Assault Craft (2331).blk'),
        'Nose Equipment',
      ],
      [
        'Dropship (TestSmallCraft:575)',
        fixtureSource('M3 Drone CASPAR.blk'),
        'Nose Equipment',
      ],
      [
        'Jumpship (TestAdvancedAerospace:676)',
        fixtureSource('Quetzalcoatl-Scout JumpShip.blk'),
        'Nose Equipment',
      ],
      [
        'Warship (TestAdvancedAerospace:676)',
        fixtureSource('Vincent Corvette Mk42.blk'),
        'Nose Equipment',
      ],
      [
        'SpaceStation (TestAdvancedAerospace:676)',
        fixtureSource('Drake SDS Control Station.blk'),
        'Nose Equipment',
      ],
      [
        'BattleArmor (TestBattleArmor:1084)',
        fixtureSource('Achileus BA (Sqd 4) [David].blk'),
        'Squad Equipment',
      ],
    ] as const)('%s rejects unknown located mount', (_label, base, block) => {
      const edited = appendToEquipmentBlock(base, block, UNKNOWN_TOKEN);
      const { unit, validation } = loadThroughRegistry(edited);

      expect(unit.failedEquipment).toEqual([UNKNOWN_TOKEN]);
      expect(unit.isValid).toBe(false);
      expect(validation.isValid).toBe(false);
      expect(failedEquipMessages(validation.errors)).toEqual([
        `Equipment that Failed to Load: ${UNKNOWN_TOKEN}`,
      ]);
      expect(unit.validationErrors).toEqual(validation.errors);
    });

    it('rejects WarShip orphan bay ammo placed before first weapon in an arc (BLKWarshipFile.java:413-427)', () => {
      const base = fixtureSource('Vincent Corvette Mk42.blk');
      const edited = base.replace(
        '<Hull Equipment>',
        '<Hull Equipment>\nCLAMS Ammo:24',
      );
      const { unit, validation } = loadThroughRegistry(edited);

      expect(unit.failedEquipment).toEqual(['CLAMS Ammo']);
      expect(unit.isValid).toBe(false);
      expect(validation.isValid).toBe(false);
      expect(failedEquipMessages(validation.errors)).toEqual([
        'Equipment that Failed to Load: CLAMS Ammo',
      ]);
      expect(unit.validationErrors).toEqual(validation.errors);
    });
  });

  describe('native <slotless_equipment> enforcement matches pinned BLKFile.loadSlotlessEquipment callers', () => {
    it.each([
      [
        'Tank (BLKTankFile:277)',
        fixtureSource('Ranger Armored Fighting Vehicle VV22.blk'),
      ],
      ['VTOL (BLKVTOLFile:198)', fixtureSource('Skadi Swift Attack VTOL.blk')],
      [
        'SupportTank (BLKSupportTankFile:201)',
        fixtureSource('Hector Road Train Trailer Module (Liquid).blk'),
      ],
      [
        'SupportVTOL (BLKSupportVTOLFile:197)',
        fixtureSource('HTE Micro-Copter.blk'),
      ],
      [
        'LargeSupportTank (BLKLargeSupportTankFile:207)',
        fixtureSource('Dromedary Water Transport.blk'),
      ],
      [
        'AeroSpaceFighter (BLKAeroSpaceFighterFile:214)',
        fixtureSource('Tomahawk THK-63-EC.blk'),
      ],
      ['ConvFighter (BLKConvFighterFile:176)', VALID_CONV_FIGHTER_BLK],
      [
        'FixedWingSupport (BLKFixedWingSupportFile:175)',
        fixtureSource('Boomerang Spotter Plane.blk'),
      ],
      [
        'BattleArmor (BLKBattleArmorFile:169)',
        fixtureSource('Achileus BA (Sqd 4) [David].blk'),
      ],
    ] as const)(
      '%s rejects unknown native slotless equipment',
      (_label, base) => {
        const edited = appendSlotless(base, `${UNKNOWN_TOKEN}:OMNI`);
        const { unit, validation } = loadThroughRegistry(edited);

        expect(unit.failedEquipment).toEqual([UNKNOWN_TOKEN]);
        expect(unit.isValid).toBe(false);
        expect(validation.isValid).toBe(false);
        expect(failedEquipMessages(validation.errors)).toEqual([
          `Equipment that Failed to Load: ${UNKNOWN_TOKEN}`,
        ]);
        expect(unit.validationErrors).toEqual(validation.errors);
      },
    );

    it('accepts valid native slotless equipment on supporting loaders (CLCASE on Clan Tank)', () => {
      const base = fixtureSource(
        'Zephyros Infantry Support Vehicle (Dual Turret).blk',
      );
      const { unit, validation } = loadThroughRegistry(
        appendSlotless(base, 'CLCASE'),
      );
      expect(unit.failedEquipment).toBeUndefined();
      expect(failedEquipMessages(validation.errors)).toEqual([]);
    });

    it.each([
      [
        'SmallCraft (BLKSmallCraftFile:190-207)',
        fixtureSource('Intrepid Assault Craft (2331).blk'),
      ],
      [
        'Dropship (BLKDropshipFile:205-227)',
        fixtureSource('M3 Drone CASPAR.blk'),
      ],
      [
        'Jumpship (BLKJumpshipFile:244-267)',
        fixtureSource('Quetzalcoatl-Scout JumpShip.blk'),
      ],
      [
        'Warship (BLKWarshipFile:275-301)',
        fixtureSource('Vincent Corvette Mk42.blk'),
      ],
      [
        'SpaceStation (BLKSpaceStationFile:241-258)',
        fixtureSource('Drake SDS Control Station.blk'),
      ],
      ['ProtoMek (BLKProtoMekFile:140-165)', fixtureSource('Centaur 2.blk')],
    ] as const)(
      '%s ignores unknown <slotless_equipment> because pinned loader never calls loadSlotlessEquipment',
      (_label, base) => {
        const edited = appendSlotless(base, UNKNOWN_TOKEN);
        const { unit, validation } = loadThroughRegistry(edited);
        expect(unit.failedEquipment).toBeUndefined();
        expect(failedEquipMessages(validation.errors)).toEqual([]);
      },
    );
  });

  describe('ProtoMek loader drop vs explicit verifier input, and Infantry non-consumer skip', () => {
    it('ProtoMechUnitHandler.parse drops unknown located items per BLKProtoMekFile.java:216-247 while validate rejects explicit failedEquipment per TestProtoMek.java:265', () => {
      const base = fixtureSource('Centaur 2.blk');
      const edited = appendToEquipmentBlock(
        base,
        'Body Equipment',
        UNKNOWN_TOKEN,
      );
      const { handler, unit, validation } = loadThroughRegistry(edited);

      expect(unit.failedEquipment).toBeUndefined();
      expect(failedEquipMessages(validation.errors)).toEqual([]);

      const explicitValidation = handler.validate({
        ...unit,
        failedEquipment: [UNKNOWN_TOKEN],
      });
      expect(explicitValidation.isValid).toBe(false);
      expect(failedEquipMessages(explicitValidation.errors)).toEqual([
        `Equipment that Failed to Load: ${UNKNOWN_TOKEN}`,
      ]);
    });

    it('InfantryUnitHandler skips failed equipment in both parse and direct validate (TestInfantry.java:176-307)', () => {
      const base = fixtureSource(
        'Clan Anti-Infantry Clan Jade Falcon Police.blk',
      );
      const edited = appendSlotless(
        appendToEquipmentBlock(base, 'Troopers Equipment', UNKNOWN_TOKEN),
        UNKNOWN_TOKEN,
      );
      const { handler, unit, validation } = loadThroughRegistry(edited);

      expect(unit.failedEquipment).toBeUndefined();
      expect(failedEquipMessages(validation.errors)).toEqual([]);

      const direct = handler.validate({
        ...unit,
        failedEquipment: [UNKNOWN_TOKEN],
      });
      expect(failedEquipMessages(direct.errors)).toEqual([]);
      expect(direct.isValid).toBe(validation.isValid);
    });
  });

  describe('ignore policy and unread location blocks', () => {
    it.each([
      ['Claw (THB)'],
      ['CC Sensors'],
      ['Command Console'],
      ['Dual Cockpit'],
    ] as const)(
      'does NOT ignore Mek-only ignore token %s on BLK consumers (UnitVerifierOptions.xml:43-45,93-94,144-145)',
      (mekIgnoredToken) => {
        const tank = loadThroughRegistry(
          appendToEquipmentBlock(
            fixtureSource('Ranger Armored Fighting Vehicle VV22.blk'),
            'Front Equipment',
            mekIgnoredToken,
          ),
        );
        expect(failedEquipMessages(tank.validation.errors)).toEqual([
          `Equipment that Failed to Load: ${mekIgnoredToken}`,
        ]);

        const aero = loadThroughRegistry(
          appendToEquipmentBlock(
            fixtureSource('Tomahawk THK-63-EC.blk'),
            'Nose Equipment',
            mekIgnoredToken,
          ),
        );
        expect(failedEquipMessages(aero.validation.errors)).toEqual([
          `Equipment that Failed to Load: ${mekIgnoredToken}`,
        ]);

        const ba = loadThroughRegistry(
          appendToEquipmentBlock(
            fixtureSource('Achileus BA (Sqd 4) [David].blk'),
            'Squad Equipment',
            mekIgnoredToken,
          ),
        );
        expect(failedEquipMessages(ba.validation.errors)).toEqual([
          `Equipment that Failed to Load: ${mekIgnoredToken}`,
        ]);

        const proto = loadThroughRegistry(fixtureSource('Centaur 2.blk'));
        const protoCheck = proto.handler.validate({
          ...proto.unit,
          failedEquipment: [mekIgnoredToken],
        });
        expect(failedEquipMessages(protoCheck.errors)).toEqual([
          `Equipment that Failed to Load: ${mekIgnoredToken}`,
        ]);
      },
    );

    it('ignores unknown equipment placed in an unread BLK location block (Turret on turretless 5-armor VTOL, BLKVTOLFile.java:164-172)', () => {
      const turretlessVtol = fixtureSource(
        'Donar Assault Helicopter (Close Support).blk',
      );
      const edited = appendToEquipmentBlock(
        turretlessVtol,
        'Turret Equipment',
        UNKNOWN_TOKEN,
      );
      const { unit, validation } = loadThroughRegistry(edited);
      expect(unit.failedEquipment).toBeUndefined();
      expect(failedEquipMessages(validation.errors)).toEqual([]);
    });
  });

  describe('independent mass diagnostics & mass-unknown-but-known identity', () => {
    it('SupportVehicle with a known mount of unknown mass fails construction without a failed-equipment error', () => {
      const hoverpod = fixtureSource('Hoverpod.blk').replace(
        /<tonnage>[\s\S]*?<\/tonnage>/,
        '<tonnage>\n4.0\n</tonnage>',
      );
      const edited = appendToEquipmentBlock(
        hoverpod,
        'Body Equipment',
        // A clip count that is no number: the weapon is known, its weight is not.
        'InfantryLaserRifle:SIZE:x',
      );
      const { unit, validation } = loadThroughRegistry(edited);
      expect(validation.errors).toEqual([
        expect.stringMatching(
          /Construction weight unavailable:.*InfantryLaserRifle/,
        ),
      ]);
      expect(unit.totalWeight).toBeNaN();
      expect(unit.remainingTonnage).toBeNaN();
      expect(unit.failedEquipment).toBeUndefined();
      expect(failedEquipMessages(validation.errors)).toEqual([]);
      expect(validation.isValid).toBe(false);
    });

    it('BattleArmor with known ammo missing :Shots<n># mass input fails mass without emitting a failed-equipment error', () => {
      const base = fixtureSource('Achileus BA (Sqd 4) [David].blk');
      const edited = appendToEquipmentBlock(
        base,
        'Squad Equipment',
        'BA-SRM2 Ammo:Body',
      );
      const { unit, validation } = loadThroughRegistry(edited);

      expect(unit.failedEquipment).toBeUndefined();
      expect(failedEquipMessages(validation.errors)).toEqual([]);
      expect(validation.isValid).toBe(false);
      expect(
        validation.errors.some((e) =>
          e.startsWith('Construction weight unavailable:'),
        ),
      ).toBe(true);
    });

    it('Aerospace Fighter with unknown mount preserves independent mass unavailability diagnostic alongside failed-equipment error', () => {
      const base = fixtureSource('Scytha A.blk');
      const edited = base.replaceAll('CLLRM20:OMNI', 'NoSuchMount:OMNI');
      const { unit, validation, handler } = loadThroughRegistry(edited);

      expect(unit.failedEquipment).toEqual(['NoSuchMount']);
      expect(validation.isValid).toBe(false);
      expect(
        validation.errors.some((e) =>
          e.startsWith('Construction weight unavailable:'),
        ),
      ).toBe(true);
      expect(failedEquipMessages(validation.errors)).toEqual([
        'Equipment that Failed to Load: NoSuchMount',
      ]);
      expect(() => handler.calculateWeight(unit)).toThrow(/NoSuchMount/);
    });
  });

  describe('no duplication, directly supplied failedEquipment, and stale snapshot prevention', () => {
    it('tracks repeated unknown mounts and native+snapshot overlap without duplicating errors', () => {
      const base = fixtureSource('Tomahawk THK-63-EC.blk');
      const edited = appendSlotless(
        appendToEquipmentBlock(
          appendToEquipmentBlock(base, 'Nose Equipment', UNKNOWN_TOKEN),
          'Aft Equipment',
          UNKNOWN_TOKEN,
        ),
        UNKNOWN_TOKEN,
      );
      const { unit, handler, validation } = loadThroughRegistry(edited);

      expect(unit.failedEquipment).toEqual([UNKNOWN_TOKEN]);
      expect(failedEquipMessages(validation.errors)).toEqual([
        `Equipment that Failed to Load: ${UNKNOWN_TOKEN}`,
      ]);

      // Even after JSON cloning (breaking WeakSet identity), overlap with native doc is not duplicated.
      const cloned = JSON.parse(JSON.stringify(unit)) as typeof unit;
      const clonedValidation = handler.validate(cloned);
      expect(failedEquipMessages(clonedValidation.errors)).toEqual([
        `Equipment that Failed to Load: ${UNKNOWN_TOKEN}`,
      ]);

      // Directly supplied duplicates are also deduplicated.
      const directDup = handler.validate({
        ...unit,
        failedEquipment: [UNKNOWN_TOKEN, UNKNOWN_TOKEN, 'ISSecondUnknown9999'],
      });
      expect(failedEquipMessages(directDup.errors)).toEqual([
        `Equipment that Failed to Load: ${UNKNOWN_TOKEN}`,
        'Equipment that Failed to Load: ISSecondUnknown9999',
      ]);
    });

    it('rejects a replaced native source from a different family before reading any construction results', () => {
      const { handler, unit } = loadThroughRegistry(
        fixtureSource('Tomahawk THK-63-EC.blk'),
      );
      const wrong = {
        ...unit,
        nativeAerospaceConstruction: parseBlk(fixtureSource('Achileus')),
      };
      const expected = /cannot handle unit type BattleArmor/;
      expect(handler.validate(wrong).errors).toEqual([
        expect.stringMatching(expected),
      ]);
      expect(handler.serialize(wrong).success).toBe(false);
      expect(() => handler.calculateWeight(wrong)).toThrow(expected);
      expect(() => handler.calculateBV(wrong)).toThrow(expected);
    });

    it('keeps loader provenance across copies, without trusting failed names borrowed from another unit', () => {
      const source = fixtureSource('Tomahawk THK-63-EC.blk');
      const broken = loadThroughRegistry(appendSlotless(source, UNKNOWN_TOKEN));
      const clean = loadThroughRegistry(source);
      for (const copy of [
        { ...broken.unit, failedEquipment: [...broken.unit.failedEquipment!] },
        JSON.parse(JSON.stringify(broken.unit)) as typeof broken.unit,
      ]) {
        const repaired = {
          ...copy,
          nativeAerospaceConstruction: parseBlk(source),
        };
        expect(
          failedEquipMessages(broken.handler.validate(repaired).errors),
        ).toEqual([]);
        const direct = { ...repaired, failedEquipment: ['DirectEdit999'] };
        expect(
          failedEquipMessages(broken.handler.validate(direct).errors),
        ).toEqual(['Equipment that Failed to Load: DirectEdit999']);
      }
      const borrowed = {
        ...clean.unit,
        failedEquipment: broken.unit.failedEquipment,
      };
      expect(
        failedEquipMessages(clean.handler.validate(borrowed).errors),
      ).toEqual([`Equipment that Failed to Load: ${UNKNOWN_TOKEN}`]);
    });

    it('prevents stale snapshot checks when nativeAerospaceConstruction or nativePersonnelConstruction is edited', () => {
      // Aerospace: parse invalid slotless -> replace native doc with clean doc WITHOUT clearing failedEquipment.
      const cleanAeroContent = fixtureSource('Tomahawk THK-63-EC.blk');
      const brokenAeroContent = appendSlotless(cleanAeroContent, UNKNOWN_TOKEN);
      const secondBrokenAeroContent = appendToEquipmentBlock(
        cleanAeroContent,
        'Nose Equipment',
        'ISSecondUnknown9999',
      );
      const brokenAero = loadThroughRegistry(brokenAeroContent);
      expect(brokenAero.unit.failedEquipment).toEqual([UNKNOWN_TOKEN]);
      expect(brokenAero.validation.isValid).toBe(false);

      const cleanAeroDoc = parseBlk(cleanAeroContent);
      const fixedAeroValidation = brokenAero.handler.validate({
        ...brokenAero.unit,
        nativeAerospaceConstruction: cleanAeroDoc,
      });
      expect(failedEquipMessages(fixedAeroValidation.errors)).toEqual([]);
      expect(fixedAeroValidation.isValid).toBe(true);

      // Aerospace: also verify broken located mount -> clean doc clears failed-equipment error.
      const brokenLocatedAero = loadThroughRegistry(
        appendToEquipmentBlock(
          cleanAeroContent,
          'Nose Equipment',
          UNKNOWN_TOKEN,
        ),
      );
      expect(brokenLocatedAero.unit.failedEquipment).toEqual([UNKNOWN_TOKEN]);
      expect(
        failedEquipMessages(
          brokenLocatedAero.handler.validate({
            ...brokenLocatedAero.unit,
            nativeAerospaceConstruction: cleanAeroDoc,
          }).errors,
        ),
      ).toEqual([]);

      const replacedAeroValidation = brokenAero.handler.validate({
        ...brokenAero.unit,
        nativeAerospaceConstruction: parseBlk(secondBrokenAeroContent),
      });
      expect(failedEquipMessages(replacedAeroValidation.errors)).toEqual([
        'Equipment that Failed to Load: ISSecondUnknown9999',
      ]);

      // Valid parsed unit whose native document is later edited to add unknown slotless equipment.
      const validAero = loadThroughRegistry(cleanAeroContent);
      expect(validAero.validation.isValid).toBe(true);
      const editedBadSlotless = validAero.handler.validate({
        ...validAero.unit,
        nativeAerospaceConstruction: parseBlk(
          appendSlotless(cleanAeroContent, UNKNOWN_TOKEN),
        ),
      });
      expect(editedBadSlotless.isValid).toBe(false);
      expect(failedEquipMessages(editedBadSlotless.errors)).toEqual([
        `Equipment that Failed to Load: ${UNKNOWN_TOKEN}`,
      ]);

      // BattleArmor: parse invalid -> replace nativePersonnelConstruction with clean doc.
      const cleanBaContent = fixtureSource('Achileus BA (Sqd 4) [David].blk');
      const brokenBa = loadThroughRegistry(
        appendSlotless(cleanBaContent, UNKNOWN_TOKEN),
      );
      expect(brokenBa.unit.failedEquipment).toEqual([UNKNOWN_TOKEN]);
      expect(brokenBa.validation.isValid).toBe(false);

      const fixedBaValidation = brokenBa.handler.validate({
        ...brokenBa.unit,
        nativePersonnelConstruction: parseBlk(cleanBaContent),
      });
      expect(failedEquipMessages(fixedBaValidation.errors)).toEqual([]);
      expect(fixedBaValidation.isValid).toBe(true);
    });

    it('supports directly supplied failedEquipment names across every active BLK handler including sparse units', () => {
      const directConsumers: readonly [string, IUnitTypeHandler, IBaseUnit][] =
        [
          [
            'Vehicle',
            createVehicleHandler(),
            loadThroughRegistry(
              fixtureSource('Ranger Armored Fighting Vehicle VV22.blk'),
            ).unit,
          ],
          [
            'VTOL',
            createVTOLHandler(),
            loadThroughRegistry(fixtureSource('Skadi Swift Attack VTOL.blk'))
              .unit,
          ],
          [
            'SupportVehicle',
            createSupportVehicleHandler(),
            loadThroughRegistry(
              fixtureSource('Hector Road Train Trailer Module (Liquid).blk'),
            ).unit,
          ],
          [
            'FixedWingSupport',
            new FixedWingSupportUnitHandler(),
            loadThroughRegistry(fixtureSource('Boomerang Spotter Plane.blk'))
              .unit,
          ],
          [
            'Aerospace',
            createAerospaceHandler(),
            loadThroughRegistry(fixtureSource('Tomahawk THK-63-EC.blk')).unit,
          ],
          [
            'ConventionalFighter',
            createConventionalFighterHandler(),
            loadThroughRegistry(VALID_CONV_FIGHTER_BLK).unit,
          ],
          [
            'SmallCraft',
            createSmallCraftHandler(),
            loadThroughRegistry(
              fixtureSource('Intrepid Assault Craft (2331).blk'),
            ).unit,
          ],
          [
            'DropShip',
            createDropShipHandler(),
            loadThroughRegistry(fixtureSource('M3 Drone CASPAR.blk')).unit,
          ],
          [
            'JumpShip',
            createJumpShipHandler(),
            loadThroughRegistry(
              fixtureSource('Quetzalcoatl-Scout JumpShip.blk'),
            ).unit,
          ],
          [
            'WarShip',
            createWarShipHandler(),
            loadThroughRegistry(fixtureSource('Vincent Corvette Mk42.blk'))
              .unit,
          ],
          [
            'SpaceStation',
            createSpaceStationHandler(),
            loadThroughRegistry(fixtureSource('Drake SDS Control Station.blk'))
              .unit,
          ],
          [
            'BattleArmor',
            createBattleArmorHandler(),
            loadThroughRegistry(
              fixtureSource('Achileus BA (Sqd 4) [David].blk'),
            ).unit,
          ],
          [
            'ProtoMech',
            createProtoMechHandler(),
            loadThroughRegistry(fixtureSource('Centaur 2.blk')).unit,
          ],
        ];

      for (const [_label, handler, unit] of directConsumers) {
        const result = handler.validate({
          ...unit,
          failedEquipment: ['ISDirectSuppliedProbe9999'],
        });
        expect(result.isValid).toBe(false);
        expect(failedEquipMessages(result.errors)).toEqual([
          'Equipment that Failed to Load: ISDirectSuppliedProbe9999',
        ]);
      }

      // Infantry handler skips directly supplied failedEquipment too.
      const infantry = loadThroughRegistry(
        fixtureSource('Clan Anti-Infantry Clan Jade Falcon Police.blk'),
      );
      const infantryDirect = createInfantryHandler().validate({
        ...infantry.unit,
        failedEquipment: ['ISDirectSuppliedProbe9999'],
      } as never);
      expect(failedEquipMessages(infantryDirect.errors)).toEqual([]);
    });
  });

  describe('sparse mock IBlkDocument compatibility', () => {
    it('does not flag informal equipment strings on sparse mock documents without native UnitType rawTag, while still honoring explicit failedEquipment on validate', () => {
      const sparseVehicleDoc: IBlkDocument = {
        blockVersion: 1,
        version: 'MAM0',
        unitType: 'Tank',
        mappedUnitType: UnitType.VEHICLE,
        name: 'Sparse Tank',
        model: 'ST-1',
        year: 3050,
        type: 'IS Level 2',
        tonnage: 50,
        cruiseMP: 4,
        armor: [20, 16, 16, 12, 16],
        equipmentByLocation: {
          'Front Equipment': ['Informal Legacy Mock Laser'],
        },
        rawTags: {},
      };

      const handler = createVehicleHandler();
      const parsed = handler.parse(sparseVehicleDoc);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      expect(parsed.data.unit.failedEquipment).toBeUndefined();
      expect(failedEquipMessages(parsed.data.unit.validationErrors)).toEqual(
        [],
      );
      expect(handler.validate(parsed.data.unit).isValid).toBe(true);

      const explicit = handler.validate({
        ...parsed.data.unit,
        failedEquipment: [UNKNOWN_TOKEN],
      });
      expect(explicit.isValid).toBe(false);
      expect(failedEquipMessages(explicit.errors)).toEqual([
        `Equipment that Failed to Load: ${UNKNOWN_TOKEN}`,
      ]);
    });
  });
});
