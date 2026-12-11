/**
 * Vehicle weight class: the one TypeScript owner against pinned MegaMek
 * 48fcb2f64 `EntityWeightClass.getWeightClass(double, Entity)` (ROADMAP 3.2.9).
 *
 * - Synthetic band edges: the corpus has no combat unit at 39 or 59 t and no
 *   support vehicle at exactly 5 t, so the edges are pinned here.
 * - All 1,444 catalog vehicles against the pinned Java probe table
 *   (`fixtures/vehicle-weight-class-java-48fcb2f64.json`, c3-329-prep).
 * - All 1,444 catalog vehicles against their own baked `weightClass`.
 */

import fs from 'node:fs';
import path from 'node:path';

import { WeightClass } from '@/types/enums/WeightClass';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  getSavedVehicleWeightClass,
  getVehicleWeightClass,
  isVehicleUnitType,
  toVehicleCatalogWeightClassToken,
} from '../weightClass';
import javaTable from './fixtures/vehicle-weight-class-java-48fcb2f64.json';

type JavaRow = [string, string, number, string, string];
const JAVA_ROWS = javaTable.rows as JavaRow[];

/** Runtime Java class -> app unit type (BLK_UNIT_TYPE_MAP; SuperHeavyTank is a Tank). */
const UNIT_TYPE_BY_JAVA_CLASS: Record<string, UnitType> = {
  Tank: UnitType.VEHICLE,
  SuperHeavyTank: UnitType.VEHICLE,
  VTOL: UnitType.VTOL,
  SupportTank: UnitType.SUPPORT_VEHICLE,
  LargeSupportTank: UnitType.SUPPORT_VEHICLE,
  SupportVTOL: UnitType.SUPPORT_VEHICLE,
};

/** Medium ceilings per movement mode (EntityWeightClass.java:80-97). */
const SUPPORT_MEDIUM_CEILINGS: readonly [GroundMotionType, number][] = [
  [GroundMotionType.WHEELED, 80],
  [GroundMotionType.TRACKED, 100],
  [GroundMotionType.HOVER, 50],
  [GroundMotionType.VTOL, 30],
  [GroundMotionType.WIGE, 80],
  [GroundMotionType.NAVAL, 300],
  [GroundMotionType.HYDROFOIL, 300],
  [GroundMotionType.SUBMARINE, 300],
  [GroundMotionType.RAIL, 300],
  [GroundMotionType.MAGLEV, 300],
];

describe('getVehicleWeightClass band edges (EntityWeightClass.java:79)', () => {
  it.each<[number, WeightClass]>([
    [1, WeightClass.LIGHT],
    [9.5, WeightClass.LIGHT],
    [39, WeightClass.LIGHT],
    [39.5, WeightClass.MEDIUM],
    [40, WeightClass.MEDIUM],
    [59, WeightClass.MEDIUM],
    [60, WeightClass.HEAVY],
    [79, WeightClass.HEAVY],
    [80, WeightClass.ASSAULT],
    [100, WeightClass.ASSAULT],
    [100.5, WeightClass.SUPERHEAVY],
    [200, WeightClass.SUPERHEAVY],
  ])('a %s t combat vehicle or VTOL is %s', (tonnage, expected) => {
    expect(
      getVehicleWeightClass(
        tonnage,
        UnitType.VEHICLE,
        GroundMotionType.TRACKED,
      ),
    ).toBe(expected);
    expect(
      getVehicleWeightClass(tonnage, UnitType.VTOL, GroundMotionType.VTOL),
    ).toBe(expected);
  });

  it('decides from unit type and tonnage, never the superheavy flag', () => {
    // hexareme-hq-hovercraft: a 90 t SuperHeavyTank hover, Java class Assault.
    expect(
      getVehicleWeightClass(90, UnitType.VEHICLE, GroundMotionType.HOVER),
    ).toBe(WeightClass.ASSAULT);
    // cardinal-transport et al.: 40-55 t combat VTOLs flagged superheavy, Java Medium.
    expect(
      getVehicleWeightClass(55, UnitType.VTOL, GroundMotionType.VTOL),
    ).toBe(WeightClass.MEDIUM);
    // moray-heavy-attack-submarine: a 140 t unflagged Tank, Java Super Heavy.
    expect(
      getVehicleWeightClass(140, UnitType.VEHICLE, GroundMotionType.SUBMARINE),
    ).toBe(WeightClass.SUPERHEAVY);
  });
});

