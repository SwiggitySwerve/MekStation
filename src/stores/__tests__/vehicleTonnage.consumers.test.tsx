/** @spec openspec/specs/vehicle-unit-system/spec.md — Motion Type System */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { MOTION_TYPE_OPTIONS } from '@/components/customizer/vehicle/vehicleStructureOptions';
import { VehicleStructureTab } from '@/components/customizer/vehicle/VehicleStructureTab';
import {
  getTankMaxTonnage,
  getVehicleMaxTonnage,
  getVehicleMinTonnage,
} from '@/services/construction/constructionConstants';
import { createDefaultVehicleState } from '@/stores/vehicleState';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getVehicleArmorProfile } from '@/utils/construction/vehicle/armorLimits';
import { formatTons } from '@/utils/formatting';

import { createVehicleStore, VehicleStoreContext } from '../useVehicleStore';

// C2's FU-55 contract: limits follow the construction owner, independently of
// the current superheavy flag. BLKTankFile.java:94-123 and VTOL.java:729-730
// (MegaMek 48fcb2f64) select superheavy vehicles from the entered weight.
function mountVehicle(
  motionType: GroundMotionType,
  support: boolean,
  isSuperheavy: boolean,
  tonnage = 20,
) {
  const store = createVehicleStore({
    ...createDefaultVehicleState({
      name: 'Tonnage Consumer',
      tonnage,
      techBase: TechBase.INNER_SPHERE,
    }),
    motionType,
    unitType: support
      ? UnitType.SUPPORT_VEHICLE
      : motionType === GroundMotionType.VTOL
        ? UnitType.VTOL
        : UnitType.VEHICLE,
    isSuperheavy,
  });
  render(
    <VehicleStoreContext.Provider value={store}>
      <VehicleStructureTab />
    </VehicleStoreContext.Provider>,
  );
  return store;
}

afterEach(() => localStorage.clear());

it('keeps an incomplete decimal local while entering a support vehicle weight', () => {
  const store = mountVehicle(GroundMotionType.VTOL, true, false, 0.04);
  const field = screen.getByLabelText('Tonnage');
  field.focus();
  fireEvent.change(field, { target: { value: '' } });
  expect(store.getState().tonnage).toBe(0.04);
  fireEvent.change(field, { target: { value: '0' } });
  expect(store.getState().tonnage).toBe(0.04);
  fireEvent.change(field, { target: { value: '0.042' } });
  expect(store.getState().tonnage).toBe(0.042);
  fireEvent.change(field, { target: { value: '' } });
  fireEvent.blur(field);
  expect(field).toHaveValue(0.042);
});

it('leaves absent support fuel untouched on focus and refuses incomplete or negative edits', () => {
  const store = mountVehicle(GroundMotionType.WHEELED, true, false);
  const input = screen.getByRole('spinbutton', { name: 'Fuel mass (t)' });
  expect(input).toHaveValue(null);
  fireEvent.focus(input);
  fireEvent.blur(input);
  expect(store.getState().fuelTonnage).toBeUndefined();
  fireEvent.change(input, { target: { value: '0.375' } });
  fireEvent.change(input, { target: { value: '-1' } });
  expect(input).toBeInvalid();
  expect(store.getState().fuelTonnage).toBe(0.375);
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.blur(input);
  expect(input).toHaveValue(0.375);
});

it('does not offer a support-only fuel edit on a combat vehicle', () => {
  mountVehicle(GroundMotionType.TRACKED, false, false);
  expect(
    screen.queryByRole('spinbutton', { name: 'Fuel mass (t)' }),
  ).toBeNull();
});
it.each([
  [false, 'Superheavy vehicle'],
  [true, 'Large support vehicle'],
] as const)(
  'shows the correct hull label below 100 t (support=%s)',
  (support, label) => {
    mountVehicle(GroundMotionType.HOVER, support, false, 60);
    expect(screen.getByText(label)).toBeVisible();
    fireEvent.change(screen.getByTestId('vehicle-tonnage-input'), {
      target: { value: '50' },
    });
    expect(screen.queryByText(label)).toBeNull();
  },
);

// MegaMek 48fcb2f64a1b, BLKTankFile.java:94-123 and EntityWeightClass.java:80-97,229-255.
// The editor and sheet must follow the armor owner's layout even below 100 t.
it.each([UnitType.VEHICLE, UnitType.SUPPORT_VEHICLE] as const)(
  'uses the same hull on creation, tonnage changes and motion changes for %s',
  (unitType) => {
    const draft = createDefaultVehicleState({
      name: 'Hull transitions',
      tonnage: 60,
      techBase: TechBase.INNER_SPHERE,
      unitType,
      motionType: GroundMotionType.HOVER,
    });
    expect(draft.isSuperheavy).toBe(true);
    const store = createVehicleStore(draft);
    const expectTier = (large: boolean) => {
      const current = store.getState();
      expect(getVehicleArmorProfile(current).isSuperheavy).toBe(large);
      expect(current.isSuperheavy).toBe(large);
    };
    store.getState().setTonnage(50);
    expectTier(false);
    store.getState().setTonnage(51);
    expectTier(true);
    store.getState().setMotionType(GroundMotionType.TRACKED);
    expectTier(false);
    store.getState().setMotionType(GroundMotionType.HOVER);
    expectTier(true);
  },
);

