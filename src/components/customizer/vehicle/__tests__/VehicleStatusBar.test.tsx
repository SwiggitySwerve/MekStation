/**
 * Characterization tests for VehicleStatusBar.
 *
 * Pins the status bar's output for a given store state, and which store fields
 * it reacts to, so the `useMemo` dependency refactor cannot change what the
 * bar shows. Weight-free assertions are relative (engine / armor / tonnage move
 * it); the equipment-weight term is deliberately not pinned.
 */

import { render, screen, fireEvent, within } from '@testing-library/react';
import React from 'react';

import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { useVehicleStore, type VehicleStore } from '@/stores/useVehicleStore';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import {
  createDefaultVehicleState,
  createEmptyVehicleArmorAllocation,
} from '@/unit-editor/vehicleState';

import bellonaLaser from '../../../../../public/data/units/vehicles/Bellona Hover Tank (Laser).json';
import { VehicleStatusBar } from '../VehicleStatusBar';

jest.mock('@/stores/useVehicleStore');
jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () => ({ isReady: false, recheckReady: jest.fn() }),
}));
const mockUseVehicleStore = useVehicleStore as jest.MockedFunction<
  typeof useVehicleStore
>;

const ARMOR = {
  ...createEmptyVehicleArmorAllocation(),
  [VehicleLocation.FRONT]: 30,
  [VehicleLocation.LEFT]: 25,
  [VehicleLocation.RIGHT]: 25,
  [VehicleLocation.REAR]: 20,
};

const NO_EQUIPMENT: readonly unknown[] = [];
const UNRESOLVED_EQUIPMENT: VehicleStore['equipment'] = Array.from(
  { length: 3 },
  (_, index) => ({
    id: `unresolved-${index}`,
    equipmentId: `unknown-equipment-${index}`,
    name: 'Unknown equipment',
    location: VehicleLocation.FRONT,
    isRearMounted: false,
    isTurretMounted: false,
    isSponsonMounted: false,
  }),
);
const FRONT_40 = { ...ARMOR, [VehicleLocation.FRONT]: 40 };

function makeState(overrides: Record<string, unknown> = {}) {
  return {
    ...createDefaultVehicleState({
      name: 'Test Tank',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
      motionType: GroundMotionType.TRACKED,
    }),
    armorTonnage: 8,
    armorAllocation: ARMOR,
    equipment: NO_EQUIPMENT,
    ...overrides,
  };
}

function mockStoreState(overrides: Record<string, unknown> = {}) {
  const state = makeState(overrides) as unknown as VehicleStore;
  mockUseVehicleStore.mockImplementation((selector) => selector(state));
}

function renderBar(overrides: Record<string, unknown> = {}) {
  mockStoreState(overrides);
  return render(<VehicleStatusBar />);
}

function rerenderBar(
  view: ReturnType<typeof render>,
  overrides: Record<string, unknown>,
) {
  mockStoreState(overrides);
  view.rerender(<VehicleStatusBar />);
}

/** Text of the StatusItem with the given label: [value, subValue?]. */
function item(label: string): string[] {
  const root = screen.getByText(label).parentElement as HTMLElement;
  return Array.from(root.children)
    .slice(1)
    .filter((c) => c.getAttribute('aria-hidden') !== 'true')
    .map((c) => c.textContent ?? '');
}

/** The element that shows the value of the StatusItem with the given label. */
function valueElement(label: string): Element | null {
  return screen.getByText(label).nextElementSibling;
}

/** Points placed "of" the points the armor weight pays for, from the tooltip. */
function paidArmor(): string {
  const title = screen.getByText('Armor').parentElement?.getAttribute('title');
  return title?.replace(/ available.*$/, '') ?? '';
}

/** Free tons: the design weight under the Weight cell minus the weight used. */
function weightFree(): number {
  const [used, design] = item('Weight');
  return Number(design.replace(/^\/ | t$/g, '')) - Number(used);
}

/** What the checks button says, taken from its accessible name. */
function checks(): string {
  const name = screen
    .getByRole('button', { name: /^Review vehicle checks/ })
    .getAttribute('aria-label');
  return name?.replace('Review vehicle checks, ', '') ?? '';
}

