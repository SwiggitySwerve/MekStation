/**
 * Installed vehicle armor single-owner validation & boundary parity tests.
 *
 * Proves that `vehicleHandlerBV.ts` (`calculateGroundVehicleHandlerBV`),
 * `importBLKDefinition.vehicles.ts` (`projectVehicleBlkDefinition` ->
 * `projectInstalledVehicleArmor`), and `vehicleBVAdapter.ts`
 * (`toVehicleBVInputFromUnit` / `calculateVehicleBVFromUnit` for native numeric
 * patchwork `armorType === 7`) enforce one shared installed-location rule while
 * preserving each boundary's guard and diagnostic semantics, legitimate sparse
 * normalized data, non-armored `Body`, and canonical BV values.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek@48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `loaders/BLKTankFile.java:179-201,305-313` (int armor, `fullArmor[0] = 0` Body, patchwork `i = 1..locations-1`)
 *   - `loaders/BLKVTOLFile.java:127-140,154-159`
 *   - `loaders/BLKSupportTankFile.java:119-134`, `BLKSupportVTOLFile.java:119-132`, `BLKLargeSupportTankFile.java:122-137`
 *   - `loaders/BLKFile.java:484-500` (`loadSVArmor` patchwork `i = 1..locations-1`)
 *   - `units/Tank.java:122,1611` (`LOC_BODY = 0`, `ARMOR_NA`), `units/Entity.java:4607` (`initializeArmor(int, int)`)
 *   - `battleValue/BVCalculator.java:359-434` (`processArmor`)
 */

