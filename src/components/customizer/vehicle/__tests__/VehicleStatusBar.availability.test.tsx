import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IEquipmentItem } from '@/types/equipment';
import type { VehicleState } from '@/unit-editor/vehicleState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  createVehicleStore,
  VehicleStoreContext,
} from '@/stores/useVehicleStore';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { RulesLevel, TechBase } from '@/types/enums';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import {
  createDefaultVehicleState,
  createEmptyVehicleArmorAllocation,
} from '@/unit-editor/vehicleState';
import { computeSupportStructureWeight } from '@/utils/construction/vehicle/supportWeight';

import { getBattleValueReadout } from '../../shared/unitStatStatus';
import { VehicleStatusBar } from '../VehicleStatusBar';

let mockReady = true;
let mockError: Error | null = null;
const catalog = new Map<string, IEquipmentItem>();
jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () =>
    jest
      .requireActual('@/hooks/__tests__/equipmentRegistryHook.test-helpers')
      .equipmentRegistryHookResult(
        mockReady ? 'ready' : mockError ? 'failed' : 'loading',
        mockError,
      ),
}));
const item = (id: string, weight: number): IEquipmentItem => ({
  id,
  name: id,
  weight,
  heat: 0, // Synthetic mounts in these availability tests have no heat load.
  category: EquipmentCategory.ENERGY_WEAPON,
  techBase: TechBase.INNER_SPHERE,
  rulesLevel: RulesLevel.STANDARD,
  introductionYear: 3025,
  criticalSlots: 1,
  costCBills: 0,
  battleValue: 0,
});
const mount = (id: string, location = VehicleLocation.BODY) => ({
  id,
  equipmentId: 'gun',
  name: id,
  location,
  isTurretMounted: location !== VehicleLocation.BODY,
  isRearMounted: false,
  isSponsonMounted: false,
});
const make = (overrides: Partial<VehicleState> = {}) =>
  createVehicleStore({
    ...createDefaultVehicleState({
      name: 'Availability',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    }),
    armorTonnage: 0,
    crewSize: 4,
    ...overrides,
  });
const tree = (store: ReturnType<typeof make>) => (
  <VehicleStoreContext.Provider value={store}>
    <VehicleStatusBar />
  </VehicleStoreContext.Provider>
);
const value = (label: string) =>
  screen.getByText(label).parentElement?.children[1].textContent;
const checksButton = () =>
  screen.getByRole('button', { name: /^Review vehicle checks/ });
const checks = () =>
  checksButton()
    .getAttribute('aria-label')
    ?.replace('Review vehicle checks, ', '');
beforeEach(() => {
  localStorage.clear();
  mockReady = true;
  mockError = null;
  catalog.clear();
  jest.restoreAllMocks();
  // The shared catalog gate (catalogMountedEquipment.ts) reads the registry flag
  // the hook mirrors; the fake catalog answers the mount lookup the gate calls.
  jest
    .spyOn(getEquipmentRegistry(), 'isReady')
    .mockImplementation(() => mockReady);
  jest
    .spyOn(getEquipmentLookupService(), 'getMountedById')
    .mockImplementation((id) => catalog.get(id));
});

