/**
 * ProtoMech Build Status: field-level guidance in the live editor.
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
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';

import { mapProtoMechDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { createProtoMechStore } from '@/stores/useProtoMechStore';
import { ProtoMechLocation } from '@/types/construction/UnitLocation';

import { getProtoMechBuildGuidance } from '../protoMechBuildGuidance';
import { ProtoMechCustomizer } from '../ProtoMechCustomizer';

jest.mock('../../equipment/EquipmentBrowser', () => ({
  EquipmentBrowser: () => <div data-testid="mock-equipment-browser" />,
}));

type Store = ReturnType<typeof createProtoMechStore>;

function open(file: string): Store {
  return createProtoMechStore(
    mapProtoMechDefinitionToState(
      JSON.parse(
        fs
          .readFileSync(
            path.join(process.cwd(), 'public/data/units/protomechs', file),
            'utf8',
          )
          .replace(/^\uFEFF/, ''),
      ),
    ),
  );
}

describe('ProtoMech build guidance', () => {
  it('reports the canonical Basilisk as ready', () => {
    const store = open('Basilisk.json');
    expect(getProtoMechBuildGuidance(store.getState())).toEqual([]);
    render(<ProtoMechCustomizer store={store} />);
    expect(
      screen.getByRole('button', { name: /Review ProtoMech checks, OK/ }),
    ).toBeInTheDocument();
  });

  it('routes tonnage and overweight results to the tonnage control', () => {
    const state = open('Basilisk.json').getState();
    const guidance = getProtoMechBuildGuidance({ ...state, tonnage: 1 });
    expect(guidance.map((issue) => issue.field?.selector)).toContain(
      '[data-build-field="proto-tonnage"]',
    );
    expect(
      guidance.find((issue) => issue.ruleId === 'VAL-PROTO-TONNAGE')?.field
        ?.tabId,
    ).toBe('structure');
  });

  it('takes the user from an armor error to the focused armor control', async () => {
    const store = open('Basilisk.json');
    render(<ProtoMechCustomizer store={store} />);
    act(() => store.getState().setLocationArmor(ProtoMechLocation.HEAD, 99));
    fireEvent.click(
      screen.getByRole('button', {
        name: /Review ProtoMech checks, \d+ error/,
      }),
    );
    const panel = within(screen.getByRole('dialog', { name: /Not Legal/ }));
    const fixes = panel.getAllByRole('button', {
      name: 'Go to Armor: Armor points',
    });
    fireEvent.click(fixes[0]);
    expect(screen.queryByRole('dialog')).toBeNull();
    const head = await screen.findByLabelText('Head armor points');
    await waitFor(() => expect(head).toHaveFocus());
  });
});
