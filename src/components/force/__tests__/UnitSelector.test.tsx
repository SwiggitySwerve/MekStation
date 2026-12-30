import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import * as unitReference from '@/types/unit/UnitReference';

import { UnitSelector, type UnitInfo } from '../UnitSelector';

jest.mock('@/types/unit/UnitReference', () => {
  const actual = jest.requireActual<
    typeof import('@/types/unit/UnitReference')
  >('@/types/unit/UnitReference');
  return {
    ...actual,
    isUnitReferenceAssigned: jest.fn(actual.isUnitReferenceAssigned),
  };
});

const sampleUnits: readonly UnitInfo[] = [
  {
    id: 'tomahawk-c',
    name: 'Tomahawk C',
    chassis: 'Tomahawk',
    model: 'C',
    tonnage: 100,
    bv: 2985,
    techBase: 'Clan',
    weightClass: 'Assault',
  },
  {
    id: 'aerospace:tomahawk-c',
    family: 'aerospace',
    unitType: 'Aerospace',
    name: "Tomahawk 'C'",
    chassis: 'Tomahawk',
    model: "'C'",
    tonnage: 45,
    bv: 2210,
    techBase: 'Clan',
    weightClass: 'Light',
  },
  {
    id: 'battlemechs:atlas-as7-d',
    name: 'Atlas AS7-D',
    chassis: 'Atlas',
    model: 'AS7-D',
    tonnage: 100,
    bv: 1897,
    techBase: 'IS',
    weightClass: 'Assault',
  },
  {
    id: 'infantry:zero-bv-platoon',
    family: 'infantry',
    unitType: 'Infantry',
    name: 'Zero BV Platoon',
    chassis: 'Zero BV',
    model: 'Platoon',
    tonnage: -0,
    bv: -0,
    techBase: 'IS',
    weightClass: 'Light',
  },
  {
    id: 'vehicles:absent-bv-tank',
    family: 'vehicles',
    unitType: 'Vehicle',
    name: 'Absent BV Tank',
    chassis: 'Absent BV',
    model: 'Tank',
    tonnage: 60,
    techBase: 'IS',
    weightClass: 'Heavy',
  },
];

describe('UnitSelector — alias normalization, duplicate ID isolation, malformed IDs, and zero stats', () => {
  it('matches explicit battlemechs: aliases in assignedUnitIds against bare unit IDs in both filtering and Assigned badges', () => {
    const onSelect = jest.fn();
    const onClose = jest.fn();

    render(
      <UnitSelector
        isOpen={true}
        onClose={onClose}
        onSelect={onSelect}
        units={sampleUnits}
        assignedUnitIds={['battlemechs:tomahawk-c', 'atlas-as7-d']}
      />,
    );

    // Both tomahawk-c (via explicit battlemechs: alias) and battlemechs:atlas-as7-d (via bare alias) are hidden by default
    expect(screen.queryByText('Tomahawk C')).not.toBeInTheDocument();
    expect(screen.queryByText('Atlas AS7-D')).not.toBeInTheDocument();
    // Aerospace duplicate ID tomahawk-c remains available (isolated by family)
    expect(screen.getAllByText("Tomahawk 'C'").length).toBeGreaterThanOrEqual(
      1,
    );
    expect(screen.getByText('Showing 3 of 5 units')).toBeInTheDocument();

    // Toggle "Show Assigned": both assigned mechs appear with Assigned badges and ignore click
    fireEvent.click(screen.getByLabelText('Show Assigned'));
    expect(screen.getByText('Showing 5 of 5 units')).toBeInTheDocument();
    expect(screen.getAllByText('Assigned')).toHaveLength(2);

    fireEvent.click(screen.getAllByText('Tomahawk C')[0]);
    fireEvent.click(screen.getAllByText('Atlas AS7-D')[0]);
    expect(onSelect).not.toHaveBeenCalled();

    // Aerospace Tomahawk 'C' is NOT assigned and remains selectable
    fireEvent.click(screen.getAllByText("Tomahawk 'C'")[0]);
    expect(onSelect).toHaveBeenCalledWith('aerospace:tomahawk-c');
  });

  it('isolates bare unit IDs carrying an explicit non-Mech family and ignores malformed assignedUnitIds without throwing', () => {
    const onSelect = jest.fn();
    const unitsWithBareAero: readonly UnitInfo[] = [
      sampleUnits[0],
      {
        ...sampleUnits[1],
        id: 'tomahawk-c',
        family: 'aerospace',
      },
    ];

    expect(() =>
      render(
        <UnitSelector
          isOpen={true}
          onClose={jest.fn()}
          onSelect={onSelect}
          units={unitsWithBareAero}
          assignedUnitIds={['aerospace:', 'battlemechs:tomahawk-c']}
        />,
      ),
    ).not.toThrow();

    // BattleMech Tomahawk C is assigned; Aerospace Tomahawk 'C' (same bare id, different family) stays available
    expect(screen.queryByText('Tomahawk C')).not.toBeInTheDocument();
    expect(screen.getAllByText("Tomahawk 'C'").length).toBeGreaterThanOrEqual(
      1,
    );
    expect(screen.getByText('Showing 1 of 2 units')).toBeInTheDocument();
  });

  it('renders legitimate explicit zero BV and 0t tonnage distinctly from unavailable/invalid BV', () => {
    const unitsWithInvalidBV: readonly UnitInfo[] = [
      // bv: -0, tonnage: -0. A platoon lists no tonnage, so ask as a vehicle.
      { ...sampleUnits[3], family: 'vehicles', unitType: 'Vehicle' },
      sampleUnits[4], // bv: undefined, tonnage: 60
      {
        id: 'vehicles:nan-bv-tank',
        family: 'vehicles',
        unitType: 'Vehicle',
        name: 'NaN BV Tank',
        chassis: 'NaN BV',
        model: 'Tank',
        tonnage: 50,
        bv: Number.NaN,
        techBase: 'IS',
        weightClass: 'Medium',
      },
    ];

    render(
      <UnitSelector
        isOpen={true}
        onClose={jest.fn()}
        onSelect={jest.fn()}
        units={unitsWithInvalidBV}
      />,
    );

    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByText('0t')).toBeInTheDocument();
    expect(screen.queryByText('-0')).not.toBeInTheDocument();
    expect(screen.queryByText('-0t')).not.toBeInTheDocument();
    expect(screen.getAllByLabelText('Battle Value unavailable')).toHaveLength(
      2,
    );
    expect(screen.queryByText('NaN')).not.toBeInTheDocument();
  });
});

