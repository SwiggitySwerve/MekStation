/**
 * Real edited-store VehicleStatusBar tests for small & medium support vehicles,
 * unmodified combat vehicle controls, and fail-closed completeness (Issue 2).
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IEquipmentItem } from '@/types/equipment';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  createVehicleStore,
  VehicleStoreContext,
} from '@/stores/useVehicleStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { RulesLevel, TechBase } from '@/types/enums';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import { VehicleStatusBar } from '../VehicleStatusBar';

const catalog = new Map<string, IEquipmentItem>();

// A plain support chassis can use BAR 7 at rating D without an armored
// chassis modification (MegaMek 48fcb2f64, TestSupportVehicle.java:1291-1303).
const supportArmor = {
  usesBarArmor: true,
  barRating: 7,
  armorTechRating: 3,
};

jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () => ({
    isReady: true,
    status: 'ready',
    error: null,
    recheckReady: jest.fn(),
  }),
}));

const SUPPORT_LASER: IEquipmentItem = {
  id: 'support-laser',
  name: 'Support Laser',
  weight: 0.015,
  heat: 0,
  category: EquipmentCategory.ENERGY_WEAPON,
  techBase: TechBase.INNER_SPHERE,
  rulesLevel: RulesLevel.STANDARD,
  introductionYear: 3025,
  criticalSlots: 1,
  costCBills: 1000,
  battleValue: 1,
};

function valueOf(label: string): string | null {
  return (
    screen.getByText(label).parentElement?.children[1]?.textContent ?? null
  );
}

function subValueOf(label: string): string | null {
  return (
    screen.getByText(label).parentElement?.children[2]?.textContent ?? null
  );
}

function expectChecks(text: string) {
  expect(
    screen.getByRole('button', { name: /^Review vehicle checks/ }),
  ).toHaveAccessibleName(`Review vehicle checks, ${text}`);
}

beforeEach(() => {
  localStorage.clear();
  catalog.clear();
  catalog.set(SUPPORT_LASER.id, SUPPORT_LASER);
  jest.restoreAllMocks();
  jest.spyOn(getEquipmentRegistry(), 'isReady').mockReturnValue(true);
  jest
    .spyOn(getEquipmentLookupService(), 'getMountedById')
    .mockImplementation((id) => catalog.get(id));
});

describe('VehicleStatusBar support editor live updates and fail-closed UI', () => {
  it('renders small support (4.999 t) without phantom half-ton turret/amp and reacts to fuel + seat edits', () => {
    const store = createVehicleStore({
      ...createDefaultVehicleState({
        name: 'Small SV Live',
        tonnage: 4.999,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.WHEELED,
        unitType: UnitType.SUPPORT_VEHICLE,
      }),
      structuralTechRating: 3,
      engineTechRating: 3,
      engineType: EngineType.ICE,
      cruiseMP: 4,
      armorTonnage: 0.5,
      ...supportArmor,
      armorType: ArmorTypeEnum.STANDARD,
      armorAllocation: {
        ...createDefaultVehicleState({
          name: 'x',
          tonnage: 4.999,
          techBase: TechBase.INNER_SPHERE,
        }).armorAllocation,
        [VehicleLocation.FRONT]: 3,
        [VehicleLocation.LEFT]: 2,
        [VehicleLocation.RIGHT]: 2,
        [VehicleLocation.REAR]: 2,
        [VehicleLocation.TURRET]: 2,
      },
      powerAmpWeight: 0,
    });

    render(
      <VehicleStoreContext.Provider value={store}>
        <VehicleStatusBar />
      </VehicleStoreContext.Provider>,
    );

    act(() => {
      store.getState().setTurretType(TurretType.SINGLE);
      store
        .getState()
        .addEquipment(SUPPORT_LASER, VehicleLocation.TURRET, true);
      store.getState().setFuelTonnage(0.21);
      store.getState().setTransporters(['standardseats:1', 'cargobay:0.5:1']);
      store.getState().derivePowerAmpWeight([SUPPORT_LASER]);
    });

    // Structure 0.6 t + Engine 0.375 t + Armor 0.5 t + Laser 0.015 t + Turret 0.002 t
    // + Controls 0.075 t + Cargo 0.5 t + Fuel 0.21 t = 2.277 t of 4,999 kg.
    expect(valueOf('Weight')).toBe('2,277');
    expect(subValueOf('Weight')).toBe('/ 4,999 kg');
    expectChecks('Ready');

    // Editing fuel updates the weight used by exactly the delta.
    act(() => store.getState().setFuelTonnage(1.21));
    expect(valueOf('Weight')).toBe('3,277');
    expectChecks('Ready');

    // Adding 4 pillion seats (+0.1 t controls) updates the weight used once.
    act(() =>
      store
        .getState()
        .setTransporters([
          'standardseats:1',
          'pillionseats:4',
          'cargobay:0.5:1',
        ]),
    );
    expect(valueOf('Weight')).toBe('3,377');
    expectChecks('Ready');
  });

  it('updates installed control mass and detects a sub-cent excess even when the balance label does not change', () => {
    // MegaMek 48fcb2f64 TestSupportVehicle.java:1144–1161. A 1.5 t load
    // requires a 0.15 t Omni allowance, checked before formatting the balance.
    const load = { ...SUPPORT_LASER, weight: 1.5 };
    const controls = {
      ...SUPPORT_LASER,
      id: 'advanced-fire-control',
      name: 'Advanced Fire Control',
      category: EquipmentCategory.MISC_EQUIPMENT,
      weight: 0,
    };
    for (const item of [load, controls]) catalog.set(item.id, item);
    const store = createVehicleStore({
      ...createDefaultVehicleState({
        name: 'Omni support',
        tonnage: 20,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.WHEELED,
        unitType: UnitType.SUPPORT_VEHICLE,
      }),
      isOmni: true,
      year: 3100,
      baseChassisFireConWeight: 0.25,
      structuralTechRating: 3,
      engineTechRating: 3,
      engineType: EngineType.ICE,
      cruiseMP: 4,
      armorTonnage: 1,
      ...supportArmor,
      armorType: ArmorTypeEnum.STANDARD,
      powerAmpWeight: 0,
    });
    store.getState().addEquipment(load, VehicleLocation.FRONT);
    store.getState().addEquipment(controls, VehicleLocation.BODY);
    render(
      <VehicleStoreContext.Provider value={store}>
        <VehicleStatusBar />
      </VehicleStoreContext.Provider>,
    );
    const initial = valueOf('Weight');
    const changeAllowance = (weight: number) =>
      act(() => store.getState().setBaseChassisFireConWeight(weight));
    changeAllowance(0.15);
    const atLimit = valueOf('Weight');
    expect(Number.parseFloat(atLimit!)).toBeCloseTo(
      Number.parseFloat(initial!) - 0.1,
      8,
    );
    expectChecks('Ready');
    changeAllowance(0.1499);
    expect(valueOf('Weight')).toEqual(atLimit);
    expect(
      screen.getByRole('button', { name: /Review vehicle checks/ }),
    ).toHaveAttribute('title', expect.stringContaining('fire control'));
    changeAllowance(0.25);
    expect(valueOf('Weight')).toEqual(initial);
    expectChecks('Ready');
  });

  it('renders medium support (20 t) with real fuel + transport controls and flags overweight edits', () => {
    const store = createVehicleStore({
      ...createDefaultVehicleState({
        name: 'Medium SV Live',
        tonnage: 20,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.WHEELED,
        unitType: UnitType.SUPPORT_VEHICLE,
      }),
      structuralTechRating: 3,
      engineTechRating: 3,
      engineType: EngineType.ICE,
      cruiseMP: 4,
      armorTonnage: 1.0,
      ...supportArmor,
      armorType: ArmorTypeEnum.STANDARD,
      armorAllocation: {
        ...createDefaultVehicleState({
          name: 'x',
          tonnage: 20,
          techBase: TechBase.INNER_SPHERE,
        }).armorAllocation,
        [VehicleLocation.FRONT]: 4,
      },
      powerAmpWeight: 0,
    });

    render(
      <VehicleStoreContext.Provider value={store}>
        <VehicleStatusBar />
      </VehicleStoreContext.Provider>,
    );

    act(() => {
      store.getState().setFuelTonnage(1.0);
      store.getState().setTransporters(['standardseats:1', 'cargobay:10:1']);
    });

    // Structure 3 + Engine 4.5 + Armor 1 + Controls 0.075 + Cargo 10 + Fuel 1 = 19.575 t of 20 t.
    expect(valueOf('Weight')).toBe('19.58');
    expect(subValueOf('Weight')).toBe('/ 20.0 t');
    expectChecks('Ready');

    // Increasing fuel by 0.5 t pushes exact to 20.075 t -> -0.08 t overweight.
    act(() => store.getState().setFuelTonnage(1.5));
    expect(valueOf('Weight')).toBe('20.08');
    expect(screen.getByText('Weight').nextElementSibling).toHaveClass(
      'text-red-400',
    );
    expectChecks('1 error');
    expect(
      screen.getByRole('button', { name: /Review vehicle checks/ }),
    ).toHaveAttribute('title', expect.stringContaining('exceeds tonnage'));
    fireEvent.click(
      screen.getByRole('button', { name: /Review vehicle checks/ }),
    );
    expect(screen.getByText('Overweight by 0.08 t')).toBeInTheDocument();
  });

  it('keeps combat vehicle controls unmodified and ignores fuelTonnage on combat vehicles', () => {
    const store = createVehicleStore({
      ...createDefaultVehicleState({
        name: 'Combat Control Live',
        tonnage: 20,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.TRACKED,
        unitType: UnitType.VEHICLE,
      }),
      armorTonnage: 0,
      turret: null,
    });

    render(
      <VehicleStoreContext.Provider value={store}>
        <VehicleStatusBar />
      </VehicleStoreContext.Provider>,
    );

    // 20 t tracked rating 80: engine 4, structure 2, combat controls 1 => 7.0 t used.
    expect(valueOf('Weight')).toBe('7.0');
    expect(subValueOf('Weight')).toBe('/ 20.0 t');

    act(() => {
      store
        .getState()
        .setTransporters(['crewquarters:7.0:0:2', 'cargobay:2.0:0:1']);
      store.getState().setFuelTonnage(5.0);
    });

    // Only cargobay:2.0 is added; crewquarters does not replace 5% combat controls and fuel is ignored.
    expect(valueOf('Weight')).toBe('9.0');
  });

  it('never shows pretend completeness when fuel or transporters are invalid or unresolved', () => {
    const store = createVehicleStore({
      ...createDefaultVehicleState({
        name: 'Fail Closed SV',
        tonnage: 20,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.WHEELED,
        unitType: UnitType.SUPPORT_VEHICLE,
      }),
      structuralTechRating: 3,
      engineTechRating: 3,
      engineType: EngineType.ICE,
      cruiseMP: 4,
      armorTonnage: 0,
      ...supportArmor,
    });

    render(
      <VehicleStoreContext.Provider value={store}>
        <VehicleStatusBar />
      </VehicleStoreContext.Provider>,
    );

    act(() => store.getState().setFuelTonnage(Number.NaN));
    expect(valueOf('Weight')).toBe('Unknown');
    expectChecks('Incomplete');

    act(() => store.getState().setFuelTonnage(-1));
    expect(valueOf('Weight')).toBe('Unknown');
    expectChecks('Incomplete');

    act(() => {
      // Keep fuel valid while isolating the malformed transporters.
      store.getState().setFuelTonnage(1);
      store.getState().setTransporters(['unknownquarters:3']);
    });
    expect(valueOf('Weight')).toBe('Unknown');
    expectChecks('Incomplete');

    act(() => store.getState().setTransporters(['standardseats:-2']));
    expect(valueOf('Weight')).toBe('Unknown');
    expectChecks('Incomplete');

    // Recovering to valid edited state restores a numeric weight and Ready validation.
    act(() => {
      store.getState().setFuelTonnage(1.0);
      store.getState().setTransporters(['standardseats:1']);
    });
    expect(valueOf('Weight')).toBe('8.58');
    expectChecks('Ready');
  });
});
