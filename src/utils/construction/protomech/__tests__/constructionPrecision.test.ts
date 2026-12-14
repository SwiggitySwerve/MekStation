import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import { getProtoPlacementErrors } from '../mainGun';
import { getProtoOverweightError } from '../validation';
import { getProtoMountWeight } from '../weight';

jest.mock('../weight', () => ({
  ...jest.requireActual('../weight'),
  getProtoMountWeight: jest.fn(),
}));

// TestProtoMek.java:170-173,253,360-364,651-678 and RoundWeight.java:84-88
// (MegaMek 48fcb2f64) define ProtoMechs as a kilogram-standard family with
// strict whole-kg total and arm caps (UnitVerifierOptions.xml:84-86).
describe('ProtoMech construction decisions', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it.each([0, 1e-12, 0.000499])(
    'accepts %s extra tons within whole-kg rounding tolerance',
    (noise) => {
      expect(getProtoOverweightError(5 + noise, 5)).toBeUndefined();
    },
  );

  it('uses whole kilograms to decide excess and reports the measured kilograms', () => {
    expect(getProtoOverweightError(2.001, 2)).toBe(
      'Weight: 2001.0 kg is greater than 2000.0 kg',
    );
    expect(getProtoOverweightError(2.004, 2)).toBe(
      'Weight: 2004.0 kg is greater than 2000.0 kg',
    );
    expect(getProtoOverweightError(5.0005, 5)).toBe(
      'Weight: 5000.5 kg is greater than 5000.0 kg',
    );
    expect(getProtoOverweightError(5.001, 5)).toBe(
      'Weight: 5001.0 kg is greater than 5000.0 kg',
    );
    expect(getProtoOverweightError(5.005, 5)).toBe(
      'Weight: 5005.0 kg is greater than 5000.0 kg',
    );
    expect(getProtoOverweightError(5.00999, 5)).toBe(
      'Weight: 5010.0 kg is greater than 5000.0 kg',
    );
    expect(getProtoOverweightError(NaN, 5)).toBeDefined();
    expect(getProtoOverweightError(undefined, 5)).toBeUndefined();
  });

  it('uses whole kilograms for standard, ultraheavy, and 0 kg quad arm caps while retaining unlimited Main Gun', () => {
    const mount = jest.mocked(getProtoMountWeight);
    const placement = (
      tonnage: number,
      quad: boolean,
      location: ProtoLocation,
    ) =>
      getProtoPlacementErrors(tonnage, quad, [
        { location, equipmentId: 'CLERSmallLaser' },
      ]);

    // Standard ProtoMech arm cap = 500 kg (0.5 t)
    mount.mockReturnValue(0.5);
    expect(placement(5, false, ProtoLocation.LEFT_ARM)).toEqual([]);
    mount.mockReturnValue(0.5004);
    expect(placement(5, false, ProtoLocation.LEFT_ARM)).toEqual([]);
    mount.mockReturnValue(0.501);
    expect(placement(5, false, ProtoLocation.LEFT_ARM)).toEqual([
      'Exceeds 500 kg limit in Left Arm.',
    ]);
    mount.mockReturnValue(0.504);
    expect(placement(5, false, ProtoLocation.LEFT_ARM)).toEqual([
      'Exceeds 500 kg limit in Left Arm.',
    ]);
    expect(placement(5, false, ProtoLocation.MAIN_GUN)).toEqual([]);

    // Ultraheavy ProtoMech arm cap = 1000 kg (1.0 t)
    mount.mockReturnValue(1.0);
    expect(placement(10, false, ProtoLocation.RIGHT_ARM)).toEqual([]);
    mount.mockReturnValue(1.001);
    expect(placement(10, false, ProtoLocation.RIGHT_ARM)).toEqual([
      'Exceeds 1000 kg limit in Right Arm.',
    ]);
    mount.mockReturnValue(1.004);
    expect(placement(10, false, ProtoLocation.RIGHT_ARM)).toEqual([
      'Exceeds 1000 kg limit in Right Arm.',
    ]);

    // Quad ProtoMech arm cap = 0 kg: 1..4 kg must fail both slot and weight checks
    mount.mockReturnValue(0.001);
    expect(placement(5, true, ProtoLocation.LEFT_ARM)).toContain(
      'Exceeds 0 kg limit in Left Arm.',
    );
    mount.mockReturnValue(0.004);
    expect(placement(5, true, ProtoLocation.LEFT_ARM)).toContain(
      'Exceeds 0 kg limit in Left Arm.',
    );
  });
});
