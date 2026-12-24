/**
 * Focused editor component tests for Support Vehicle non-BAR armor budgets and
 * BAR material-vs-protection separation across VehicleArmorTab and
 * VehicleStatusBar.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import {
  createVehicleStore,
  VehicleStoreContext,
} from '@/stores/useVehicleStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createDefaultVehicleState,
  createEmptyVehicleArmorAllocation,
  type VehicleState,
} from '@/unit-editor/vehicleState';

import { VehicleArmorTab } from '../VehicleArmorTab';
import { VehicleStatusBar } from '../VehicleStatusBar';
import { VehicleStructureTab } from '../VehicleStructureTab';

jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () => ({
    isReady: true,
    status: 'ready',
    error: null,
    recheckReady: jest.fn(),
  }),
}));

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

type BarMaterialStatePatch = Partial<VehicleState> & {
  barMaterialRating?: number;
};

const originalShow = Object.getOwnPropertyDescriptor(
  HTMLDialogElement.prototype,
  'showModal',
);
const originalClose = Object.getOwnPropertyDescriptor(
  HTMLDialogElement.prototype,
  'close',
);

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    },
  });
});

afterAll(() => {
  for (const [key, descriptor] of [
    ['showModal', originalShow],
    ['close', originalClose],
  ] as const) {
    if (descriptor) {
      Object.defineProperty(HTMLDialogElement.prototype, key, descriptor);
    } else {
      Reflect.deleteProperty(HTMLDialogElement.prototype, key);
    }
  }
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function loadCanonicalVehicle(file: string) {
  return mapToVehicleState(
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/units/vehicles', file),
        'utf8',
      ),
    ),
  );
}

function renderWithStore(
  store: ReturnType<typeof createVehicleStore>,
  ui: React.ReactNode,
) {
  const state = store.getState();
  return render(
    <CustomizerConfirmationProvider
      scope={{ unitId: state.id, unitType: state.unitType }}
    >
      <VehicleStoreContext.Provider value={store}>
        {ui}
      </VehicleStoreContext.Provider>
    </CustomizerConfirmationProvider>,
  );
}

function statusItem(label: string): string[] {
  const root = screen.getByText(label).parentElement as HTMLElement;
  return Array.from(root.children)
    .slice(1)
    .filter((c) => c.getAttribute('aria-hidden') !== 'true')
    .map((c) => c.textContent ?? '');
}

/** The number of the Armor cell, which carries the over or under colour. */
function armorValue(): Element {
  return screen.getByText('Armor').nextElementSibling as Element;
}

function makeSupportBarStore(patch: BarMaterialStatePatch = {}) {
  const base = createDefaultVehicleState({
    id: 'sv-bar-material-test',
    name: 'BAR Material Support',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    motionType: GroundMotionType.TRACKED,
    unitType: UnitType.SUPPORT_VEHICLE,
  });
  return createVehicleStore({
    ...base,
    armorType: ArmorTypeEnum.STANDARD,
    usesBarArmor: true,
    barRating: 5,
    armorTechRating: 5,
    armorTonnage: 1,
    armorAllocation: {
      ...createEmptyVehicleArmorAllocation(),
      [VehicleLocation.FRONT]: 19,
    },
    ...patch,
  } as VehicleState);
}