describe('vehicle checks', () => {
  it('shows every reason, offers the matching section and clears corrected errors', () => {
    const onNavigate = jest.fn();
    mockStoreState({
      armorTonnage: 40,
      armorAllocation: { ...ARMOR, Front: 170 },
    });
    const view = render(<VehicleStatusBar onNavigate={onNavigate} />);
    const trigger = screen.getByRole('button', {
      name: /Review vehicle checks.*2 errors/i,
    });
    expect(trigger).not.toHaveTextContent('VAL-VEHICLE');
    expect(item('Weight')).toEqual(['60.5', '/ 50.0 t']);
    expect(valueElement('Weight')).toHaveClass('text-red-400');
    expect(paidArmor()).toBe('240 of 215');
    expect(valueElement('Armor')).toHaveClass('text-red-400');
    expect(screen.queryByText(/^-.*%$/)).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(trigger);
    const panel = within(
      screen.getByRole('dialog', { name: /Build Status.*Not Legal/ }),
    );
    const armor = panel.getByText('Armor over by 25 points');
    expect(panel.getByText('240 allocated, limit 215')).toBeVisible();
    const weight = panel.getByText('Overweight by 10.5 t').closest('li');
    if (!weight) throw new Error('Missing weight diagnostic');
    expect(within(weight).getByText('60.5 t of 50.0 t used')).toBeVisible();
    expect(
      within(weight).getByRole('button', { name: 'Go to Structure' }),
    ).toBeVisible();
    expect(panel.getAllByRole('button', { name: /^Go to / })).toHaveLength(2);
    const armorRow = armor.closest('li');
    if (!armorRow)
      throw new Error('An issue needs its own explanation and action');
    expect(
      within(armorRow).queryByRole('button', { name: 'Go to Equipment' }),
    ).toBeNull();
    fireEvent.click(
      within(armorRow).getByRole('button', { name: 'Go to Armor' }),
    );
    expect(onNavigate).toHaveBeenCalledWith('armor');
    expect(screen.queryByRole('dialog')).toBeNull();
    rerenderBar(view, {});
    expect(screen.queryByText(/2 errors/)).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: /Review vehicle checks.*Ready/i }),
    );
    expect(screen.queryByText(/exceeds maximum/)).toBeNull();
    expect(screen.getByText('Weight breakdown')).toBeVisible();
    fireEvent.click(screen.getByText('Weight breakdown'));
    expect(screen.getByText('Engine')).toBeVisible();
    expect(screen.getByText('Structure')).toBeVisible();
    expect(screen.queryByText('Secondary turret mechanism')).toBeNull();
    expect(within(screen.getByRole('dialog')).queryByText('0.0 t')).toBeNull();
  });

  it('keeps the equipment shortcut when weight is the only violation', () => {
    mockStoreState({ armorTonnage: 40 });
    const onNavigate = jest.fn();
    render(<VehicleStatusBar onNavigate={onNavigate} />);
    fireEvent.click(
      screen.getByRole('button', { name: /Review vehicle checks/ }),
    );
    const weight = screen.getByText('Overweight by 10.5 t').closest('li');
    if (!weight) throw new Error('Missing weight diagnostic');
    fireEvent.click(
      within(weight).getByRole('button', { name: 'Go to Equipment' }),
    );
    expect(onNavigate).toHaveBeenCalledWith('equipment');
  });

  it('offers the equipment correction for a misplaced component even with unresolved mass', () => {
    const onNavigate = jest.fn();
    mockStoreState({ ...mapToVehicleState(bellonaLaser) });
    render(<VehicleStatusBar onNavigate={onNavigate} />);
    fireEvent.click(
      screen.getByRole('button', { name: /Review vehicle checks.*1 error/i }),
    );
    const dialog = within(
      screen.getByRole('dialog', { name: /Build Status.*Not Legal/ }),
    );
    expect(dialog.getByText(/CASE must be mounted in the body/)).toBeVisible();
    expect(dialog.getByText(/Loading equipment mass/)).toBeVisible();
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/\bReady\b/);
    fireEvent.click(dialog.getByRole('button', { name: 'Go to Equipment' }));
    expect(onNavigate).toHaveBeenCalledWith('equipment');
  });
});

