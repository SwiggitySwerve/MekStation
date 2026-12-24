/**
 * The assignment control offers only deployable reserves, sends one
 * proposal, and stays locked while an operation is pending or a send runs.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import {
  atlasLimits,
  combatState,
  fullDesk,
  pilot,
  projection,
  rosterUnit,
} from '../../roster/__tests__/soloRosterFixture';
import { SoloAssignmentPanel } from '../SoloAssignmentPanel';

// Ana flies the Atlas and Kai the Wasp. Ivo is wounded, Sol retired.
const desk: ISoloOperationDesk = {
  ...fullDesk,
  pilots: [...fullDesk.pilots, pilot('p-rio', 'Rio Tan')],
};

function setup(overrides: Partial<ISoloOperationDesk> = {}, busy = false) {
  const onAssign = jest.fn();
  const view = render(
    <SoloAssignmentPanel
      desk={{ ...desk, ...overrides }}
      busy={busy}
      onAssign={onAssign}
    />,
  );
  return { onAssign, ...view };
}

const unitSelect = () => screen.getByLabelText('Unit');
const pilotSelect = () => screen.getByLabelText('Available Pilot');
const assignButton = () => screen.getByRole('button', { name: 'Assign Pilot' });
const optionLabels = (select: HTMLElement) =>
  Array.from(select.querySelectorAll('option')).map((o) => o.textContent);

describe('SoloAssignmentPanel', () => {
  it('offers each unit with its pilot and only deployable reserves, then sends one proposal', async () => {
    const user = userEvent.setup();
    const { onAssign } = setup();
    expect(optionLabels(unitSelect())).toEqual([
      'Choose a unit',
      'Atlas · Ana Ruiz',
      'Locust · No pilot',
      'Wasp · Kai Moreno',
    ]);
    expect(optionLabels(pilotSelect())).toEqual([
      'Choose an available pilot',
      'Rio Tan',
    ]);
    expect(assignButton()).toBeDisabled();
    await user.selectOptions(unitSelect(), 'u-atlas');
    expect(assignButton()).toBeDisabled();
    await user.selectOptions(pilotSelect(), 'p-rio');
    await user.click(assignButton());
    expect(onAssign).toHaveBeenCalledTimes(1);
    expect(onAssign).toHaveBeenCalledWith('u-atlas', 'p-rio');
    expect(
      screen.getByText('The replaced pilot stays on the roster as a reserve.'),
    ).toBeInTheDocument();
  });

  it('offers only who has the trade of the chosen unit, and names the others', async () => {
    const user = userEvent.setup();
    setup({
      units: desk.units.map((unit) => ({
        ...unit,
        crewRole:
          unit.unit.unitId === 'u-locust'
            ? CampaignPersonnelRole.VEHICLE_DRIVER
            : CampaignPersonnelRole.PILOT,
      })),
      pilots: [
        ...desk.pilots,
        pilot('p-tom', 'Tom Reyes', {
          primaryRole: CampaignPersonnelRole.VEHICLE_DRIVER,
        }),
        pilot('p-doc', 'Dr. Ohm', {
          primaryRole: CampaignPersonnelRole.DOCTOR,
        }),
      ],
    });
    await user.selectOptions(unitSelect(), 'u-atlas');
    expect(optionLabels(pilotSelect())).toEqual([
      'Choose an available pilot',
      'Rio Tan',
    ]);
    expect(
      screen.getByText(
        'Atlas needs the trade Pilot. Free, but of another trade: Tom Reyes (Vehicle Driver).',
      ),
    ).toBeInTheDocument();
    await user.selectOptions(pilotSelect(), 'p-rio');
    await user.selectOptions(unitSelect(), 'u-locust');
    expect(optionLabels(pilotSelect())).toEqual([
      'Choose an available pilot',
      'Tom Reyes',
    ]);
    expect(pilotSelect()).toHaveValue('');
  });

  it('locks every control while a send is running', () => {
    setup({}, true);
    expect(unitSelect()).toBeDisabled();
    expect(pilotSelect()).toBeDisabled();
    expect(assignButton()).toBeDisabled();
  });

  it('explains why it is locked during an operation or without reserves', () => {
    const pending = setup({
      operation: { kind: 'unavailable', launchId: 'l-1', reason: 'gone' },
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Finish the current operation before changing pilots.',
    );
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    pending.unmount();
    setup({ pilots: fullDesk.pilots });
    expect(screen.getByRole('status')).toHaveTextContent(
      'No pilot is free to take a unit.',
    );
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('drops a choice the reloaded desk no longer offers', async () => {
    const user = userEvent.setup();
    const onAssign = jest.fn();
    const { rerender } = render(
      <SoloAssignmentPanel desk={desk} busy={false} onAssign={onAssign} />,
    );
    await user.selectOptions(unitSelect(), 'u-locust');
    await user.selectOptions(pilotSelect(), 'p-rio');
    // Rio was seated elsewhere; another reserve keeps the form open.
    const reloaded = {
      ...desk,
      pilots: [
        ...desk.pilots.map((p) =>
          p.pilotId === 'p-rio' ? { ...p, assignedUnitId: 'u-locust' } : p,
        ),
        pilot('p-ned', 'Ned Hale'),
      ],
    };
    rerender(
      <SoloAssignmentPanel desk={reloaded} busy={false} onAssign={onAssign} />,
    );
    expect(optionLabels(pilotSelect())).toEqual([
      'Choose an available pilot',
      'Ned Hale',
    ]);
    expect(pilotSelect()).toHaveValue('');
    expect(pilotSelect()).toBeEnabled();
    expect(assignButton()).toBeDisabled();
    await user.click(assignButton());
    expect(onAssign).not.toHaveBeenCalled();
  });

  it('offers a survivor whose unit is destroyed another unit, but never the wreck', async () => {
    const user = userEvent.setup();
    const { onAssign } = setup({
      pilots: fullDesk.pilots,
      units: [
        rosterUnit(
          projection('u-atlas', 'Atlas', 'AS7-D', 'p-ana'),
          combatState('u-atlas', { combatReady: false }),
          atlasLimits,
        ),
        ...fullDesk.units.slice(1),
      ],
    });
    expect(optionLabels(unitSelect())).toEqual([
      'Choose a unit',
      'Locust · No pilot',
      'Wasp · Kai Moreno',
    ]);
    expect(optionLabels(pilotSelect())).toEqual([
      'Choose an available pilot',
      'Ana Ruiz · Atlas Destroyed',
    ]);
    await user.selectOptions(unitSelect(), 'u-locust');
    await user.selectOptions(pilotSelect(), 'p-ana');
    await user.click(assignButton());
    expect(onAssign).toHaveBeenCalledWith('u-locust', 'p-ana');
  });
});