describe('getVehicleWeightClass support sizes (EntityWeightClass.java:76,80-97)', () => {
  it.each(SUPPORT_MEDIUM_CEILINGS)(
    '%s: under 5 t Small, 5 t to %s t Medium, above Large',
    (motion, ceiling) => {
      const cls = (t: number) =>
        getVehicleWeightClass(t, UnitType.SUPPORT_VEHICLE, motion);
      expect(cls(4.999)).toBe(WeightClass.SMALL_SUPPORT);
      expect(cls(5)).toBe(WeightClass.MEDIUM_SUPPORT);
      expect(cls(ceiling)).toBe(WeightClass.MEDIUM_SUPPORT);
      expect(cls(ceiling + 0.5)).toBe(WeightClass.LARGE_SUPPORT);
    },
  );

  // blk_vehicle_converter.py:get_weight_class raises before the small cut;
  // Java's default case returns class 0. Neither is a size, so TS refuses too.
  it.each([[''], ['Unknown'], ['tracked'], ['toString']])(
    'refuses a support vehicle with motion type %j at any tonnage',
    (motion) => {
      for (const tonnage of [4, 20, 400]) {
        expect(() =>
          getVehicleWeightClass(tonnage, UnitType.SUPPORT_VEHICLE, motion),
        ).toThrow(/has no pinned size table/);
      }
    },
  );

  it('refuses a saved support record without a motion type', () => {
    expect(() =>
      getSavedVehicleWeightClass(20, UnitType.SUPPORT_VEHICLE, undefined),
    ).toThrow(/has no pinned size table/);
    expect(getSavedVehicleWeightClass(37, UnitType.VEHICLE, undefined)).toBe(
      WeightClass.LIGHT,
    );
    expect(
      getSavedVehicleWeightClass(37, UnitType.BATTLEMECH, undefined),
    ).toBeUndefined();
  });

  it('ignores the motion type for combat vehicles and VTOLs', () => {
    expect(getVehicleWeightClass(37, UnitType.VEHICLE, '')).toBe(
      WeightClass.LIGHT,
    );
    expect(getVehicleWeightClass(37, UnitType.VTOL, '')).toBe(
      WeightClass.LIGHT,
    );
  });
});

describe('isVehicleUnitType', () => {
  it('is true only for the three vehicle unit types', () => {
    expect(isVehicleUnitType(UnitType.VEHICLE)).toBe(true);
    expect(isVehicleUnitType(UnitType.VTOL)).toBe(true);
    expect(isVehicleUnitType(UnitType.SUPPORT_VEHICLE)).toBe(true);
    expect(isVehicleUnitType(UnitType.BATTLEMECH)).toBe(false);
    expect(isVehicleUnitType(UnitType.CONVENTIONAL_FIGHTER)).toBe(false);
    expect(isVehicleUnitType(undefined)).toBe(false);
  });
});

describe('getVehicleWeightClass over all 1,444 catalog vehicles', () => {
  const root = path.resolve(__dirname, '../../../../../');
  const dir = path.join(root, 'public/data/units/vehicles');
  const index = JSON.parse(
    fs.readFileSync(path.join(dir, 'index.json'), 'utf8'),
  ) as { units: { id: string; path: string }[] };
  const catalog = new Map(
    index.units.map((row) => [
      row.id,
      JSON.parse(fs.readFileSync(path.join(dir, row.path), 'utf8')) as {
        tonnage: number;
        unitType: string;
        motionType: string;
        weightClass: string;
      },
    ]),
  );

  it('matches the pinned Java probe on every row (0 differences)', () => {
    expect(JAVA_ROWS).toHaveLength(1444);
    const misses = JAVA_ROWS.filter(
      ([, javaClass, tonnage, motion, java]) =>
        toVehicleCatalogWeightClassToken(
          getVehicleWeightClass(
            tonnage,
            UNIT_TYPE_BY_JAVA_CLASS[javaClass],
            motion,
          ),
        ) !== java,
    ).map(([id, , , , java]) => `${id}: java ${java}`);
    expect(misses).toEqual([]);
  });

  it('the Java table covers exactly the catalog, with the same type, tonnage and motion', () => {
    expect(catalog.size).toBe(1444);
    const drift = JAVA_ROWS.filter(([id, javaClass, tonnage, motion]) => {
      const unit = catalog.get(id);
      return (
        !unit ||
        unit.tonnage !== tonnage ||
        unit.motionType !== motion ||
        unit.unitType !== UNIT_TYPE_BY_JAVA_CLASS[javaClass]
      );
    }).map(([id]) => id);
    expect(drift).toEqual([]);
  });

  it('matches the baked catalog weightClass on every file (0 differences)', () => {
    const misses = [...catalog]
      .filter(
        ([, unit]) =>
          toVehicleCatalogWeightClassToken(
            getVehicleWeightClass(unit.tonnage, unit.unitType, unit.motionType),
          ) !== unit.weightClass,
      )
      .map(([id, unit]) => `${id}: catalog ${unit.weightClass}`);
    expect(misses).toEqual([]);
  });
});
