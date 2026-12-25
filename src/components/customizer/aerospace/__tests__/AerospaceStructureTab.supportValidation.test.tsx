/**
 * Live FWS validation, MegaMek 48fcb2f64 TestSupportVehicle.java:1025-1030,
 * 1040-1075 and FixedWingSupport.java:169-196. The store may hold an
 * independently edited or recovered fuel point count.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import React from 'react';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import {
  AerospaceStoreContext,
  createAerospaceStore,
} from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { AerospaceEngineType } from '@/types/unit/AerospaceInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import { FWS_FUEL_REQUIRED_ERROR } from '@/utils/construction/aerospace/fixedWingSupportFuel';

import { AerospaceStructureTab } from '../AerospaceStructureTab';

function openStructure(isFixedWingSupport = true, readOnly = false) {
  const initial = createDefaultAerospaceState({
    id: 'live-structure-validation',
    name: 'Support example',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    isConventional: true,
    isFixedWingSupport,
  });
  const store = createAerospaceStore({
    ...initial,
    engineType: EngineType.ICE,
    aerospaceEngineType: AerospaceEngineType.ICE,
    engineTechRating: 3,
    structuralTechRating: 3,
    armorTechRating: 3,
    usesBarArmor: true,
    barRating: 6,
    safeThrust: 4,
    structuralIntegrity: 4,
    fuelTons: 0.5,
    fuelPoints: 1,
    armorAllocation: {
      [AerospaceLocation.NOSE]: 6,
      [AerospaceLocation.RIGHT_WING]: 6,
      [AerospaceLocation.LEFT_WING]: 6,
      [AerospaceLocation.AFT]: 5,
    },
  });
  render(
    <CustomizerConfirmationProvider
      scope={{ unitId: initial.id, unitType: initial.unitType }}
    >
      <AerospaceStoreContext.Provider value={store}>
        <AerospaceStructureTab readOnly={readOnly} />
      </AerospaceStoreContext.Provider>
    </CustomizerConfirmationProvider>,
  );
  return store;
}

const mount = (name: string) => ({
  id: name,
  equipmentId: name,
  name,
  location: AerospaceLocation.FUSELAGE,
});
const fuelMessages = () => screen.queryAllByText('[VAL-AERO-FUEL]');

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it('uses points, installed engine and Prop in the live support validation panel', () => {
  const store = openStructure();
  expect(fuelMessages()).toHaveLength(0);
  act(() => store.setState({ fuelPoints: 0 }));
  expect(screen.getByText(FWS_FUEL_REQUIRED_ERROR)).toBeInTheDocument();
  expect(fuelMessages()).toHaveLength(1);
  act(() => store.setState({ equipment: [mount('PropChassisMod')] }));
  expect(fuelMessages()).toHaveLength(1);
  act(() =>
    store.setState({
      aerospaceEngineType: AerospaceEngineType.FUSION,
      engineType: EngineType.STANDARD,
    }),
  );
  expect(fuelMessages()).toHaveLength(0);
  act(() => store.setState({ equipment: [] }));
  expect(fuelMessages()).toHaveLength(1);
  act(() => store.setState({ fuelPoints: 1 }));
  expect(fuelMessages()).toHaveLength(0);
});

it('checks material-specific requirements as equipment is added or removed', () => {
  const store = openStructure();
  const error = /Advanced armor requires the Armored Chassis Mod/;
  expect(screen.queryByText(error)).toBeNull();
  act(() =>
    store.setState({
      armorType: ArmorTypeEnum.COMMERCIAL,
      usesBarArmor: false,
    }),
  );
  expect(screen.getByText(error)).toBeInTheDocument();
  act(() => store.setState({ equipment: [mount('Armored Chassis')] }));
  expect(screen.queryByText(error)).toBeNull();
  act(() => store.setState({ equipment: [] }));
  expect(screen.getByText(error)).toBeInTheDocument();
});

it('retains the conventional fighter fuel minimum on an ordinary fighter', () => {
  openStructure(false);
  expect(fuelMessages()).toHaveLength(1);
  expect(screen.queryByText(FWS_FUEL_REQUIRED_ERROR)).toBeNull();
});

it('offers exact points, shows charged tons or kg and disables only unavailable edits', () => {
  const store = openStructure();
  const points = screen.getByRole('spinbutton', { name: 'Fuel Points' });
  const tons = screen.getByRole('spinbutton', { name: 'Fuel Mass (t)' });
  expect(points).toHaveValue(1);
  expect(tons).toHaveValue(0.5);
  fireEvent.change(points, { target: { value: '320' } });
  expect(tons).toHaveValue(6.5);
  expect(store.getState().fuelPoints).toBe(320);
  fireEvent.change(tons, { target: { value: '2' } });
  expect(points).toHaveValue(100);
  act(() => store.getState().setTonnage(4.999));
  const kg = screen.getByRole('spinbutton', { name: 'Fuel Mass (kg)' });
  expect(kg).toHaveValue(1500);
  expect(kg).toHaveAttribute('step', '15');
  fireEvent.change(kg, { target: { value: '750' } });
  expect(points).toHaveValue(50);
  act(() => store.getState().setSupportRating('engineTechRating', undefined));
  expect(kg).toBeDisabled();
  expect(kg).toHaveValue(null);
  expect(screen.getByText(/fuel mass unavailable/i)).toBeInTheDocument();
  expect(points).toBeEnabled();
  fireEvent.change(points, { target: { value: '60' } });
  act(() => store.getState().setSupportRating('engineTechRating', 4));
  expect(kg).toHaveValue(780);
  act(() => store.setState({ equipment: [mount('PropChassisMod')] }));
  act(() =>
    store.getState().setAerospaceEngineType(AerospaceEngineType.FUSION),
  );
  expect(points).toHaveValue(0);
  expect(points).toBeDisabled();
  expect(kg).toHaveValue(0);
  expect(kg).toBeDisabled();
});

it('respects a read-only support editor', () => {
  openStructure(true, true);
  expect(
    screen.getByRole('spinbutton', { name: 'Fuel Points' }),
  ).toBeDisabled();
  expect(
    screen.getByRole('spinbutton', { name: 'Fuel Mass (t)' }),
  ).toBeDisabled();
});

it('lists each overloaded arc once, through later changes', () => {
  const reported = jest.spyOn(console, 'error').mockImplementation(() => {});
  const store = openStructure(false);
  const load = (nose: number) =>
    act(() =>
      store.setState({
        armorAllocation: {
          ...store.getState().armorAllocation,
          [AerospaceLocation.NOSE]: nose,
          [AerospaceLocation.RIGHT_WING]: 100,
          [AerospaceLocation.LEFT_WING]: 100,
          [AerospaceLocation.AFT]: 100,
        },
      }),
    );
  const rows = () => screen.queryAllByText('[VAL-AERO-ARC-MAX]');

  load(100);
  expect(rows()).toHaveLength(4);
  load(1);
  expect(rows()).toHaveLength(3);
  expect(screen.queryByText(/Nose.*exceeds max/i)).toBeNull();
  load(100);
  expect(rows()).toHaveLength(4);
  expect(reported).not.toHaveBeenCalled();
  reported.mockRestore();
});