describe('Canonical non-BAR support vehicles agree between editor tab and status bar', () => {
  it('lets the player correct the Air Car fuel error without losing the other reasons', () => {
    const store = createVehicleStore(loadCanonicalVehicle('Air Car.json'));
    const onNavigate = jest.fn();
    renderWithStore(
      store,
      <>
        <VehicleStatusBar onNavigate={onNavigate} />
        <VehicleStructureTab />
      </>,
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Review vehicle checks.*4 errors/i }),
    );
    const fuel = screen
      .getByText(/must allocate some weight for fuel/)
      .closest('li');
    if (!fuel) throw new Error('Missing fuel diagnostic');
    fireEvent.click(
      within(fuel).getByRole('button', { name: 'Go to Structure' }),
    );
    expect(onNavigate).toHaveBeenCalledWith('structure');
    const input = screen.getByRole('spinbutton', { name: 'Fuel mass (t)' });
    expect(input).toHaveValue(0);
    fireEvent.change(input, { target: { value: '0.125' } });
    expect(store.getState().fuelTonnage).toBe(0.125);
    fireEvent.click(
      screen.getByRole('button', { name: /Review vehicle checks.*3 errors/i }),
    );
    expect(screen.queryByText(/must allocate some weight for fuel/)).toBeNull();
    expect(screen.getByText(/Armor allocated \(32\)/)).toBeVisible();
  });

  it('renders Air Car with 31 available points, 1 overated, 3.0 t max, and over-allocation verdict intact', () => {
    const store = createVehicleStore(loadCanonicalVehicle('Air Car.json'));
    renderWithStore(
      store,
      <>
        <VehicleStatusBar />
        <VehicleArmorTab />
      </>,
    );

    const summary = within(screen.getByTestId('vehicle-armor-summary'));
    expect(
      summary.getByText('Available Points').nextElementSibling,
    ).toHaveTextContent('31');
    expect(summary.getByText('Allocated').nextElementSibling).toHaveTextContent(
      '32',
    );
    expect(
      summary.getByText('Unallocated').nextElementSibling,
    ).toHaveTextContent('-1');
    expect(screen.getByTestId('vehicle-armor-tonnage-input')).toHaveAttribute(
      'max',
      '3',
    );
    expect(statusItem('Armor')).toEqual(['32', '/ 44']);
    expect(armorValue()).toHaveClass('text-red-400');
    // Pinned MegaMek 48fcb2f64: Air Car (40 t ICE Hover, non-BAR Standard, fuel 0) has 4 real errors:
    // ICE fuel (TestSupportVehicle.java:1020-1025), armor over-allocation (32 > 31), Advanced armor
    // requires Armored Chassis Mod (TestSupportVehicle.java:1291-1297; heavy-armor > 50kg/pt does NOT
    // fire on non-BAR per ArmorType.java:347-349), and overweight (42.00t > 40t).
    expect(
      screen.getByRole('button', {
        name: 'Review vehicle checks, 4 errors',
      }),
    ).toBeInTheDocument();
  });

  it('renders Brunel Dump Truck (LRM) with 150 available points, 2 overated, 19.5 t max, and verdict intact', () => {
    const store = createVehicleStore(
      loadCanonicalVehicle('Brunel Dump Truck (LRM).json'),
    );
    renderWithStore(
      store,
      <>
        <VehicleStatusBar />
        <VehicleArmorTab />
      </>,
    );

    const summary = within(screen.getByTestId('vehicle-armor-summary'));
    expect(
      summary.getByText('Available Points').nextElementSibling,
    ).toHaveTextContent('150');
    expect(summary.getByText('Allocated').nextElementSibling).toHaveTextContent(
      '152',
    );
    expect(
      summary.getByText('Unallocated').nextElementSibling,
    ).toHaveTextContent('-2');
    expect(screen.getByTestId('vehicle-armor-tonnage-input')).toHaveAttribute(
      'max',
      '19.5',
    );
    expect(statusItem('Armor')).toEqual(['152', '/ 304']);
    expect(armorValue()).toHaveClass('text-red-400');
    expect(
      screen.getByRole('button', {
        name: 'Review vehicle checks, 3 errors',
      }),
    ).toBeInTheDocument();

    // Clicking Maximize applies pinned MML UnitUtil.getMaximumArmorTonnage (19.5 t, not 19.0 t)
    fireEvent.click(screen.getByRole('button', { name: 'Maximize' }));
    expect(store.getState().armorTonnage).toBe(19.5);
  });
});