import type {
  ISupportVehicle,
  IVehicle,
  IVTOL,
} from '@/types/unit/VehicleInterfaces';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { createSupportVehicleHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import { calculateGroundVehicleHandlerBV } from '@/services/units/handlers/vehicleHandlerBV';
import { createVehicleHandler } from '@/services/units/handlers/VehicleUnitHandler';
import { createVTOLHandler } from '@/services/units/handlers/VTOLUnitHandler';
import { BlkProjectionError } from '@/services/units/importBLKDefinition.helpers';
import { projectVehicleBlkDefinition } from '@/services/units/importBLKDefinition.vehicles';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { resolveInstalledVehicleArmor } from '../installedVehicleArmor';
import {
  calculateVehicleBVFromUnit,
  toVehicleBVInput,
  toVehicleBVInputFromUnit,
} from '../vehicleBVAdapter';

const blkParser = new BlkParserService();
const vehicleHandler = createVehicleHandler();
const vtolHandler = createVTOLHandler();
const supportHandler = createSupportVehicleHandler();

function makeBlk(fields: Readonly<Record<string, string | undefined>>): string {
  return Object.entries(fields)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
    .join('\n\n');
}

function parseBlk(blkText: string) {
  const parsed = blkParser.parse(blkText);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

const SUPPORT_PATCHWORK_209_BLK = makeBlk({
  UnitType: 'SupportTank',
  Name: 'Patchwork Support Probe',
  Model: 'PW-S1',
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

const TANK_PATCHWORK_303_BLK = makeBlk({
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

const VTOL_PATCHWORK_153_BLK = makeBlk({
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

function parsedSupportPatchwork(): {
  doc: ReturnType<typeof parseBlk>;
  unit: ISupportVehicle;
} {
  const doc = parseBlk(SUPPORT_PATCHWORK_209_BLK);
  const res = supportHandler.parse(doc);
  if (!res.success) throw new Error('Expected support patchwork parse');
  return { doc, unit: res.data.unit };
}

function parsedTankPatchwork(): {
  doc: ReturnType<typeof parseBlk>;
  unit: IVehicle;
} {
  const doc = parseBlk(TANK_PATCHWORK_303_BLK);
  const res = vehicleHandler.parse(doc);
  if (!res.success) throw new Error('Expected tank patchwork parse');
  return { doc, unit: res.data.unit };
}

function parsedVtolPatchwork(): {
  doc: ReturnType<typeof parseBlk>;
  unit: IVTOL;
} {
  const doc = parseBlk(VTOL_PATCHWORK_153_BLK);
  const res = vtolHandler.parse(doc);
  if (!res.success) throw new Error('Expected VTOL patchwork parse');
  return { doc, unit: res.data.unit };
}

function withInheritedRear(
  base: Readonly<Record<string, number>>,
): Record<string, number> {
  const proto = { Rear: base.Rear };
  const map = Object.create(proto) as Record<string, number>;
  for (const [k, v] of Object.entries(base)) {
    if (k !== 'Rear') map[k] = v;
  }
  return map;
}

describe('installed vehicle armor validation across all three boundaries', () => {
  describe('Boundary 1: vehicleHandlerBV (calculateGroundVehicleHandlerBV)', () => {
    it('preserves canonical BV values across Support, Tank, and VTOL patchwork units', () => {
      expect(
        calculateGroundVehicleHandlerBV(parsedSupportPatchwork().unit),
      ).toBe(209);
      expect(calculateGroundVehicleHandlerBV(parsedTankPatchwork().unit)).toBe(
        303,
      );
      expect(calculateGroundVehicleHandlerBV(parsedVtolPatchwork().unit)).toBe(
        153,
      );
    });

    it('rejects inherited armor evidence on an installed location', () => {
      const { unit } = parsedSupportPatchwork();
      expect(() =>
        calculateGroundVehicleHandlerBV({
          ...unit,
          armorByLocation: withInheritedRear(
            unit.armorByLocation,
          ) as ISupportVehicle['armorByLocation'],
        }),
      ).toThrow(/Vehicle BV unavailable:.*Rear/i);
    });

    it('rejects fractional armor points on an installed location', () => {
      const { unit } = parsedSupportPatchwork();
      expect(() =>
        calculateGroundVehicleHandlerBV({
          ...unit,
          armorByLocation: {
            ...unit.armorByLocation,
            Rear: 10.5,
          },
        }),
      ).toThrow(
        /Vehicle BV unavailable:.*invalid armor points at Rear: 10\.5/i,
      );
    });

    it('rejects conflicting duplicate or case-variant installed locations and keys', () => {
      const { unit } = parsedSupportPatchwork();

      expect(() =>
        calculateGroundVehicleHandlerBV({
          ...unit,
          structureLocations: ['Front', 'Front', 'Right', 'Left', 'Rear'],
        }),
      ).toThrow(/Vehicle BV unavailable:.*Front/i);

      expect(() =>
        calculateGroundVehicleHandlerBV({
          ...unit,
          structureLocations: ['Front', 'front', 'Right', 'Left', 'Rear'],
          armorByLocation: {
            ...unit.armorByLocation,
            front: 8,
          } as ISupportVehicle['armorByLocation'],
        }),
      ).toThrow(/Vehicle BV unavailable:.*front/i);

      expect(() =>
        calculateGroundVehicleHandlerBV({
          ...unit,
          armorByLocation: {
            ...unit.armorByLocation,
            front: 8,
          } as ISupportVehicle['armorByLocation'],
        }),
      ).toThrow(/Vehicle BV unavailable:.*Front/i);
    });

    it('rejects empty structureLocations, non-object/array armorByLocation, and Body-only layouts', () => {
      const { unit } = parsedSupportPatchwork();

      expect(() =>
        calculateGroundVehicleHandlerBV({
          ...unit,
          structureLocations: [],
        }),
      ).toThrow('Vehicle BV unavailable: no armored locations installed');

      expect(() =>
        calculateGroundVehicleHandlerBV({
          ...unit,
          structureLocations: ['Body'],
          armorByLocation: {
            Body: 0,
          } as unknown as ISupportVehicle['armorByLocation'],
        }),
      ).toThrow('Vehicle BV unavailable: no armored locations installed');

      expect(() =>
        calculateGroundVehicleHandlerBV({
          ...unit,
          armorByLocation:
            undefined as unknown as ISupportVehicle['armorByLocation'],
        }),
      ).toThrow('Vehicle BV unavailable: missing armorByLocation');

      expect(() =>
        calculateGroundVehicleHandlerBV({
          ...unit,
          armorByLocation: [
            16, 16, 16, 10,
          ] as unknown as ISupportVehicle['armorByLocation'],
        }),
      ).toThrow('Vehicle BV unavailable: missing armorByLocation');
    });

    it('respects sparse normalized data (structureLocations omitted) and non-armored Body', () => {
      const { unit } = parsedSupportPatchwork();
      const sparseArmor = {
        Front: 16,
        Right: 16,
        Left: 16,
        Rear: 10,
      } as unknown as ISupportVehicle['armorByLocation'];

      expect(
        calculateGroundVehicleHandlerBV({
          ...unit,
          structureLocations: undefined,
          armorByLocation: {
            ...sparseArmor,
            Body: 0,
          } as unknown as ISupportVehicle['armorByLocation'],
        }),
      ).toBe(209);

      expect(
        calculateGroundVehicleHandlerBV({
          ...unit,
          structureLocations: ['Body', 'Front', 'Right', 'Left', 'Rear'],
          armorByLocation: sparseArmor,
        }),
      ).toBe(209);
    });
  });

  describe('Boundary 2: importBLKDefinition.vehicles (projectInstalledVehicleArmor)', () => {
    it('preserves canonical contract byLocation projection and sparse/Body handling', () => {
      const { doc, unit } = parsedSupportPatchwork();
      expect(projectVehicleBlkDefinition(doc, unit).armor).toMatchObject({
        type: 'PATCHWORK',
        byLocation: { FRONT: 16, RIGHT: 16, LEFT: 16, REAR: 10 },
      });

      const sparseWithBody = {
        ...unit,
        structureLocations: ['Body', 'Front', 'Right', 'Left', 'Rear'],
        armorByLocation: {
          Front: 16,
          Right: 16,
          Left: 16,
          Rear: 10,
        } as unknown as ISupportVehicle['armorByLocation'],
      };
      expect(
        projectVehicleBlkDefinition(doc, sparseWithBody).armor,
      ).toMatchObject({
        type: 'PATCHWORK',
        byLocation: { FRONT: 16, RIGHT: 16, LEFT: 16, REAR: 10 },
      });

      const omittedStructure = {
        ...unit,
        structureLocations: undefined,
        armorByLocation: {
          Body: 0,
          Front: 16,
          Right: 16,
          Left: 16,
          Rear: 10,
        } as unknown as ISupportVehicle['armorByLocation'],
      };
      expect(
        projectVehicleBlkDefinition(doc, omittedStructure).armor,
      ).toMatchObject({
        type: 'PATCHWORK',
        byLocation: { FRONT: 16, RIGHT: 16, LEFT: 16, REAR: 10 },
      });
    });

    it('rejects duplicate structureLocations, conflicting keys, empty structureLocations, and array armorByLocation with BlkProjectionError', () => {
      const { doc, unit } = parsedSupportPatchwork();

      expect(() =>
        projectVehicleBlkDefinition(doc, {
          ...unit,
          structureLocations: ['Front', 'Front', 'Right', 'Left', 'Rear'],
        }),
      ).toThrow(BlkProjectionError);

      expect(() =>
        projectVehicleBlkDefinition(doc, {
          ...unit,
          armorByLocation: {
            ...unit.armorByLocation,
            front: 8,
          } as ISupportVehicle['armorByLocation'],
        }),
      ).toThrow(BlkProjectionError);

      expect(() =>
        projectVehicleBlkDefinition(doc, {
          ...unit,
          structureLocations: [],
        }),
      ).toThrow(
        new BlkProjectionError('No armored vehicle locations installed'),
      );

      expect(() =>
        projectVehicleBlkDefinition(doc, {
          ...unit,
          armorByLocation: [
            16, 16, 16, 10,
          ] as unknown as ISupportVehicle['armorByLocation'],
        }),
      ).toThrow(new BlkProjectionError('Missing vehicle armorByLocation'));

      expect(() =>
        projectVehicleBlkDefinition(doc, {
          ...unit,
          armorByLocation: withInheritedRear(
            unit.armorByLocation,
          ) as ISupportVehicle['armorByLocation'],
        }),
      ).toThrow(new BlkProjectionError('Missing armor points at Rear'));
    });
  });

  describe('Boundary 3: vehicleBVAdapter (toVehicleBVInputFromUnit / calculateVehicleBVFromUnit)', () => {
    it('cannot substitute missing armorByLocation or missing installed location with 0 on native numeric patchwork', () => {
      const { unit } = parsedSupportPatchwork();

      expect(() =>
        toVehicleBVInputFromUnit({
          ...unit,
          armorByLocation: undefined,
        }),
      ).toThrow(/patchwork.*armorByLocation/i);

      const missingRear = { ...unit.armorByLocation } as Record<string, number>;
      delete missingRear.Rear;
      expect(() =>
        calculateVehicleBVFromUnit({
          ...unit,
          armorByLocation: missingRear,
        }),
      ).toThrow(/patchwork.*Rear/i);

      const { unit: tank } = parsedTankPatchwork();
      const missingTurret = { ...tank.armorByLocation } as Record<
        string,
        number
      >;
      delete missingTurret.Turret;
      expect(() =>
        calculateVehicleBVFromUnit({
          ...tank,
          armorByLocation: missingTurret,
        }),
      ).toThrow(/patchwork.*Turret/i);
    });

    it('rejects inherited, fractional, negative, NaN, non-number, array, and conflicting armor evidence on native numeric patchwork', () => {
      const { unit } = parsedSupportPatchwork();

      expect(() =>
        calculateVehicleBVFromUnit({
          ...unit,
          armorByLocation: withInheritedRear(unit.armorByLocation),
        }),
      ).toThrow(/patchwork.*Rear/i);

      for (const badPoints of [
        10.5,
        -1,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        '10',
        undefined,
      ]) {
        expect(() =>
          calculateVehicleBVFromUnit({
            ...unit,
            armorByLocation: {
              ...unit.armorByLocation,
              Rear: badPoints as unknown as number,
            },
          }),
        ).toThrow(/patchwork.*Rear/i);
      }

      expect(() =>
        calculateVehicleBVFromUnit({
          ...unit,
          armorByLocation: [16, 16, 16, 10] as unknown as Record<
            string,
            number
          >,
        }),
      ).toThrow(/patchwork.*armorByLocation/i);

      expect(() =>
        calculateVehicleBVFromUnit({
          ...unit,
          structureLocations: ['Front', 'Front', 'Right', 'Left', 'Rear'],
        }),
      ).toThrow(/patchwork.*Front/i);

      expect(() =>
        calculateVehicleBVFromUnit({
          ...unit,
          armorByLocation: {
            ...unit.armorByLocation,
            front: 8,
          } as Record<string, number>,
        }),
      ).toThrow(/patchwork.*Front/i);

      expect(() =>
        calculateVehicleBVFromUnit({
          ...unit,
          structureLocations: ['Body'],
          armorByLocation: { Body: 0 },
        }),
      ).toThrow(/patchwork.*no armored locations/i);
    });

    it('preserves armorSourceError and patchworkArmorError guards and zero-armor installed patchwork totals', () => {
      const { unit } = parsedSupportPatchwork();

      expect(() =>
        toVehicleBVInputFromUnit({
          ...unit,
          armorSourceError: 'corrupt source armor',
          armorByLocation: undefined,
        }),
      ).toThrow('corrupt source armor');

      expect(() =>
        toVehicleBVInputFromUnit({
          ...unit,
          patchworkArmorError: 'corrupt patchwork block',
          armorByLocation: undefined,
        }),
      ).toThrow('Invalid patchwork armor: corrupt patchwork block');

      const zeroArmorInput = toVehicleBVInputFromUnit({
        ...unit,
        totalArmorPoints: 99,
        armorByLocation: { Front: 0, Right: 0, Left: 0, Rear: 0, Body: 0 },
      });
      expect(zeroArmorInput.armorByLocation).toEqual({
        Front: 0,
        Right: 0,
        Left: 0,
        Rear: 0,
      });
      expect(zeroArmorInput.totalArmorPoints).toBe(0);
    });

    it('respects sparse normalized patchwork data, non-armored Body, and non-patchwork sparse/editor inputs', () => {
      const { unit } = parsedSupportPatchwork();

      expect(
        calculateVehicleBVFromUnit({
          ...unit,
          structureLocations: undefined,
          armorByLocation: {
            Front: 16,
            Right: 16,
            Left: 16,
            Rear: 10,
            Body: 0,
          },
        }).final,
      ).toBe(209);

      expect(
        calculateVehicleBVFromUnit({
          ...unit,
          structureLocations: ['Body', 'Front', 'Right', 'Left', 'Rear'],
          armorByLocation: { Front: 16, Right: 16, Left: 16, Rear: 10 },
        }).final,
      ).toBe(209);

      // Legitimate sparse non-patchwork unit without armorByLocation uses totalArmorPoints backstop.
      const sparseUniform = toVehicleBVInputFromUnit({
        unitType: UnitType.VTOL,
        motionType: GroundMotionType.VTOL,
        tonnage: 20,
        movement: { cruiseMP: 8, flankMP: 12, jumpMP: 0 },
        totalArmorPoints: 40,
        armorType: 'standard',
        equipment: [],
      });
      expect(sparseUniform.totalArmorPoints).toBe(40);
      expect(sparseUniform.armorByLocation).toBeUndefined();

      // Legitimate editor state with lowercase and nested fields stays intact.
      const editorInput = toVehicleBVInput({
        motionType: GroundMotionType.TRACKED,
        tonnage: 30,
        cruiseMP: 4,
        armorType: 'standard',
        armorAllocation: { front: 10, rear: 3, turret: { armor: 7 } },
        structureType: 'standard',
        turret: null,
        secondaryTurret: null,
        barRating: null,
        equipment: [],
      });
      expect(editorInput.totalArmorPoints).toBe(20);
    });
  });

  describe('resolveInstalledVehicleArmor pure owner edge cases', () => {
    it('accepts null-prototype maps, case-variant Body exclusion, and normalizes -0 to 0', () => {
      const nullProto = Object.assign(Object.create(null), {
        Front: -0,
        Right: 10,
        Left: 10,
        Rear: 8,
        BODY: 0,
      });
      const resolved = resolveInstalledVehicleArmor({
        armorByLocation: nullProto,
      });
      expect(resolved.ok).toBe(true);
      if (!resolved.ok) return;
      expect(resolved.installedLocations).toEqual([
        'Front',
        'Right',
        'Left',
        'Rear',
      ]);
      expect(Object.is(resolved.armorByLocation.Front, 0)).toBe(true);
      expect(resolved.armorByLocation).toEqual({
        Front: 0,
        Right: 10,
        Left: 10,
        Rear: 8,
      });
    });

    it('rejects non-enumerable own properties, sparse/non-array/padded/reserved locations, and unsafe integers', () => {
      const withNonEnum = { Front: 10, Right: 10, Left: 10 };
      Object.defineProperty(withNonEnum, 'Rear', {
        value: 10,
        enumerable: false,
      });
      expect(
        resolveInstalledVehicleArmor({
          structureLocations: ['Front', 'Right', 'Left', 'Rear'],
          armorByLocation: withNonEnum,
        }),
      ).toMatchObject({ ok: false, kind: 'missing-points', location: 'Rear' });

      expect(
        resolveInstalledVehicleArmor({
          structureLocations: 'Front' as unknown as string[],
          armorByLocation: { Front: 10 },
        }),
      ).toMatchObject({ ok: false, kind: 'invalid-locations' });

      const sparseLocations = [
        'Front',
        undefined,
        'Rear',
      ] as unknown as string[];
      delete sparseLocations[1];
      expect(
        resolveInstalledVehicleArmor({
          structureLocations: sparseLocations,
          armorByLocation: { Front: 10, Rear: 10 },
        }),
      ).toMatchObject({ ok: false, kind: 'invalid-locations' });

      expect(
        resolveInstalledVehicleArmor({
          structureLocations: [' Front ', 'Rear'],
          armorByLocation: { ' Front ': 10, Rear: 10 },
        }),
      ).toMatchObject({ ok: false, kind: 'invalid-locations' });

      expect(
        resolveInstalledVehicleArmor({
          structureLocations: ['__proto__', 'Front'],
          armorByLocation: JSON.parse('{"__proto__":10,"Front":10}'),
        }),
      ).toMatchObject({ ok: false, kind: 'invalid-locations' });

      expect(
        resolveInstalledVehicleArmor({
          structureLocations: ['Front'],
          armorByLocation: { Front: Number.MAX_SAFE_INTEGER + 1 },
        }),
      ).toMatchObject({ ok: false, kind: 'invalid-points', location: 'Front' });
    });
  });
});