it('shows Loading then Unknown, and recovers to known zero after a real equipment edit', () => {
  mockReady = false;
  const store = make({ equipment: [mount('source-instance')] });
  const view = render(tree(store));
  expect(value('Weight')).toBe('Loading');
  expect(checks()).toBe('Loading');
  expect(screen.getByText('Weight').parentElement?.textContent).not.toContain(
    '%',
  );
  mockReady = true;
  view.rerender(tree(store));
  expect(value('Weight')).toBe('Unknown');
  expect(checks()).toBe('Incomplete');
  catalog.set('zero', item('zero', 0));
  act(() =>
    store.setState({
      equipment: [{ ...mount('source-instance'), equipmentId: 'zero' }],
    }),
  );
  expect(value('Weight')).toBe('20.5');
  expect(screen.getByText('/ 50.0 t')).toBeInTheDocument();
  expect(checks()).toBe('Ready');
});
it('keeps an empty load numeric before readiness', () => {
  mockReady = false;
  render(tree(make()));
  expect(value('Weight')).toBe('20.5');
});
it('reacts to explicit Omni allowances independently of installation', () => {
  mockReady = false;
  const store = make({
    baseChassisTurretWeight: 1,
    baseChassisSecondaryTurretWeight: 0.25,
  });
  render(tree(store));
  expect(value('Weight')).toBe('20.5');
  act(() => store.getState().setIsOmni(true));
  expect(value('Weight')).toBe('22.0');
  act(() =>
    store.setState({
      baseChassisTurretWeight: 0,
      baseChassisSecondaryTurretWeight: 0,
    }),
  );
  expect(value('Weight')).toBe('20.5');
  expect(store.getState()).toMatchObject({
    turret: null,
    secondaryTurret: null,
  });
});
it('keeps invalid source mass Unknown when no mount depends on catalog loading', () => {
  mockReady = false;
  render(tree(make({ isOmni: true, baseChassisTurretWeight: NaN })));
  expect(value('Weight')).toBe('Unknown');
});
it('shows independent secondary overload and removes the synthetic denominator', () => {
  catalog.set('gun', item('gun', 2.5));
  const store = make({
    isOmni: true,
    baseChassisTurretWeight: 1,
    baseChassisSecondaryTurretWeight: 0.25,
  });
  store.getState().setTurretType(TurretType.SINGLE);
  store.getState().setHasSecondaryTurret(true);
  store.setState({
    equipment: [
      mount('primary', VehicleLocation.TURRET),
      mount('secondary', VehicleLocation.TURRET_2),
    ],
  });
  render(tree(store));
  expect(value('Weight')).toBe('27.0');
  expect(checks()).toBe('1 error');
  expect(value('Turret')).toBe('2.5 t');
  expect(screen.getByText('Turret').parentElement?.textContent).not.toContain(
    '/',
  );
  act(() => store.setState({ baseChassisSecondaryTurretWeight: 0.5 }));
  expect(value('Weight')).toBe('27.0');
  expect(checks()).toBe('Ready');
  act(() => store.setState({ baseChassisSecondaryTurretWeight: 1.5 }));
  expect(value('Weight')).toBe('28.0');
  act(() => store.setState({ baseChassisSecondaryTurretWeight: 0 }));
  expect(value('Weight')).toBe('26.5');
  expect(checks()).toBe('1 error');
});
it('keeps unavailable weight warning-coloured', () => {
  render(tree(make({ equipment: [mount('unresolved')] })));
  expect(value('Weight')).toBe('Unknown');
  expect(screen.getByText('Weight').nextElementSibling).toHaveClass(
    'text-warning',
  );
});
it('retains overweight error colour', () => {
  render(tree(make({ armorTonnage: 100 })));
  expect(value('Weight')).toBe('120.5');
  expect(screen.getByText('Weight').nextElementSibling).toHaveClass(
    'text-red-400',
  );
  fireEvent.click(checksButton());
  expect(screen.getByText('Overweight by 70.5 t')).toBeInTheDocument();
});

it('keeps a balanced weight known and normal-coloured', () => {
  render(tree(make({ armorTonnage: 29.5 })));
  expect(value('Weight')).toBe('50.0');
  expect(screen.getByText('Weight').nextElementSibling).toHaveClass(
    'text-text-theme-primary',
  );
});
// Crew is derived (3.2-vd 4a-1): a zero crew is no error; pending mass is never VALID.
it('keeps a pending-mass design loading, never VALID, with no crew rule', () => {
  mockReady = false;
  render(tree(make({ crewSize: 0, equipment: [mount('pending')] })));
  expect(value('Weight')).toBe('Loading');
  expect(checks()).toBe('Loading');
  expect(checksButton().textContent).not.toContain('VAL-VEHICLE-CREW');
});
it('retains independent known errors while mass is still loading', () => {
  mockReady = false;
  // A genuine independent error: the shared source rule's class total.
  const armorAllocation = {
    ...createEmptyVehicleArmorAllocation(),
    [VehicleLocation.FRONT]: 216,
  };
  render(tree(make({ armorAllocation, equipment: [mount('pending')] })));
  expect(value('Weight')).toBe('Loading');
  expect(checks()).toBe('1 error');
  expect(screen.getByText('1 error')).toHaveClass('text-red-400');
});
it('transports structural tech zero to the existing support chassis owner', () => {
  const store = make({
    unitType: UnitType.SUPPORT_VEHICLE,
    structuralTechRating: 5,
  });
  render(tree(store));
  const before = parseFloat(value('Weight') ?? 'NaN');
  const expectedDelta =
    computeSupportStructureWeight(store.getState()) -
    computeSupportStructureWeight({
      ...store.getState(),
      structuralTechRating: 0,
    });
  act(() => store.setState({ structuralTechRating: 0 }));
  // The weight used falls by what the free weight gains.
  expect(before - parseFloat(value('Weight') ?? 'NaN')).toBeCloseTo(
    expectedDelta,
    5,
  );
});

it('shows Unavailable for weight, validation, and BV when catalog load fails', () => {
  mockReady = false;
  mockError = new Error("Can't load equipment data");
  const store = make({ equipment: [mount('source-instance')] });
  render(tree(store));
  expect(value('Weight')).toBe('Unavailable');
  expect(checks()).toBe('Unavailable');
  expect(value('BV')).toBe('Unavailable');
});

it('reads the BV readout from the shared BV rule when the catalog fails', () => {
  mockReady = false;
  mockError = new Error('index.json: 500');
  const expected = getBattleValueReadout(undefined, true, mockError.message);
  const store = make({ equipment: [mount('source-instance')] });
  render(tree(store));
  const bv = screen.getByText('BV').parentElement;
  expect(bv?.children[1].textContent).toBe(expected.text);
  expect(bv?.children[2].textContent).toBe(expected.unavailableReason);
  expect(bv?.children[1]).toHaveClass('text-warning');
});
