import { WeightClass } from '@/types/enums/WeightClass';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  formatKilograms,
  formatNativeUnitMass,
  getNativeMassLabel,
  smallSupportMassContextFromRecord,
  usesSmallSupportKilogramReadout,
} from '@/utils/physical/unitMassFormatting';

describe('unitMassFormatting', () => {
  describe('usesSmallSupportKilogramReadout', () => {
    it('enables kg readouts for sub-5t support vehicles and fixed-wing support', () => {
      expect(
        usesSmallSupportKilogramReadout({
          tonnage: 4.999,
          unitType: UnitType.SUPPORT_VEHICLE,
        }),
      ).toBe(true);
      expect(
        usesSmallSupportKilogramReadout({
          tonnage: 4.999,
          isFixedWingSupport: true,
        }),
      ).toBe(true);
      expect(
        usesSmallSupportKilogramReadout({
          tonnage: 4.999,
          unitType: UnitType.CONVENTIONAL_FIGHTER,
          weightClass: WeightClass.SMALL_SUPPORT,
        }),
      ).toBe(true);
      expect(
        usesSmallSupportKilogramReadout({
          tonnage: 0.15,
          unitType: UnitType.SUPPORT_VEHICLE,
        }),
      ).toBe(true);
    });

    it('keeps 5 t+ support vehicles, non-support units, and non-positive/non-finite tonnages out of kg mode', () => {
      expect(
        usesSmallSupportKilogramReadout({
          tonnage: 5,
          unitType: UnitType.SUPPORT_VEHICLE,
        }),
      ).toBe(false);
      expect(
        usesSmallSupportKilogramReadout({
          tonnage: 5,
          isFixedWingSupport: true,
        }),
      ).toBe(false);
      expect(
        usesSmallSupportKilogramReadout({
          tonnage: 4.999,
          unitType: UnitType.VEHICLE,
        }),
      ).toBe(false);
      expect(
        usesSmallSupportKilogramReadout({
          tonnage: 4.999,
          unitType: UnitType.BATTLEMECH,
        }),
      ).toBe(false);
      expect(
        usesSmallSupportKilogramReadout({
          tonnage: 0,
          unitType: UnitType.SUPPORT_VEHICLE,
        }),
      ).toBe(false);
      expect(
        usesSmallSupportKilogramReadout({
          tonnage: -1,
          unitType: UnitType.SUPPORT_VEHICLE,
        }),
      ).toBe(false);
      expect(
        usesSmallSupportKilogramReadout({
          tonnage: Number.NaN,
          unitType: UnitType.SUPPORT_VEHICLE,
        }),
      ).toBe(false);
    });
  });

  describe('smallSupportMassContextFromRecord', () => {
    it('extracts nativeAerospaceConstruction and aerospaceSubType hints from saved unit payloads', () => {
      const fws = smallSupportMassContextFromRecord({
        tonnage: 4.999,
        unitType: UnitType.CONVENTIONAL_FIGHTER,
        nativeAerospaceConstruction: { unitType: 'FixedWingSupport' },
      });
      expect(usesSmallSupportKilogramReadout(fws)).toBe(true);

      const subTyped = smallSupportMassContextFromRecord({
        tonnage: 4.999,
        aerospaceSubType: 'FixedWingSupport',
      });
      expect(usesSmallSupportKilogramReadout(subTyped)).toBe(true);

      expect(
        usesSmallSupportKilogramReadout(
          smallSupportMassContextFromRecord(null),
        ),
      ).toBe(false);
    });
  });

  describe('formatKilograms and formatNativeUnitMass', () => {
    it('formats exact native kilograms cleanly without -0 kg or unsafe numbers', () => {
      expect(formatKilograms(4.999)).toBe('4,999 kg');
      expect(formatKilograms(4.054)).toBe('4,054 kg');
      expect(formatKilograms(0.15)).toBe('150 kg');
      expect(formatKilograms(0)).toBe('0 kg');
      expect(formatKilograms(-0.0004)).toBe('0 kg');
      expect(formatKilograms(Number.NaN)).toBe('—');
      expect(formatKilograms(Number.POSITIVE_INFINITY)).toBe('—');
      expect(formatKilograms(1e18)).toBe('—');
    });

    it('switches between kg and tons cleanly with matching labels', () => {
      expect(formatNativeUnitMass(4.999, { kilogramStandard: true })).toBe(
        '4,999 kg',
      );
      expect(formatNativeUnitMass(5, { kilogramStandard: false })).toBe(
        '5.0 t',
      );
      expect(
        formatNativeUnitMass(5, { kilogramStandard: false, tonPrecision: 0 }),
      ).toBe('5 t');
      expect(getNativeMassLabel(true)).toBe('Mass');
      expect(getNativeMassLabel(false)).toBe('Tonnage');
    });
  });
});
