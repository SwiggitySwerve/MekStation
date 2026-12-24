/**
 * The infantry BV status item opens a breakdown whose shown parts add up to the
 * shown final Battle Value.
 */

jest.mock('jspdf', () => ({
  jsPDF: jest.fn().mockImplementation(() => ({
    addImage: jest.fn(),
    save: jest.fn(),
  })),
}));

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import fs from 'fs';
import React from 'react';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { createInfantryStore } from '@/stores/useInfantryStore';
import { UnitContract } from '@/types/contracts';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';

import { InfantryCustomizer } from '../InfantryCustomizer';

type Store = ReturnType<typeof createInfantryStore>;

function renderCustomizer(store: Store): void {
  render(
    <CustomizerConfirmationProvider
      scope={{ unitId: store.getState().id, unitType: 'Infantry' }}
    >
      <InfantryCustomizer store={store} initialTab="platoon" />
    </CustomizerConfirmationProvider>,
  );
}

function openBreakdown(): HTMLElement {
  fireEvent.click(
    screen.getByRole('button', { name: 'Show Battle Value breakdown' }),
  );
  return screen.getByRole('dialog', { name: 'Battle Value Breakdown' });
}

/** The number a dialog row shows, without the multiplication sign. */
function shown(dialog: HTMLElement, label: string): number {
  const row = within(dialog).getByText(label, { exact: true }).parentElement;
  const value = Number(row?.lastElementChild?.textContent?.replace('×', ''));
  expect(Number.isFinite(value)).toBe(true);
  return value;
}

function optional(dialog: HTMLElement, label: string, absent: number): number {
  return within(dialog).queryByText(label) ? shown(dialog, label) : absent;
}

const WEAPON_ROWS = [
  'Primary Weapons',
  'Secondary Weapons',
  "Anti-'Mech Attacks",
  'Other Weapon Bonuses',
  'Field Gun Weapons',
  'Field Gun Ammunition',
];

/** Follow the dialog top to bottom; every step must agree with the next total. */
function expectDialogToAddUp(dialog: HTMLElement, final: number): void {
  const defensive = shown(dialog, 'Defensive Total');
  expect(defensive).toBeCloseTo(
    shown(dialog, 'Troopers and Protection') *
      shown(dialog, 'Defensive Factor'),
    1,
  );
  const weapons = WEAPON_ROWS.reduce(
    (sum, label) => sum + optional(dialog, label, 0),
    0,
  );
  const offensive = shown(dialog, 'Offensive Total');
  expect(
    Math.abs(offensive - weapons * shown(dialog, 'Speed Factor')),
  ).toBeLessThan(0.05);
  const base = shown(dialog, 'Base BV');
  expect(
    Math.abs(
      base -
        (defensive + offensive) *
          optional(dialog, 'Specialization Multiplier', 1),
    ),
  ).toBeLessThan(0.05);
  expect(Math.round(Math.round(base) * shown(dialog, 'Pilot Multiplier'))).toBe(
    final,
  );
  expect(shown(dialog, 'Final BV')).toBe(final);
}

describe('InfantryCustomizer Battle Value breakdown', () => {
  it('adds up for a platoon with a secondary weapon and anti-Mech training, without field gun rows', () => {
    const store = createInfantryStore(
      createDefaultInfantryState({ chassis: 'Rifle Platoon' }),
    );
    act(() => {
      store.getState().setSecondaryWeapon('Support Heavy MG');
      store.getState().setSecondaryWeaponCount(1);
      store.getState().setAntiMechTraining(true);
    });
    renderCustomizer(store);
    const final = store.getState().bvBreakdown!.final;
    expect(final).toBeGreaterThan(0);

    const dialog = openBreakdown();
    expectDialogToAddUp(dialog, final);
    expect(shown(dialog, 'Secondary Weapons')).toBeGreaterThan(0);
    expect(shown(dialog, "Anti-'Mech Attacks")).toBeGreaterThan(0);
    expect(within(dialog).queryByText(/Field Gun/)).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('adds up for a catalog point crewing field guns with ammunition', () => {
    const definition = UnitContract.parse(
      JSON.parse(
        fs.readFileSync(
          'public/data/units/infantry/clan-field-gun-point-motorized-ac5-basic.json',
          'utf8',
        ),
      ),
    );
    const mapped = mapInfantryDefinition(definition);
    const store = createInfantryStore({
      ...createDefaultInfantryState(mapped),
      ...mapped,
    });
    renderCustomizer(store);
    const final = store.getState().bvBreakdown!.final;

    const dialog = openBreakdown();
    expectDialogToAddUp(dialog, final);
    expect(shown(dialog, 'Field Gun Weapons')).toBeGreaterThan(0);
    expect(shown(dialog, 'Field Gun Ammunition')).toBeGreaterThan(0);
    expect(
      within(dialog).queryByText('Secondary Weapons'),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByText("Anti-'Mech Attacks"),
    ).not.toBeInTheDocument();
  });

  it('keeps an unavailable BV unclickable with its reason', () => {
    const store = createInfantryStore(
      createDefaultInfantryState({ chassis: 'Unpriced Platoon' }),
    );
    act(() => {
      store.getState().setSecondaryWeapon('No Such Weapon');
      store.getState().setSecondaryWeaponCount(1);
    });
    const reason = store.getState().bvUnavailableReason;
    expect(reason).toBeTruthy();
    renderCustomizer(store);

    expect(
      screen.queryByRole('button', { name: 'Show Battle Value breakdown' }),
    ).not.toBeInTheDocument();
    expect(screen.getByTitle(reason!)).toHaveTextContent('BVUnavailable');
  });
});