describe.each([false, true])('vehicle bounds: support=%s', (support) => {
  describe.each([false, true])('initial superheavy=%s', (isSuperheavy) => {
    it.each(Object.values(GroundMotionType))(
      '%s input bounds and stored clamps equal the construction owner',
      (motionType) => {
        const store = mountVehicle(motionType, support, isSuperheavy);
        expect(screen.getByTestId('vehicle-motion-type-select')).toHaveValue(
          motionType,
        );
        const input = screen.getByTestId('vehicle-tonnage-input');
        const minimum = getVehicleMinTonnage(support);
        const maximum = getVehicleMaxTonnage(motionType, support);

        expect(input).toHaveAttribute('min', String(minimum));
        expect(input).toHaveAttribute('max', String(maximum));
        expect(input).toHaveAttribute('step', String(minimum));
        fireEvent.change(input, { target: { value: String(maximum + 1) } });
        expect(store.getState().tonnage).toBe(maximum);
        expect(input).toHaveValue(maximum);
        fireEvent.change(input, { target: { value: '0' } });
        expect(store.getState().tonnage).toBe(minimum);
        expect(input).toHaveValue(minimum);

        const validWeight = support ? 0.04 : 10;
        fireEvent.change(input, { target: { value: String(validWeight) } });
        expect(store.getState().tonnage).toBe(validWeight);
        expect(input).toHaveValue(validWeight);
        expect(input).toBeValid();
      },
    );

    it.each(MOTION_TYPE_OPTIONS.map(({ value }) => value))(
      'changing motion to %s clamps the stored weight to the owner',
      (motionType) => {
        const store = mountVehicle(
          GroundMotionType.TRACKED,
          support,
          isSuperheavy,
          800,
        );
        fireEvent.change(screen.getByTestId('vehicle-motion-type-select'), {
          target: { value: motionType },
        });
        const maximum = getVehicleMaxTonnage(motionType, support);
        expect(store.getState().motionType).toBe(motionType);
        expect(store.getState().tonnage).toBe(maximum);
        expect(screen.getByTestId('vehicle-tonnage-input')).toHaveValue(
          maximum,
        );
        expect(store.getState().unitType === UnitType.SUPPORT_VEHICLE).toBe(
          support,
        );
      },
    );

    it('labels every offered motion with its current owner limit', () => {
      mountVehicle(GroundMotionType.TRACKED, support, isSuperheavy);
      for (const { value, label } of MOTION_TYPE_OPTIONS) {
        expect(
          screen.getByRole('option', {
            name: `${label} (max ${formatTons(getVehicleMaxTonnage(value, support))})`,
          }),
        ).toHaveValue(value);
      }
    });
  });
});

it.each([
  GroundMotionType.TRACKED,
  GroundMotionType.WHEELED,
  GroundMotionType.HOVER,
  GroundMotionType.VTOL,
  GroundMotionType.NAVAL,
  GroundMotionType.SUBMARINE,
  GroundMotionType.WIGE,
])(
  'allows %s to cross its ordinary ceiling into the superheavy range',
  (motion) => {
    const ordinaryMaximum = getTankMaxTonnage(motion, false);
    const store = mountVehicle(motion, false, false, ordinaryMaximum);
    const input = screen.getByTestId('vehicle-tonnage-input');
    const superheavyMaximum = getTankMaxTonnage(motion, true);
    fireEvent.change(input, { target: { value: String(superheavyMaximum) } });
    expect(store.getState().tonnage).toBe(superheavyMaximum);
    fireEvent.change(input, { target: { value: String(ordinaryMaximum) } });
    expect(store.getState().tonnage).toBe(ordinaryMaximum);
  },
);

// 3.2-vd 4a-1 review: crew is derived and display-only. While it cannot be derived
// (catalog not ready or a mount unresolved) the tab reads "Unknown", never a stored
// count shown as required by the design.
describe('derived crew display', () => {
  it('shows the derived count as required by the design', () => {
    mountVehicle(GroundMotionType.TRACKED, false, false, 20);
    expect(screen.getByTestId('vehicle-crew-size').textContent).toBe('2');
    expect(screen.queryByText('required by the design')).not.toBeNull();
  });

  it('shows Unknown, never a stored count, while crew cannot be derived', () => {
    const store = createVehicleStore({
      ...createDefaultVehicleState({
        name: 'Unresolved Crew',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      }),
      crewSize: 12,
      equipment: [
        {
          id: 'pending-mount',
          equipmentId: 'no-such-equipment',
          name: 'Pending',
          location: VehicleLocation.FRONT,
          isRearMounted: false,
          isTurretMounted: false,
          isSponsonMounted: false,
        },
      ],
    });
    render(
      <VehicleStoreContext.Provider value={store}>
        <VehicleStructureTab />
      </VehicleStoreContext.Provider>,
    );
    expect(store.getState().crewSize).toBeNull();
    expect(screen.getByTestId('vehicle-crew-size').textContent).toBe('Unknown');
    expect(screen.queryByText('required by the design')).toBeNull();
  });
});