it('lists BattleMechs before a WarShip that is worth more', () => {
  render(
    <UnitSelector
      isOpen
      onClose={jest.fn()}
      onSelect={jest.fn()}
      units={[
        {
          ...sampleUnits[1],
          id: 'capital:leviathan',
          family: 'capital',
          name: 'Leviathan III',
          tonnage: 2400000,
          bv: 386721,
        },
        sampleUnits[2],
        sampleUnits[0],
      ]}
    />,
  );

  const rows = screen.getAllByRole('listitem').map((row) => row.textContent);
  expect(rows[0]).toContain('Tomahawk C');
  expect(rows[1]).toContain('Atlas AS7-D');
  expect(rows[2]).toContain('Leviathan III');
  expect(rows[2]).toContain('2,400,000t');
});

describe('with some units assigned', () => {
  const mech = (id: string, name: string, bv: number): UnitInfo => ({
    ...sampleUnits[2],
    id,
    name,
    bv,
  });
  // Two designs of one name and value, so only the id orders them.
  const units = [
    mech('twin-b', 'Twin', 1000),
    mech('top', 'Top', 3000),
    mech('twin-a', 'Twin', 1000),
    mech('low', 'Low', 500),
  ];
  const picker = (assignedUnitIds: readonly string[]) => (
    <UnitSelector
      isOpen
      onClose={jest.fn()}
      onSelect={jest.fn()}
      units={units}
      assignedUnitIds={assignedUnitIds}
    />
  );
  const rows = () =>
    screen
      .queryAllByRole('listitem')
      .map((row) => row.querySelector('span span span')?.textContent);

  it('puts assigned units last and follows an assignment made while open', () => {
    const { rerender } = render(picker(['top']));
    expect(rows()).toEqual(['Twin', 'Twin', 'Low']);

    fireEvent.click(screen.getByLabelText('Show Assigned'));
    expect(rows()).toEqual(['Twin', 'Twin', 'Low', 'Top']);

    rerender(picker(['battlemechs:low', 'twin-a']));
    expect(rows()).toEqual(['Top', 'Twin', 'Twin', 'Low']);
    expect(screen.getAllByText('Assigned')).toHaveLength(2);

    fireEvent.click(screen.getByLabelText('Show Assigned'));
    expect(rows()).toEqual(['Top', 'Twin']);
  });

  it('does not work out again which units are assigned on each letter', () => {
    render(picker(['top']));
    const lookUp = jest.mocked(unitReference.isUnitReferenceAssigned);
    lookUp.mockClear();

    fireEvent.change(screen.getByLabelText('Search units'), {
      target: { value: 'tw' },
    });
    expect(rows()).toEqual(['Twin', 'Twin']);
    expect(lookUp).not.toHaveBeenCalled();
  });
});

describe('while the units are not there', () => {
  const picker = (listState: 'loading' | 'ready' | 'failed') => (
    <UnitSelector
      isOpen
      onClose={jest.fn()}
      onSelect={jest.fn()}
      units={listState === 'ready' ? sampleUnits : []}
      listState={listState}
    />
  );
  const search = () => screen.getByLabelText('Search units');

  it('takes a search and filters early, and applies them to the list', () => {
    const { rerender } = render(picker('loading'));
    expect(search()).toHaveFocus();
    fireEvent.change(search(), { target: { value: 'tomahawk' } });
    fireEvent.change(screen.getByLabelText('Weight Class'), {
      target: { value: 'light' },
    });

    rerender(picker('ready'));
    expect(search()).toHaveValue('tomahawk');
    expect(search()).toHaveFocus();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('listitem')).toHaveTextContent("Tomahawk 'C'");
  });

  it('offers only Try Again after a failure, then returns to the search', () => {
    const { rerender } = render(picker('loading'));
    fireEvent.change(search(), { target: { value: 'atlas' } });

    rerender(picker('failed'));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The units could not be loaded',
    );
    expect(screen.getByRole('button', { name: 'Try Again' })).toHaveFocus();
    for (const control of [
      search(),
      screen.getByRole('button', { name: 'Clear search' }),
      screen.getByLabelText('Weight Class'),
      screen.getByLabelText('Tech Base'),
      screen.getByLabelText('Show Assigned'),
    ])
      expect(control).toBeDisabled();

    rerender(picker('loading'));
    expect(search()).toBeEnabled();
    expect(search()).toHaveFocus();
    rerender(picker('ready'));
    expect(search()).toHaveFocus();
    expect(screen.getByRole('listitem')).toHaveTextContent('Atlas AS7-D');
  });

  it('leaves the focus alone when the list arrives', () => {
    const { rerender } = render(picker('failed'));
    rerender(picker('loading'));
    screen.getByLabelText('Tech Base').focus();
    rerender(picker('ready'));
    expect(screen.getByLabelText('Tech Base')).toHaveFocus();
  });
});
