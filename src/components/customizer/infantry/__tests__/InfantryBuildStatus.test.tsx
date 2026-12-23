/**
 * Infantry Build Status: field-level guidance in the live editor.
 *
 * @spec openspec/specs/multi-unit-tabs/spec.md
 */

jest.mock('jspdf', () => ({
  jsPDF: jest.fn().mockImplementation(() => ({
    addImage: jest.fn(),
    save: jest.fn(),
  })),
}));

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { createDefaultInfantryState } from '@/stores/infantryState';
import { createInfantryStore } from '@/stores/useInfantryStore';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';

import { getInfantryBuildGuidance } from '../infantryBuildGuidance';
import { InfantryCustomizer } from '../InfantryCustomizer';

function rifles() {
  return createDefaultInfantryState({ chassis: 'Guided Rifle Platoon' });
}

function fields(state: Parameters<typeof getInfantryBuildGuidance>[0]) {
  return getInfantryBuildGuidance(state, { fieldGunsTabVisible: true }).map(
    (issue) => [issue.severity, issue.field?.tabId, issue.field?.selector],
  );
}

describe('Infantry build guidance', () => {
  it('reports the default rifle platoon as ready', () => {
    expect(fields(rifles())).toEqual([]);
  });

  it('routes platoon size, motive and training results to their controls', () => {
    expect(fields({ ...rifles(), squadSize: 10, numberOfSquads: 4 })).toEqual(
      expect.arrayContaining([
        ['error', 'platoon', '[data-build-field="inf-troopers-per-squad"]'],
      ]),
    );
    expect(
      fields({
        ...rifles(),
        infantryMotive: InfantryMotive.MOTORIZED,
        hasAntiMechTraining: true,
      }),
    ).toEqual(
      expect.arrayContaining([
        ['error', 'specialization', '[data-build-field="inf-anti-mech"]'],
      ]),
    );
  });

  it('sends a field-gun motive error to the motive when the Field Guns tab is hidden', () => {
    const state = {
      ...rifles(),
      infantryMotive: InfantryMotive.JUMP,
      fieldGuns: [
        { weaponId: 'missing-gun', equipmentId: 'missing-gun', crewCount: 2 },
      ],
    } as Parameters<typeof getInfantryBuildGuidance>[0];
    const hidden = getInfantryBuildGuidance(state, {
      fieldGunsTabVisible: false,
    }).filter((issue) => issue.ruleId === 'VAL-INF-FIELD-GUN');
    expect(hidden.length).toBeGreaterThan(0);
    expect(new Set(hidden.map((issue) => issue.field?.selector))).toEqual(
      new Set(['[data-build-field="inf-motive"]']),
    );
  });

  it('takes the user from the sneak-suit error to the focused armor kit control', async () => {
    const store = createInfantryStore(rifles());
    render(
      <CustomizerConfirmationProvider
        scope={{ unitId: store.getState().id, unitType: 'Infantry' }}
      >
        <InfantryCustomizer store={store} initialTab="platoon" />
      </CustomizerConfirmationProvider>,
    );
    const stats = screen.getByRole('group', { name: 'Unit statistics' });
    const checks = screen.getByRole('button', {
      name: /Review infantry checks, OK/,
    });
    expect(stats).not.toContainElement(checks);
    expect(stats.children).toHaveLength(5);
    act(() =>
      store.setState({
        infantryMotive: InfantryMotive.MOTORIZED,
        armorKit: InfantryArmorKit.SNEAK_CAMO,
      }),
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: /Review infantry checks, \d+ errors?/,
      }),
    );
    const panel = within(screen.getByRole('dialog', { name: /Not Legal/ }));
    fireEvent.click(
      panel.getByRole('button', { name: 'Go to Specialization: Armor Kit' }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    const kit = await screen.findByLabelText('Armor Kit');
    await waitFor(() => expect(kit).toHaveFocus());
  });
});
