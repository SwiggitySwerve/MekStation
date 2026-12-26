import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { listCampaignSavedDesigns } from '@/services/units/listCampaignSavedDesigns';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { RosterStep } from '../CreateCampaignPage.RosterStep';

const CATALOG: Record<string, readonly object[]> = {
  infantry: [
    {
      id: 'foot-rifle',
      family: 'infantry',
      chassis: 'Foot Platoon',
      variant: 'Rifle',
      name: 'Foot Platoon Rifle',
      tonnage: 0,
      year: 2400,
    },
  ],
  battlearmor: [
    {
      id: 'elemental-sqd5',
      family: 'battlearmor',
      chassis: 'Elemental',
      variant: '(Sqd5)',
      name: 'Elemental (Sqd5)',
      tonnage: 5,
      year: 2868,
    },
    {
      id: 'elemental-later',
      family: 'battlearmor',
      chassis: 'Elemental',
      variant: 'Later',
      name: 'Elemental Later',
      tonnage: 5,
      year: 3069,
    },
  ],
};
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getIndex: async (options?: { family: string }) =>
      CATALOG[options?.family ?? 'battlemechs'] ?? [],
    getById: async () => null,
  }),
}));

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
        startDate="3025-01-01"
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
      undefined,
    );
    expect(screen.getByTestId('roster-unit-unit-existing')).toHaveAttribute(
      'data-unit-ref',
      'custom-whm-6r-saved',
    );
    expect(listSavedDesignsMock).toHaveBeenCalledWith();
    expect(screen.getByText('Saved Designs')).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Remove Existing Roster Mech from roster',
      }),
    ).toBeInTheDocument();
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
        startDate="3025-01-01"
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
        startDate="3025-01-01"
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
        expect.any(Number),
      );
    }
    await screen.findByText('No saved designs');
  });

  it('searches the catalog and adds published platoons and squads', async () => {
    const onAddTemplateUnit = jest.fn();
    render(
      <RosterStep
        startDate="3025-01-01"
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
    const family = screen.getByRole('combobox', {
      name: 'Unit family for Campaign Roster',
    });

    for (const [value, search, unit] of [
      ['infantry', 'foot', 'Foot Platoon Rifle'],
      ['battlearmor', 'elem', 'Elemental (Sqd5)'],
    ] as const) {
      fireEvent.change(family, { target: { value } });
      fireEvent.change(screen.getByTestId('player-search-input'), {
        target: { value: search },
      });
      const add = await screen.findByRole('button', { name: `Add ${unit}` });
      // A second press adds another copy.
      fireEvent.click(add);
      fireEvent.click(add);
    }
    // Not built until 3069.
    expect(
      screen.queryByRole('button', { name: 'Add Elemental Later' }),
    ).toBeNull();

    const platoon = [
      'Foot Platoon Rifle',
      0,
      'infantry:foot-rifle',
      'canonical',
      1,
      2400,
    ];
    const squad = [
      'Elemental (Sqd5)',
      5,
      'battlearmor:elemental-sqd5',
      'canonical',
      1,
      2868,
    ];
    expect(onAddTemplateUnit.mock.calls).toEqual([
      platoon,
      platoon,
      squad,
      squad,
    ]);
  });

  it('loads saved designs with custom source, status, retry, and named groups', async () => {
    const onAddTemplateUnit = jest.fn();
    let fail = true;
    render(
      <RosterStep
        startDate="3025-01-01"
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
      screen.getByRole('button', { name: 'Try Again: Saved Designs' }),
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
      2499,
    );
    expect(onAddTemplateUnit).toHaveBeenNthCalledWith(
      2,
      'Warhammer WHM-6R Custom',
      70,
      'custom-whm-6r-saved',
      'custom',
      undefined,
      undefined,
    );
    expect(screen.getByText('Stock Templates')).toBeTruthy();
    expect(screen.getByText('1 saved design unavailable')).toBeTruthy();
  });

  it('offers only what is built by the start year, and names a chosen unit that is not', async () => {
    const saved = (id: string, year?: number) => ({
      id,
      name: id,
      tonnage: 50,
      unitType: UnitType.BATTLEMECH,
      currentVersion: 1,
      year,
    });
    listSavedDesignsMock.mockResolvedValue([
      saved('old-design', 2700),
      saved('new-design', 3060),
      saved('undated-design'),
    ]);

    render(
      <RosterStep
        startDate="2781-01-01"
        onSelectTrade={noop}
        selectedUnits={[
          {
            id: 'unit-late',
            name: 'Marauder MAD-3R',
            tonnage: 75,
            year: 2819,
          },
        ]}
        selectedPilots={[]}
        pilotAssignments={{}}
        onAddTemplateUnit={noop}
        onRemoveUnit={noop}
        onAddPilot={noop}
        onRemovePilot={noop}
        onAssignPilot={noop}
      />,
    );

    expect(
      await screen.findByRole('button', {
        name: 'Add saved design old-design',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Add saved design undated-design' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Add saved design new-design' }),
    ).toBeNull();
    expect(screen.queryByTestId('add-unit-heavy-mech')).toBeNull();
    expect(screen.getByTestId('add-unit-assault-mech')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Marauder MAD-3R is not built until 2819, so remove it or choose a later start date.',
      ),
    ).toBeInTheDocument();
  });

  it('asks only a reserve for a trade', () => {
    const onSelectTrade = jest.fn();
    render(
      <RosterStep
        startDate="3025-01-01"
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
