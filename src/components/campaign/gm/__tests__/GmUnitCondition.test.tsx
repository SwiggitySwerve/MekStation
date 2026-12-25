/** The Unit Condition Fix of the GM Ledger: its fields, preview and log. */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React, { useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';

import { GmCampaignInterventionControlPlane } from '../GmCampaignInterventionControlPlane';

const ARMOR = { center_torso: 30, left_arm: 16 };
const STRUCTURE = { center_torso: 21, left_arm: 11 };
const BIN = 'left_torso-0-srm-4-ammo';

function hurtAtlas(): ICampaign {
  return {
    ...createCampaign('Condition Co.', 'mercenary'),
    currentDate: new Date('3025-02-02T00:00:00.000Z'),
    unitCombatStates: {
      'unit-1': {
        ...createInitialCombatState({
          unitId: 'unit-1',
          armorPerLocation: { ...ARMOR, left_arm: 6 },
          structurePerLocation: STRUCTURE,
          ammoPerBin: { [BIN]: 25 },
        }),
        combatReady: false,
        wreckRecovered: true,
      },
    },
    unitMaxStates: {
      'unit-1': {
        unitId: 'unit-1',
        maxArmorPerLocation: ARMOR,
        maxStructurePerLocation: STRUCTURE,
        maxAmmoPerBin: { [BIN]: 25 },
      },
    },
    repairQueue: [
      {
        ticketId: 'order-1',
        unitId: 'unit-1',
        kind: 'armor',
        location: 'left_arm',
        pointsToRestore: 10,
        expectedHours: 1,
        partsRequired: [],
        source: 'combat',
        matchId: 'match-1',
        createdAt: '3025-02-01T00:00:00.000Z',
        status: 'queued',
      },
    ],
  };
}

let campaign: ICampaign;

function Ledger(): React.ReactElement {
  const [current, setCurrent] = useState(hurtAtlas);
  campaign = current;
  return (
    <GmCampaignInterventionControlPlane
      campaign={current}
      onApplyCampaignUpdate={(updates) =>
        setCurrent((before) => ({ ...before, ...updates }) as ICampaign)
      }
    />
  );
}

const type = (testId: string, value: string): void => {
  fireEvent.change(screen.getByTestId(testId), { target: { value } });
};
const preview = (): void => {
  fireEvent.click(screen.getByTestId('gm-ledger-preview-btn'));
};
const structure = 'gm-ledger-condition-structure-left_arm';

beforeEach(() => {
  useCampaignRosterStore.getState().reset();
  useCampaignRosterStore.getState().addUnit({
    unitId: 'unit-1',
    unitName: 'Atlas',
    unitRef: 'atlas-as7-d',
    chassisVariant: 'AS7-D',
    readiness: 'Damaged',
  });
  render(<Ledger />);
  type('gm-ledger-correction-type', 'unit-condition');
  type('gm-ledger-reason', 'Table ruling');
});

it('shows what is there now and what the design allows', () => {
  const field = screen.getByLabelText('Left Arm Armor');
  expect(field).toHaveValue('6');
  expect(field).toHaveAccessibleDescription('of 16');
  // A location's armor and structure stand together under its name.
  const place = within(screen.getByRole('group', { name: 'Left Arm' }));
  expect(place.getAllByRole('textbox').map((each) => each.ariaLabel)).toEqual([
    'Left Arm Armor',
    'Left Arm Structure',
  ]);
  expect(screen.getByTestId('gm-ledger-unit-condition')).toHaveTextContent(
    'Ammunition',
  );
  expect(
    screen.getByText(/Structure at 0 destroys the location/),
  ).toHaveTextContent('Destroyed equipment and critical hits cannot be set');
});

it.each(['12', '-1', '1.5', '', 'x'])(
  'refuses %j where the design allows 11, and says so once',
  (value) => {
    type(structure, value);
    preview();
    expect(screen.getAllByText(/^Left Arm Structure takes/)).toHaveLength(1);
    expect(screen.getByTestId('gm-ledger-preview-status')).toHaveTextContent(
      'Preview blocked',
    );
    expect(screen.getByTestId('gm-ledger-preview-panel')).toHaveTextContent(
      'Left Arm Structure takes a whole number from 0 to 11.',
    );
    expect(screen.getByTestId('gm-ledger-approve-btn')).toBeDisabled();
  },
);

it('previews and applies a destroyed location with its repairs', async () => {
  type(structure, '0');
  preview();
  const shown = screen.getByTestId('gm-ledger-preview-condition');
  expect(shown).toHaveTextContent('Left Arm Armor: 6 → 0');
  expect(shown).toHaveTextContent('Left Arm Structure: 11 → 0');
  expect(shown).toHaveTextContent(
    'Left Arm Armor changed (16 to restore, 1.6 hours left)',
  );
  expect(shown).toHaveTextContent(
    'Left Arm Structure added (11 to restore, 5.5 hours left)',
  );
  expect(shown).toHaveTextContent(
    'Destroyed with all equipment and ammunition: Left Arm.',
  );
  // Each fact stands once: the unit in the sentence, the values in the list.
  const panel = screen.getByTestId('gm-ledger-preview-panel');
  expect(panel.textContent?.match(/Atlas/g)).toHaveLength(1);
  expect(panel.textContent?.match(/Left Arm Structure: /g)).toHaveLength(1);
  expect(panel).not.toHaveTextContent('Result:');
  expect(
    screen.getByTestId('gm-ledger-preview-state-summary'),
  ).toHaveTextContent('After: Unit not ready, Left Arm destroyed');
  expect(shown).toHaveTextContent('nothing is paid again');
  expect(shown).not.toHaveTextContent('for good');

  await act(async () => {
    fireEvent.click(screen.getByTestId('gm-ledger-approve-btn'));
  });
  expect(campaign.unitCombatStates['unit-1'].destroyedLocations).toEqual([
    'left_arm',
  ]);
  expect(
    campaign.repairQueue?.map(({ kind, pointsToRestore }) => [
      kind,
      pointsToRestore,
    ]),
  ).toEqual([
    ['armor', 16],
    ['structure', 11],
  ]);
  const log = screen.getByTestId('gm-ledger-player-log');
  expect(log).toHaveTextContent('Left Arm Structure 11 to 0');
  expect(log).toHaveTextContent('Atlas');
  expect(log).not.toHaveTextContent('unit-1');
  expect(log).not.toHaveTextContent('Table ruling');
  expect(
    log.querySelectorAll('[data-testid^="gm-ledger-player-row"]'),
  ).toHaveLength(3);
});

it('says that a lost frame is lost for good', () => {
  type('gm-ledger-condition-structure-center_torso', '0');
  preview();
  expect(screen.getByTestId('gm-ledger-preview-condition')).toHaveTextContent(
    'This destroys the unit for good',
  );
});

it('starts the next correction from what the last one left', async () => {
  type('gm-ledger-condition-armor-left_arm', '9');
  type(structure, '5');
  preview();
  await act(async () => {
    fireEvent.click(screen.getByTestId('gm-ledger-approve-btn'));
  });
  type(structure, '0');
  preview();
  await act(async () => {
    fireEvent.click(screen.getByTestId('gm-ledger-approve-btn'));
  });
  // The 9 typed for the first correction is not asked for again.
  expect(screen.getByLabelText('Left Arm Armor')).toHaveValue('0');
  type('gm-ledger-condition-structure-center_torso', '20');
  preview();
  expect(screen.getByTestId('gm-ledger-preview-condition')).toHaveTextContent(
    'Center Torso Structure: 21 → 20',
  );
});

it('offers readiness only while the unit cannot fight', async () => {
  fireEvent.click(screen.getByTestId('gm-ledger-set-ready'));
  preview();
  expect(screen.getByTestId('gm-ledger-preview-summary')).toHaveTextContent(
    'Atlas',
  );
  await act(async () => {
    fireEvent.click(screen.getByTestId('gm-ledger-approve-btn'));
  });
  expect(campaign.unitCombatStates['unit-1'].combatReady).toBe(true);
  expect(screen.queryByTestId('gm-ledger-set-ready')).toBeNull();
  preview();
  expect(screen.getByTestId('gm-ledger-preview-panel')).toHaveTextContent(
    'Change a value first.',
  );
});

it('lists the changes location by location, and one hour as one hour', () => {
  type(structure, '0');
  type('gm-ledger-condition-armor-center_torso', '20');
  type('gm-ledger-condition-structure-center_torso', '20');
  preview();
  const shown = within(screen.getByTestId('gm-ledger-preview-condition'));
  const list = shown.getByRole('heading', { name: 'Changes' }).nextSibling;
  expect(Array.from(list!.childNodes, (row) => row.textContent)).toEqual([
    'Center Torso Armor: 30 → 20',
    'Center Torso Structure: 21 → 20',
    'Left Arm Armor: 6 → 0',
    'Left Arm Structure: 11 → 0',
  ]);
  expect(
    shown.getByText('Center Torso Armor added (10 to restore, 1 hour left)'),
  ).toBeInTheDocument();
});
