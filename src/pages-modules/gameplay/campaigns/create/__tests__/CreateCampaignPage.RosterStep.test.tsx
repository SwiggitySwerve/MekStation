import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { listCampaignSavedDesigns } from '@/services/units/listCampaignSavedDesigns';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { RosterStep } from '../CreateCampaignPage.RosterStep';

jest.mock('@/services/units/listCampaignSavedDesigns', () => ({
  listCampaignSavedDesigns: jest.fn(),
}));

const listSavedDesignsMock = listCampaignSavedDesigns as jest.MockedFunction<
  typeof listCampaignSavedDesigns
>;

const noop = (): void => {};

describe('CreateCampaignPage RosterStep', () => {
  beforeEach(() => {
    listSavedDesignsMock.mockReset();
    listSavedDesignsMock.mockResolvedValue([]);
  });

  it('selects durable saved metadata from listCampaignSavedDesigns without replacing roster ids', async () => {
    const onAddTemplateUnit = jest.fn();
    listSavedDesignsMock.mockResolvedValue([
      {
        id: 'custom-whm-6r-saved',
        name: 'Warhammer WHM-6R Custom',
        tonnage: 70,
        unitType: UnitType.BATTLEMECH,
        currentVersion: 3,
      },
    ]);

    render(
      <RosterStep
        selectedUnits={[
          {
            id: 'unit-existing',
            name: 'Existing Roster Mech',
            tonnage: 70,
            unitRef: 'custom-whm-6r-saved',
            unitSource: 'custom',
            sourceVersion: 3,
          },
        ]}
        selectedPilots={[]}
        pilotAssignments={{}}
        onAddTemplateUnit={onAddTemplateUnit}
        onRemoveUnit={noop}
        onAddPilot={noop}
        onRemovePilot={noop}
        onAssignPilot={noop}
        onSelectTrade={noop}
      />,
    );

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Add saved design Warhammer WHM-6R Custom',
      }),
    );
    expect(onAddTemplateUnit).toHaveBeenCalledWith(
      'Warhammer WHM-6R Custom',
      70,
      'custom-whm-6r-saved',
      'custom',
      3,
    );
    expect(screen.getByTestId('roster-unit-unit-existing')).toHaveAttribute(
      'data-unit-ref',
      'custom-whm-6r-saved',
    );
    expect(listSavedDesignsMock).toHaveBeenCalledWith();
  });

  it('offers saved vehicles, aircraft and troopers by family, and no ProtoMechs', async () => {
    const onAddTemplateUnit = jest.fn();
    const saved = (id: string, unitType: UnitType) => ({
      id,
      name: id,
      tonnage: 50,
      unitType,
      currentVersion: 2,
    });
    listSavedDesignsMock.mockResolvedValue([
      saved('custom-tank', UnitType.VEHICLE),
      saved('custom-fighter', UnitType.AEROSPACE),
      saved('custom-platoon', UnitType.INFANTRY),
      saved('custom-squad', UnitType.BATTLE_ARMOR),
      saved('custom-proto', UnitType.PROTOMECH),
    ]);

    render(
      <RosterStep
        selectedUnits={[]}
        selectedPilots={[]}
        pilotAssignments={{}}
        onAddTemplateUnit={onAddTemplateUnit}
        onRemoveUnit={noop}
        onAddPilot={noop}
        onRemovePilot={noop}
        onAssignPilot={noop}
        onSelectTrade={noop}
      />,
    );

    for (const button of await screen.findAllByRole('button', {
      name: /^Add saved design/,
    }))
      fireEvent.click(button);
    expect(
      onAddTemplateUnit.mock.calls.map(([, , unitRef]) => unitRef),
    ).toEqual([
      'vehicles:custom-tank',
      'aerospace:custom-fighter',
      'infantry:custom-platoon',
      'battlearmor:custom-squad',
    ]);
  });

  it('shows representative unit names and passes unitRef when adding a template unit', async () => {
    const onAddTemplateUnit = jest.fn();

    render(
      <RosterStep
        selectedUnits={[]}
        selectedPilots={[]}
        pilotAssignments={{}}
        onAddTemplateUnit={onAddTemplateUnit}
        onRemoveUnit={noop}
        onAddPilot={noop}
        onRemovePilot={noop}
        onAssignPilot={noop}
        onSelectTrade={noop}
        loadSavedDesignIndex={async () => []}
      />,
    );

    expect(
      screen.getByRole('heading', { name: 'Locust LCT-1V' }),
    ).toBeInTheDocument();

    // Each stock row shows and enrolls its canonical design's own facts.
    const expected = [
      ['light-mech', 'Locust LCT-1V', 'locust-lct-1v', 20, 'Walk 8 / Jump 0'],
      [
        'medium-mech',
        'Hunchback HBK-4G',
        'hunchback-hbk-4g',
        50,
        'Walk 4 / Jump 0',
      ],
      [
        'heavy-mech',
        'Marauder MAD-3R',
        'marauder-mad-3r',
        75,
        'Walk 4 / Jump 0',
      ],
      ['assault-mech', 'Atlas AS7-D', 'atlas-as7-d', 100, 'Walk 3 / Jump 0'],
    ] as const;
    for (const [testId, name, unitRef, tonnage, movement] of expected) {
      const card = screen.getByTestId(`add-unit-${testId}`);
      // The facts stand on the row; the button on it adds the design.
      const row = card.closest('li');
      expect(row).toHaveTextContent(`${tonnage}t`);
      expect(row).toHaveTextContent(movement);
      fireEvent.click(card);
      expect(onAddTemplateUnit).toHaveBeenLastCalledWith(
        name,
        tonnage,
        unitRef,
        'canonical',
        1,
      );
    }
    await screen.findByRole('status');
  });

  it('loads saved designs with custom source, status, retry, and named groups', async () => {
    const onAddTemplateUnit = jest.fn();
    let fail = true;
    render(
      <RosterStep
        selectedUnits={[]}
        selectedPilots={[]}
        pilotAssignments={{}}
        onAddTemplateUnit={onAddTemplateUnit}
        onRemoveUnit={noop}
        onAddPilot={noop}
        onRemovePilot={noop}
        onAssignPilot={noop}
        onSelectTrade={noop}
        loadSavedDesignIndex={async () => {
          if (fail) throw new Error('unavailable');
          const mech = UnitType.BATTLEMECH;
          return [
            {
              id: 'custom-whm-6r-saved',
              name: 'Warhammer WHM-6R Custom',
              tonnage: 70,
              unitType: mech,
            },
            { id: '', name: 'Broken', tonnage: 70, unitType: mech },
          ];
        }}
      />,
    );
    expect(await screen.findByText('Saved designs unavailable')).toBeTruthy();
    fireEvent.click(screen.getByTestId('add-unit-light-mech'));
    fail = false;
    fireEvent.click(
      screen.getByRole('button', { name: 'Retry saved designs' }),
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Add saved design Warhammer WHM-6R Custom',
      }),
    );
    expect(onAddTemplateUnit).toHaveBeenNthCalledWith(
      1,
      'Locust LCT-1V',
      20,
      'locust-lct-1v',
      'canonical',
      1,
    );
    expect(onAddTemplateUnit).toHaveBeenNthCalledWith(
      2,
      'Warhammer WHM-6R Custom',
      70,
      'custom-whm-6r-saved',
      'custom',
      undefined,
    );
    expect(screen.getByText('Stock Templates')).toBeTruthy();
    expect(screen.getByText('1 saved design unavailable')).toBeTruthy();
  });

  it('asks only a reserve for a trade', () => {
    const onSelectTrade = jest.fn();
    render(
      <RosterStep
        selectedUnits={[{ id: 'mech', name: 'Locust LCT-1V', tonnage: 20 }]}
        selectedPilots={[
          { id: 'crew', name: 'MechWarrior 1' },
          { id: 'reserve', name: 'MechWarrior 2' },
        ]}
        pilotAssignments={{ mech: 'crew' }}
        onAddTemplateUnit={noop}
        onRemoveUnit={noop}
        onAddPilot={noop}
        onRemovePilot={noop}
        onAssignPilot={noop}
        onSelectTrade={onSelectTrade}
        loadSavedDesignIndex={() => Promise.resolve([])}
      />,
    );
    expect(screen.queryByLabelText('Trade of MechWarrior 1')).toBeNull();
    fireEvent.change(screen.getByLabelText('Trade of MechWarrior 2'), {
      target: { value: 'Vehicle Driver' },
    });
    expect(onSelectTrade).toHaveBeenCalledWith('reserve', 'Vehicle Driver');
  });
});
