/**
 * Two-decimal tonnage precision tests for native vehicle handler weight publishing.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`) TestEntity.java:1083 and
 * mm-data `50f7efef0c9f775b0258f8283525ed4f906e1985` UnitVerifierOptions.xml:135-137
 * define strict 0 t overweight tolerance for `<tank>` (combat vehicles and VTOLs).
 * MekStation applies a local policy override to compare and publish decision/remaining
 * tonnages in integer hundredths (`packages/engine/src/utils/physical/tonnage.ts`,
 * `packages/engine/src/utils/validation/unitWeight.ts`).
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  withNativeTankWeight,
  withNativeVTOLWeight,
} from '../vehicleHandlerWeight';
import { VehicleUnitHandler } from '../VehicleUnitHandler';
import { VTOLUnitHandler } from '../VTOLUnitHandler';

function tankDocument(overrides: Partial<IBlkDocument> = {}): IBlkDocument {
  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType: 'Tank',
    mappedUnitType: UnitType.VEHICLE,
    name: 'Precision Tank',
    model: '',
    year: 3050,
    type: 'IS Level 2',
    tonnage: 20,
    cruiseMP: 4,
    motionType: 'Tracked',
    engineType: 0,
    armorType: 0,
    armor: [0, 0, 0, 0],
    equipmentByLocation: {},
    transporters: [],
    rawTags: {},
    ...overrides,
  };
}

function vtolDocument(overrides: Partial<IBlkDocument> = {}): IBlkDocument {
  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType: 'VTOL',
    mappedUnitType: UnitType.VTOL,
    name: 'Precision VTOL',
    model: '',
    year: 3050,
    type: 'IS Level 2',
    tonnage: 20,
    cruiseMP: 4,
    motionType: 'VTOL',
    engineType: 0,
    armorType: 0,
    armor: [0, 0, 0, 0, 0],
    equipmentByLocation: {},
    transporters: [],
    rawTags: {},
    ...overrides,
  };
}

describe('vehicleHandlerWeight hundredths precision', () => {
  it('publishes exact hundredths totalWeight and remainingTonnage without binary64 drift on +0.01 t overage', () => {
    // 1.12 t engine-less trailer without controls: structure = 0.5 t.
    // Adding 0.63 t cargo yields exact 1.13 t; raw 1.12 - (-0.01) === 1.1300000000000001.
    const doc = tankDocument({
      tonnage: 1.12,
      cruiseMP: 0,
      engineType: 8,
      transporters: ['cargobay:0.63:1:1::-1:0'],
      rawTags: { trailer: '1', hasNoControlSystems: '1' },
    });

    const parsed = new VehicleUnitHandler().parse(doc);
    expect(parsed.success).toBe(true);
    if (!parsed.success) throw new Error('expected parse success');

    expect(parsed.data.unit.totalWeight).toBe(1.13);
    expect(parsed.data.unit.remainingTonnage).toBe(-0.01);
    expect(parsed.data.unit.isValid).toBe(false);
    expect(parsed.data.unit.validationErrors).toContain(
      'Total weight (1.13t) exceeds tonnage (1.12t)',
    );
  });

  it('accepts sub-cent drift at the strict limit and rejects +0.005 t rounding to +0.01 t for Tanks and VTOLs', () => {
    // 20 t tracked fusion 80 tank: engine 4 + structure 2 + controls 1 = 7 t fixed (13 t free).
    const tankOk = new VehicleUnitHandler().parse(
      tankDocument({
        transporters: [
          'cargobay:12.7:1:1::-1:0',
          'cargobay:0.1:1:1::-1:0',
          'cargobay:0.2:1:1::-1:0',
          'cargobay:0.004999:1:1::-1:0',
        ],
      }),
    );
    expect(tankOk.success).toBe(true);
    if (!tankOk.success) throw new Error('expected parse success');
    expect(tankOk.data.unit.totalWeight).toBe(20);
    expect(tankOk.data.unit.remainingTonnage).toBe(0);
    expect(Object.is(tankOk.data.unit.remainingTonnage, -0)).toBe(false);
    expect(tankOk.data.unit.isValid).toBe(true);

    const tankOver = new VehicleUnitHandler().parse(
      tankDocument({
        transporters: [
          'cargobay:12.7:1:1::-1:0',
          'cargobay:0.1:1:1::-1:0',
          'cargobay:0.2:1:1::-1:0',
          'cargobay:0.005:1:1::-1:0',
        ],
      }),
    );
    expect(tankOver.success).toBe(true);
    if (!tankOver.success) throw new Error('expected parse success');
    expect(tankOver.data.unit.totalWeight).toBe(20.01);
    expect(tankOver.data.unit.remainingTonnage).toBe(-0.01);
    expect(tankOver.data.unit.isValid).toBe(false);
    expect(tankOver.data.unit.validationErrors).toContain(
      'Total weight (20.01t) exceeds tonnage (20t)',
    );

    // 20 t VTOL fusion 10: engine 1 + structure 2 + controls 1 + lift 2 = 6 t fixed (14 t free).
    const vtolOk = new VTOLUnitHandler().parse(
      vtolDocument({
        transporters: [
          'cargobay:13.7:1:1::-1:0',
          'cargobay:0.1:1:1::-1:0',
          'cargobay:0.2:1:1::-1:0',
          'cargobay:0.004999:1:1::-1:0',
        ],
      }),
    );
    expect(vtolOk.success).toBe(true);
    if (!vtolOk.success) throw new Error('expected parse success');
    expect(vtolOk.data.unit.totalWeight).toBe(20);
    expect(vtolOk.data.unit.remainingTonnage).toBe(0);
    expect(Object.is(vtolOk.data.unit.remainingTonnage, -0)).toBe(false);
    expect(vtolOk.data.unit.isValid).toBe(true);

    const vtolOver = new VTOLUnitHandler().parse(
      vtolDocument({
        transporters: [
          'cargobay:13.7:1:1::-1:0',
          'cargobay:0.1:1:1::-1:0',
          'cargobay:0.2:1:1::-1:0',
          'cargobay:0.005:1:1::-1:0',
        ],
      }),
    );
    expect(vtolOver.success).toBe(true);
    if (!vtolOver.success) throw new Error('expected parse success');
    expect(vtolOver.data.unit.totalWeight).toBe(20.01);
    expect(vtolOver.data.unit.remainingTonnage).toBe(-0.01);
    expect(vtolOver.data.unit.isValid).toBe(false);
    expect(vtolOver.data.unit.validationErrors).toContain(
      'Total weight (20.01t) exceeds tonnage (20t)',
    );
  });

  it('preserves parse-error suppression and leaves unknown mass unpublished', () => {
    const doc = tankDocument({ tonnage: 20 });
    const withErrors = withNativeTankWeight(doc, {
      engineType: 0,
      engineRating: 80,
      motionType: 'Tracked' as never,
      armorType: 0,
      totalArmorPoints: 0,
      internalStructureType: 0,
      equipment: [],
      errors: ['prior parse error'],
    });
    expect(withErrors.totalWeight).toBeUndefined();
    expect(withErrors.remainingTonnage).toBeUndefined();

    const vtolWithErrors = withNativeVTOLWeight(vtolDocument({ tonnage: 20 }), {
      unitType: UnitType.VTOL,
      engineType: 0,
      engineRating: 10,
      motionType: 'VTOL' as never,
      armorType: 0,
      totalArmorPoints: 0,
      internalStructureType: 0,
      equipment: [],
      errors: ['prior parse error'],
    });
    expect(vtolWithErrors.totalWeight).toBeUndefined();
    expect(vtolWithErrors.remainingTonnage).toBeUndefined();
  });
});
