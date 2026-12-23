/**
 * Aerospace Build Status: field-level guidance in the live editor.
 *
 * @spec openspec/specs/multi-unit-tabs/spec.md
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import { createNewAerospaceStore } from '@/stores/useAerospaceStore';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';

import { getAerospaceBuildGuidance } from '../aerospaceBuildGuidance';
import { AerospaceCustomizer } from '../AerospaceCustomizer';

jest.mock('../../equipment/EquipmentBrowser', () => ({
  EquipmentBrowser: () => <div data-testid="mock-equipment-browser" />,
}));

function fighter() {
  return createNewAerospaceStore({
    name: 'Guided Fighter',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
}

describe('Aerospace build guidance', () => {
  it.each([
    [
      'VAL-AERO-TONNAGE',
      'structure',
      '[data-testid="aerospace-tonnage-select"]',
    ],
    [
      'VAL-AERO-THRUST',
      'structure',
      '[data-testid="aerospace-safe-thrust-input"]',
    ],
    ['VAL-AERO-SI', 'structure', '[data-testid="aerospace-si-input"]'],
    ['VAL-AERO-FUEL', 'structure', '[data-testid="aerospace-fuel-tons-input"]'],
    ['VAL-AERO-ARC-MAX', 'armor', '[data-testid^="aerospace-arc-input-"]'],
    [
      'VAL-AERO-ARMOR-TOTAL',
      'armor',
      '[data-testid="aerospace-armor-tonnage-input"]',
    ],
    ['VAL-AERO-CREW', 'structure', '[data-testid="aerospace-crew-input"]'],
  ])('routes %s by rule id to its control', (ruleId, tabId, selector) => {
    const [issue] = getAerospaceBuildGuidance(
      [{ ruleId, message: 'any wording' }],
      undefined,
    );
    expect(issue).toMatchObject({
      ruleId,
      severity: 'error',
      field: { tabId, selector },
    });
  });

  it('sends an overweight design to the tonnage control', () => {
    const [issue] = getAerospaceBuildGuidance([], 'Overweight by 1.50 t');
    expect(issue.field?.selector).toBe(
      '[data-testid="aerospace-tonnage-select"]',
    );
    expect(issue.message).toBe('Overweight by 1.50 t');
  });

  it('takes the user from an armor error to the focused armor tonnage control', async () => {
    const store = fighter();
    render(<AerospaceCustomizer store={store} />);
    act(() =>
      store.setState({
        armorTonnage: 0,
        armorAllocation: {
          ...store.getState().armorAllocation,
          [AerospaceLocation.NOSE]: 10,
        },
      }),
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: /Review aerospace checks, \d+ errors?/,
      }),
    );
    const panel = within(screen.getByRole('dialog', { name: /Not Legal/ }));
    fireEvent.click(
      panel.getAllByRole('button', { name: 'Go to Armor: Armor Tonnage' })[0],
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    const armorTonnage = await screen.findByTestId(
      'aerospace-armor-tonnage-input',
    );
    await waitFor(() => expect(armorTonnage).toHaveFocus());
  });
});