describe('BAR material separation across tab labels, figures, status bar, and stale-action guard', () => {
  it('separates barMaterialRating from barRating in VehicleArmorTab labels and figures and reacts live to store changes', () => {
    const store = makeSupportBarStore({
      barMaterialRating: 10,
      barRating: 5,
      armorTechRating: 5,
      armorTonnage: 1,
    });
    renderWithStore(store, <VehicleArmorTab />);

    const select = screen.getByTestId('vehicle-armor-type-select');
    const barOption = within(select).getByRole('option', { name: /^BAR/ });
    expect(barOption).toHaveTextContent('BAR 10 (rating 5)');

    const summary = within(screen.getByTestId('vehicle-armor-summary'));
    // BAR 10 Tech F = 0.052 t/pt -> 1 t buys 19 pts; max 104 -> 5.5 t
    expect(
      summary.getByText('Available Points').nextElementSibling,
    ).toHaveTextContent('19');
    expect(screen.getByTestId('vehicle-armor-tonnage-input')).toHaveAttribute(
      'max',
      '5.5',
    );

    // Changing ONLY barMaterialRating (10 -> 8, Tech F 0.042 -> 23 pts, max 104 * 0.042 = 4.368 -> 4.5 t)
    act(() =>
      store.setState({ barMaterialRating: 8 } as BarMaterialStatePatch),
    );
    expect(barOption).toHaveTextContent('BAR 8 (rating 5)');
    expect(
      summary.getByText('Available Points').nextElementSibling,
    ).toHaveTextContent('23');
    expect(screen.getByTestId('vehicle-armor-tonnage-input')).toHaveAttribute(
      'max',
      '4.5',
    );

    // Changing ONLY protection barRating (5 -> 7) updates label without altering BAR 8 material budget
    act(() => store.setState({ barRating: 7 }));
    expect(barOption).toHaveTextContent('BAR 8 (rating 7)');
    expect(
      summary.getByText('Available Points').nextElementSibling,
    ).toHaveTextContent('23');
    expect(screen.getByTestId('vehicle-armor-tonnage-input')).toHaveAttribute(
      'max',
      '4.5',
    );

    // Matching protection and material renders compact "BAR 8"
    act(() => store.setState({ barRating: 8 }));
    expect(barOption).toHaveTextContent('BAR 8');

    // Invalid explicit material never falls back to barRating or Standard armor and fails closed
    act(() =>
      store.setState({ barMaterialRating: 1 } as BarMaterialStatePatch),
    );
    expect(barOption).toHaveTextContent('BAR');
    expect(
      summary.getByText('Available Points').nextElementSibling,
    ).toHaveTextContent('—');
    expect(screen.getByTestId('vehicle-armor-tonnage-input')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Maximize' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Auto-Allocate' }),
    ).toBeDisabled();
  });

  it('subscribes VehicleStatusBar to barMaterialRating without conflating protection barRating', () => {
    const store = makeSupportBarStore({
      barMaterialRating: 10,
      barRating: 5,
      armorTechRating: 5,
      armorTonnage: 1,
      armorAllocation: {
        ...createEmptyVehicleArmorAllocation(),
        [VehicleLocation.FRONT]: 19,
      },
    });
    renderWithStore(store, <VehicleStatusBar />);

    // BAR 10 Tech F: 1 t -> 19 pts; 19 allocated -> 0 unallocated
    expect(statusItem('Armor')).toEqual(['19', '/ 104']);
    expect(armorValue()).toHaveClass('text-text-theme-primary');

    // Mutating ONLY barMaterialRating (10 -> 8 -> 23 pts) updates its verdict live
    act(() =>
      store.setState({ barMaterialRating: 8 } as BarMaterialStatePatch),
    );
    expect(statusItem('Armor')).toEqual(['19', '/ 104']);
    expect(armorValue()).toHaveClass('text-warning');

    // Mutating ONLY protection barRating (5 -> 4) keeps BAR 8 material budget intact
    act(() => store.setState({ barRating: 4 }));
    expect(statusItem('Armor')).toEqual(['19', '/ 104']);
    expect(armorValue()).toHaveClass('text-warning');
  });

  it('subscribes the VehicleArmorTab Auto-Allocate to barMaterialRating and guards stale auto-allocate confirmations on material change', () => {
    // BAR 10 at Tech C (index 2) has 0 weight-per-point -> 0 available points -> disabled
    const store = makeSupportBarStore({
      barMaterialRating: 10,
      barRating: 5,
      armorTechRating: 2,
      armorTonnage: 1,
      armorAllocation: {
        ...createEmptyVehicleArmorAllocation(),
        [VehicleLocation.FRONT]: 10,
      },
    });
    renderWithStore(store, <VehicleArmorTab />);

    const autoBtn = screen.getByTestId('vehicle-armor-auto-allocate');
    expect(autoBtn).toBeDisabled();

    // Switching ONLY barMaterialRating to 5 (Tech C = 0.040 -> 25 pts) enables Auto-Allocate live
    act(() =>
      store.setState({ barMaterialRating: 5 } as BarMaterialStatePatch),
    );
    expect(autoBtn).toBeEnabled();

    // Open confirmation dialog, then mutate ONLY barMaterialRating before confirming -> stale action refused
    const allocateSpy = jest.spyOn(store.getState(), 'autoAllocateArmor');
    fireEvent.click(autoBtn);
    expect(
      screen.getByRole('dialog', { name: 'Auto-allocate armor?' }),
    ).toBeInTheDocument();

    act(() =>
      store.setState({ barMaterialRating: 6 } as BarMaterialStatePatch),
    );
    const afterChange = store.getState();
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Auto-Allocate',
      }),
    );
    expect(store.getState()).toBe(afterChange);
    expect(allocateSpy).not.toHaveBeenCalled();
  });
});
