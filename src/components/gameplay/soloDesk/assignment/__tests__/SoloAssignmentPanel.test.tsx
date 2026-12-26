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
  const onUnassign = jest.fn();
  const onReseat = jest.fn();
  const view = render(
    <SoloAssignmentPanel
      desk={{ ...desk, ...overrides }}
      busy={busy}
      onAssign={onAssign}
      onUnassign={onUnassign}
      onReseat={onReseat}
    />,
  );
  return { onAssign, onUnassign, onReseat, ...view };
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

  it('fills the free seats of a vehicle, then offers only to take people out', async () => {
    const user = userEvent.setup();
    const driver = CampaignPersonnelRole.VEHICLE_DRIVER;
    const tank = (crewIds?: string[]) => ({
      units: desk.units.map((unit) =>
        unit.unit.unitId === 'u-locust'
          ? {
              ...unit,
              unit: { ...unit.unit, pilotId: 'p-tom', crewIds },
              crewRole: driver,
              crewSize: 2,
            }
          : { ...unit, crewRole: CampaignPersonnelRole.PILOT },
      ),
      pilots: [
        ...desk.pilots,
        pilot('p-tom', 'Tom Reyes', {
          primaryRole: driver,
          assignedUnitId: 'u-locust',
        }),
        pilot('p-gil', 'Gil Moss', {
          primaryRole: driver,
          ...(crewIds && { assignedUnitId: 'u-locust' }),
        }),
      ],
    });
    const { onAssign, unmount } = setup(tank());
    await user.selectOptions(unitSelect(), 'u-locust');
    expect(
      screen.getByText(/The new person joins the crew\.$/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Aboard/)).not.toBeInTheDocument();
    await user.selectOptions(
      screen.getByLabelText('Available Person'),
      'p-gil',
    );
    await user.click(screen.getByRole('button', { name: 'Assign' }));
    expect(onAssign).toHaveBeenCalledWith('u-locust', 'p-gil');
    unmount();

    const full = setup(tank(['p-gil']));
    await user.selectOptions(unitSelect(), 'u-locust');
    expect(screen.getByText('Aboard: 2 of 2 Seats Taken')).toBeVisible();
    expect(screen.getByText(/^Every seat is taken\./)).toBeVisible();
    expect(screen.queryByLabelText(/^Available/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Assign/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Unassign Gil Moss' }));
    expect(full.onUnassign).toHaveBeenCalledWith('p-gil');
    // Whoever drives is offered no swap.
    expect(screen.getAllByRole('button', { name: /^Swap/ })).toHaveLength(1);
    await user.click(
      screen.getByRole('button', { name: 'Swap Gil Moss to Driver' }),
    );
    expect(full.onReseat).toHaveBeenCalledWith('u-locust', ['p-gil', 'p-tom']);
  });

  it('names the seats of a small craft and who can still join', async () => {
    const user = userEvent.setup();
    const { VESSEL_PILOT, VESSEL_GUNNER } = CampaignPersonnelRole;
    setup({
      units: desk.units.map((unit) =>
        unit.unit.unitId === 'u-atlas'
          ? {
              ...unit,
              crewRole: VESSEL_PILOT,
              vesselCrew: { pilots: 3, gunners: 1, crew: 0 },
            }
          : unit,
      ),
      pilots: desk.pilots.map((one) =>
        one.pilotName === 'Ana Ruiz'
          ? { ...one, primaryRole: VESSEL_PILOT }
          : one.pilotId === 'p-rio'
            ? { ...one, primaryRole: VESSEL_GUNNER }
            : one,
      ),
    });
    await user.selectOptions(unitSelect(), 'u-atlas');
    expect(optionLabels(screen.getByLabelText('Available Person'))).toEqual([
      'Choose a person',
      'Rio Tan',
    ]);
    expect(screen.getByText('Aboard: 1 of 4 Seats Taken')).toBeInTheDocument();
    expect(
      screen.getAllByRole('listitem').map((row) => row.textContent),
    ).toEqual([
      'Ana RuizPilot',
      '2 Pilot SeatsEmpty: the crew aboard does this work',
      '1 Gunner SeatEmpty: the crew aboard does this work',
    ]);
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
      <SoloAssignmentPanel
        desk={desk}
        busy={false}
        onAssign={onAssign}
        onUnassign={jest.fn()}
        onReseat={jest.fn()}
      />,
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
      <SoloAssignmentPanel
        desk={reloaded}
        busy={false}
        onAssign={onAssign}
        onUnassign={jest.fn()}
        onReseat={jest.fn()}
      />,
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
