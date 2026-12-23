import { EngineType } from '@/types/construction/EngineType';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { SupportVehicleSizeClass } from '@/types/unit/VehicleInterfaces';

import {
  computeCrewWeight,
  computeVehicleCrewFigures,
  type VehicleCrewState,
} from '../crew';
import { getSupportVehicleSizeClass } from '../engine';

const GROUND_CREW_MOTION_TYPES = [
  GroundMotionType.TRACKED,
  GroundMotionType.WHEELED,
  GroundMotionType.HOVER,
  GroundMotionType.WIGE,
  GroundMotionType.RAIL,
  GroundMotionType.MAGLEV,
] satisfies GroundMotionType[];

const NAVAL_CREW_MOTION_TYPES = [
  GroundMotionType.NAVAL,
  GroundMotionType.SUBMARINE,
  GroundMotionType.HYDROFOIL,
] satisfies GroundMotionType[];

/**
 * Explicit combat Tank facts (no mounts): crew is Compute.getFullCrewSize's
 * ceil(weight / 15) + additionalNonGunner(0), MegaMek 48fcb2f64
 * Compute.java:7765-7766. A legacy configured `crewSize` is never an input.
 */
function combatCrew(
  tonnage: number,
  motionType: GroundMotionType,
  configuredCrew = 0,
): number | null {
  const state: VehicleCrewState & { crewSize: number } = {
    unitType:
      motionType === GroundMotionType.VTOL ? UnitType.VTOL : UnitType.VEHICLE,
    tonnage,
    motionType,
    engineType: EngineType.STANDARD,
    equipment: [],
    turret: null,
    secondaryTurret: null,
    isOmni: false,
    crewSize: configuredCrew,
  };
  return computeVehicleCrewFigures(state, () => undefined).requiredCrew;
}

describe('vehicle crew construction (derived, Compute.getFullCrewSize)', () => {
  it.each(GROUND_CREW_MOTION_TYPES)(
    'derives ceil(tonnage / 15) for %s combat vehicles',
    (motionType) => {
      expect(combatCrew(10, motionType)).toBe(1);
      expect(combatCrew(20, motionType)).toBe(2);
      expect(combatCrew(40, motionType)).toBe(3);
      expect(combatCrew(80, motionType)).toBe(6);
      expect(combatCrew(100, motionType)).toBe(7);
      expect(combatCrew(101, motionType)).toBe(7);
    },
  );

  it('derives a VTOL crew from its tonnage (VTOL extends Tank)', () => {
    expect(combatCrew(4, GroundMotionType.VTOL)).toBe(1);
    expect(combatCrew(30, GroundMotionType.VTOL)).toBe(2);
    expect(combatCrew(200, GroundMotionType.VTOL)).toBe(14);
  });

  it.each(NAVAL_CREW_MOTION_TYPES)(
    'derives the combat Tank count for %s vehicles',
    (motionType) => {
      expect(combatCrew(100, motionType)).toBe(7);
      expect(combatCrew(199, motionType)).toBe(14);
      expect(combatCrew(200, motionType)).toBe(14);
      expect(combatCrew(300, motionType)).toBe(20);
    },
  );

  it('keeps the combat count for an unknown motion value', () => {
    const unknownMotionType = 'Experimental' as GroundMotionType;

    expect(combatCrew(50, unknownMotionType)).toBe(4);
  });

  it('keeps crew weight as a no-op construction value', () => {
    expect(computeCrewWeight(6)).toBe(0);
  });

  it('ignores a legacy configured crew: 50 t derives 4 whether 4 or 3 was stored', () => {
    expect(combatCrew(50, GroundMotionType.TRACKED, 4)).toBe(4);
    expect(combatCrew(50, GroundMotionType.TRACKED, 3)).toBe(4);
  });

  it('is unknown while a non-ammunition mount is unresolved (M16)', () => {
    const state: VehicleCrewState = {
      unitType: UnitType.VEHICLE,
      tonnage: 50,
      motionType: GroundMotionType.TRACKED,
      engineType: EngineType.STANDARD,
      equipment: [
        {
          id: 'mount-0',
          equipmentId: 'unknown-mount',
          name: 'Unknown',
          location: 'Front' as never,
          isRearMounted: false,
          isTurretMounted: false,
          isSponsonMounted: false,
        },
      ],
      turret: null,
      secondaryTurret: null,
      isOmni: false,
    };
    expect(computeVehicleCrewFigures(state, () => undefined).requiredCrew).toBe(
      null,
    );
  });

  // Compute.getDoctorCrew / getMedicCrew (:7696-7722) read Mounted.getSize(), 1 when
  // the source names no size. One size reader (getMountSourceSize) serves mass and
  // crew: an editor-added MASH (no `:size:`) is size 1, 1 doctor + 4 medics.
  it.each([
    ['an editor-added MASH (no size qualifier)', undefined, 4 + 5],
    ['a native MASH:SIZE:2', 'ISMASHEquipment:SIZE:2', 4 + 10],
  ])('counts %s', (_label, sourceId, crew) => {
    const mash = {
      id: 'mash-equipment',
      name: 'MASH Equipment',
      category: EquipmentCategory.MISC_EQUIPMENT,
      weight: 3.5,
    } as IEquipmentItem;
    const state: VehicleCrewState = {
      unitType: UnitType.VEHICLE,
      tonnage: 50,
      motionType: GroundMotionType.TRACKED,
      engineType: EngineType.STANDARD,
      equipment: [
        {
          id: 'mount-0',
          equipmentId: 'mash-equipment',
          name: 'MASH Equipment',
          location: 'Body' as never,
          isRearMounted: false,
          isTurretMounted: false,
          isSponsonMounted: false,
          ...(sourceId === undefined
            ? {}
            : { sourceIdentity: { sourceId, resolvedId: 'mash-equipment' } }),
        },
      ],
      turret: null,
      secondaryTurret: null,
      isOmni: false,
    };
    expect(
      computeVehicleCrewFigures(state, (id) =>
        id === 'mash-equipment' ? mash : undefined,
      ).requiredCrew,
    ).toBe(crew);
  });
});

// One support size-class owner (engine.ts), pinned to MegaMek 48fcb2f64
// EntityWeightClass.java: small under 5 t (:76), the medium ceiling by movement
// mode (:79-99; getWeightClass :333-391). The old handler band (<= 5 small,
// <= 80 medium for every motion) fails each case below.
describe('support-vehicle size class (one owner)', () => {
  it.each([
    [4.99, GroundMotionType.WHEELED, SupportVehicleSizeClass.SMALL],
    [5, GroundMotionType.WHEELED, SupportVehicleSizeClass.MEDIUM],
    [80, GroundMotionType.WHEELED, SupportVehicleSizeClass.MEDIUM],
    [81, GroundMotionType.WHEELED, SupportVehicleSizeClass.LARGE],
    [100, GroundMotionType.TRACKED, SupportVehicleSizeClass.MEDIUM],
    [50, GroundMotionType.HOVER, SupportVehicleSizeClass.MEDIUM],
    [51, GroundMotionType.HOVER, SupportVehicleSizeClass.LARGE],
    [30, GroundMotionType.VTOL, SupportVehicleSizeClass.MEDIUM],
    [31, GroundMotionType.VTOL, SupportVehicleSizeClass.LARGE],
    [300, GroundMotionType.NAVAL, SupportVehicleSizeClass.MEDIUM],
  ])('%d t %s is %s', (tonnage, motionType, sizeClass) => {
    expect(getSupportVehicleSizeClass(tonnage, motionType)).toBe(sizeClass);
  });
});