describe('VehicleStatusBar — full layout', () => {
  it('updates odd-cruise movement', () => {
    const view = renderBar({ cruiseMP: 3 });
    expect(item('Movement')).toEqual(['3/5', 'Tracked']);
    rerenderBar(view, { cruiseMP: 5 });
    expect(item('Movement')).toEqual(['5/8', 'Tracked']);
    rerenderBar(view, { cruiseMP: 17 });
    expect(item('Movement')).toEqual(['17/26', 'Tracked']);
  });

  it('shows tonnage, motion, movement and equipment count', () => {
    renderBar({ equipment: UNRESOLVED_EQUIPMENT });
    expect(item('Weight')).toEqual(['Loading', '/ 50.0 t']);
    expect(item('Movement')).toEqual(['4/6', 'Tracked']);
    expect(screen.getByText('Movement').parentElement).toHaveAttribute(
      'title',
      'Cruise 4, flank 6 MP',
    );
    expect(item('Equipment')).toEqual(['3', 'items']);
  });

  it('recomputes BAR armor points when armor technology or BAR rating changes', () => {
    const state = {
      unitType: UnitType.SUPPORT_VEHICLE,
      usesBarArmor: true,
      barRating: 10,
      armorTechRating: 5,
      armorTonnage: 1,
      armorAllocation: { ...createEmptyVehicleArmorAllocation(), Front: 19 },
    };
    const view = renderBar(state);
    expect(paidArmor()).toBe('19 of 19');
    rerenderBar(view, { ...state, armorTechRating: 4 });
    expect(paidArmor()).toBe('19 of 17');
    expect(valueElement('Armor')).toHaveClass('text-red-400');
    rerenderBar(view, { ...state, armorTechRating: 4, barRating: 8 });
    expect(paidArmor()).toBe('19 of 22');
  });

  it('recomputes the class ceiling when tonnage or support motion changes', () => {
    const view = renderBar({ armorTonnage: 40 });
    expect(paidArmor()).toBe('100 of 215');
    rerenderBar(view, { armorTonnage: 40, tonnage: 60 });
    expect(paidArmor()).toBe('100 of 250');
    rerenderBar(view, { armorTonnage: 40, unitType: UnitType.SUPPORT_VEHICLE });
    expect(paidArmor()).toBe('100 of 104');
    rerenderBar(view, {
      armorTonnage: 40,
      unitType: UnitType.SUPPORT_VEHICLE,
      motionType: GroundMotionType.HOVER,
    });
    expect(paidArmor()).toBe('100 of 54');
    expect(valueElement('Armor')).toHaveClass('text-red-400');
  });

  it('shows the turret item only when a turret is present', () => {
    const view = renderBar();
    expect(screen.queryByText('Turret')).not.toBeInTheDocument();

    rerenderBar(view, {
      turret: {
        type: TurretType.SINGLE,

        rotationArc: 360,
      },
    });
    // An empty turret has known zero mounted mass and no capacity denominator.
    expect(item('Turret')).toEqual(['0.0 t', 'mounted']);
  });

  it('offers a review of the current error count', () => {
    const view = renderBar();
    // Crew is derived; VAL-VEHICLE-CREW and its tests go (PARITY-PLAN).
    expect(checks()).toBe('Ready');

    rerenderBar(view, {
      tonnage: 500,
      engineRating: 500 * 4,
      isSuperheavy: true,
    });
    // Engine rating, the stale four-side Left/Right allocation on the six-side
    // chassis, and the shared source rule's 200 t SuperHeavy limit.
    expect(checks()).toBe('4 errors');
  });
});

// 3.2-vd 4a: the bar validates canonical designs through the shared vehicle
// owner (validateVehicleSourceRules) from current store facts; crew is derived,
// so no stated-crew rule remains (STEP-4-ACCEPTANCE A, C; M05, M15, M17).
describe('VehicleStatusBar — shared vehicle owner (4a)', () => {
  const bellona = () => mapToVehicleState(bellonaLaser);

  it('re-reads the live store: moving Bellona CASE into the Body clears the reason', () => {
    const state = bellona();
    const view = renderBar({ ...state });
    expect(
      screen.getByRole('button', { name: /Review vehicle checks/ }),
    ).toHaveAttribute('title', 'CASE must be mounted in the body.');
    rerenderBar(view, {
      ...state,
      equipment: state.equipment.map((mount) =>
        /case/i.test(mount.equipmentId)
          ? { ...mount, location: VehicleLocation.BODY }
          : mount,
      ),
    });
    expect(checks()).not.toMatch(/err/);
    rerenderBar(view, { ...state });
    expect(
      screen.getByRole('button', { name: /Review vehicle checks/ }),
    ).toHaveAttribute('title', 'CASE must be mounted in the body.');
  });
});

describe('VehicleStatusBar — reacts to the store fields it derives from', () => {
  it('recomputes engine weight when only the motion type changes', () => {
    const view = renderBar({ engineRating: 25 });
    const before = weightFree();
    rerenderBar(view, { engineRating: 25, motionType: GroundMotionType.HOVER });
    // Same 50 t and rating: engine 1 -> 10 t, plus 5 t hover lift.
    expect(weightFree()).toBe(before - 14);
  });

  it('recomputes the hover engine and superheavy structure above 50 tons', () => {
    const view = renderBar({
      engineRating: 25,
      motionType: GroundMotionType.HOVER,
    });
    const before = weightFree();
    rerenderBar(view, {
      tonnage: 52,
      engineRating: 25,
      motionType: GroundMotionType.HOVER,
    });
    // +2 tons, -0.5 each for engine, controls and lift; structure 5 -> 10.5.
    // MegaMek 48fcb2f64 BLKTankFile.java:94-123; Structure.java:102-108.
    expect(weightFree()).toBe(before - 5);
  });

  it('armor stats follow armor allocation and armor tonnage', () => {
    const view = renderBar();
    rerenderBar(view, { armorAllocation: FRONT_40 });
    expect(paidArmor()).toBe('110 of 128');

    rerenderBar(view, { armorAllocation: FRONT_40, armorTonnage: 4 });
    expect(paidArmor()).toBe('110 of 64');
    expect(valueElement('Armor')).toHaveClass('text-red-400');
  });
});

describe('VehicleStatusBar — the strip', () => {
  it('shows weight, MP, armor and BV together', () => {
    renderBar();
    expect(item('Weight')).toEqual(['28.5', '/ 50.0 t']);
    expect(item('Movement')).toEqual(['4/6', 'Tracked']);
    expect(item('Armor')).toEqual(['100', '/ 215']);
    expect(item('BV')[0]).toMatch(/^[\d,]+$/);
  });
});
