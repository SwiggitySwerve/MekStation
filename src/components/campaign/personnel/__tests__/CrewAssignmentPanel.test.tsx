/** The Assignment tab over the live campaign roster. */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { rememberSeats } from '@/lib/campaign/personnel/knownSeats';
import { rosterWithoutUnit } from '@/lib/campaign/personnel/pilotSeats';
import { assignCampaignPilot } from '@/stores/campaign/campaignPilotAssignment';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { CrewAssignmentPanel } from '../CrewAssignmentPanel';
import { PersonnelSidePanel } from '../PersonnelSidePanel';
import { UnitPilotPicker } from '../UnitPilotPicker';

const roster = () => useCampaignRosterStore.getState();

function addUnit(
  unitId: string,
  readiness: IRosterUnitProjection['readiness'] = 'Ready',
): void {
  roster().addUnit({
    unitId,
    unitRef: 'atlas-as7-d',
    unitName: `Atlas ${unitId}`,
    chassisVariant: 'AS7-D',
    readiness,
  });
}

beforeEach(() => {
  resetCampaignStore();
  roster().reset();
  useCampaignPersistenceStore.getState().reset();
  campaignStore().getState().createCampaign('Crew', 'mercenary');
  roster().initRoster(campaignStore().getState().campaign!.id);
  for (const pilotId of ['ann', 'bo'])
    roster().addPilot({
      pilotId,
      pilotName: pilotId,
      status: CampaignPilotStatus.Active,
      wounds: 0,
      recoveryTime: 0,
      xp: 0,
      campaignXpEarned: 0,
      campaignKills: 0,
      campaignMissions: 0,
      hireDate: new Date('3025-01-01T00:00:00Z'),
      primaryRole: CampaignPersonnelRole.PILOT,
      rankIndex: 0,
    });
});

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

it('offers the units with no pilot, leaving out destroyed ones', () => {
  addUnit('one');
  addUnit('two');
  addUnit('wreck', 'Destroyed');
  roster().assignPilot('two', 'bo');
  render(<CrewAssignmentPanel pilotId="ann" />);
  expect(screen.getByText('Unassigned')).toBeInTheDocument();
  expect(screen.getByTestId('assign-button-one')).toBeInTheDocument();
  expect(screen.queryByTestId('assign-button-two')).not.toBeInTheDocument();
  expect(screen.queryByTestId('assign-button-wreck')).not.toBeInTheDocument();
});

it('says so when every unit has a pilot', () => {
  render(<CrewAssignmentPanel pilotId="ann" />);
  expect(
    screen.getByText('Every unit in this campaign has a pilot.'),
  ).toBeInTheDocument();
});

it('lets the survivor of a destroyed unit take over another in one step', () => {
  addUnit('wreck', 'Destroyed');
  addUnit('one');
  roster().assignPilot('wreck', 'ann');
  render(<CrewAssignmentPanel pilotId="ann" />);
  expect(
    screen.getByText(
      'Atlas wreck is destroyed. ann can take over another unit.',
    ),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('assign-button-one'));
  expect(screen.getByTestId('current-assignment-unit')).toHaveTextContent(
    'Atlas one',
  );
  expect(roster().units.map((unit) => unit.pilotId)).toEqual([
    undefined,
    'ann',
  ]);
});

it('offers nothing to a pilot who cannot deploy after losing their unit', () => {
  addUnit('wreck', 'Destroyed');
  addUnit('one');
  roster().assignPilot('wreck', 'ann');
  roster().applyPilotPatches(
    new Map([['ann', { status: CampaignPilotStatus.KIA }]]),
  );
  render(<CrewAssignmentPanel pilotId="ann" />);
  expect(screen.queryByTestId('available-slots')).not.toBeInTheDocument();
});

it('keeps a pilot whose unit still runs in it until they are unassigned', () => {
  addUnit('mine');
  addUnit('one');
  roster().assignPilot('mine', 'ann');
  render(<CrewAssignmentPanel pilotId="ann" />);
  expect(screen.queryByTestId('available-slots')).not.toBeInTheDocument();
});

describe('trades', () => {
  beforeEach(() => {
    addUnit('mech');
    addUnit('tank');
    const limits = {
      maxArmorPerLocation: {},
      maxStructurePerLocation: {},
      maxAmmoPerBin: {},
    };
    campaignStore()
      .getState()
      .updateCampaign({
        unitMaxStates: {
          mech: {
            ...limits,
            unitId: 'mech',
            crewRole: CampaignPersonnelRole.PILOT,
          },
          tank: {
            ...limits,
            unitId: 'tank',
            crewRole: CampaignPersonnelRole.VEHICLE_DRIVER,
          },
        },
      });
    roster().applyPilotPatches(
      new Map([['bo', { primaryRole: CampaignPersonnelRole.VEHICLE_DRIVER }]]),
    );
  });

  it('offers a person the units of their trade and names the others', () => {
    render(<CrewAssignmentPanel pilotId="bo" />);
    expect(screen.getByTestId('assign-button-tank')).toBeInTheDocument();
    expect(screen.queryByTestId('assign-button-mech')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "bo's trade is Vehicle Driver. Units that need another trade: Atlas mech (Pilot).",
      ),
    ).toBeInTheDocument();
  });

  it('offers a unit the people of its trade and names the others', () => {
    render(<UnitPilotPicker unitId="mech" />);
    expect(screen.getByTestId('assign-pilot-ann')).toBeInTheDocument();
    expect(screen.queryByTestId('assign-pilot-bo')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Atlas mech needs the trade Pilot. Free, but of another trade: bo (Vehicle Driver).',
      ),
    ).toBeInTheDocument();
  });

  it('shows how well a free pilot shoots and drives', () => {
    usePilotStore.setState({
      vaultLoaded: true,
      pilots: [{ id: 'ann', skills: { gunnery: 3, piloting: 4 } } as IPilot],
    });
    render(<UnitPilotPicker unitId="mech" />);
    expect(screen.getByText('Gunnery 3 · Piloting 4')).toBeVisible();
    usePilotStore.setState({ vaultLoaded: false, pilots: [] });
  });

  it('reads the skills of a recruit without a pilot record from the roster', () => {
    useCampaignRosterStore.setState({
      pilots: useCampaignRosterStore.getState().pilots.map((pilot) =>
        pilot.pilotId === 'ann'
          ? ({
              ...pilot,
              statblockData: { name: 'Ann', gunnery: 5, piloting: 6 },
            } as typeof pilot)
          : pilot,
      ),
    });
    render(<UnitPilotPicker unitId="mech" />);
    expect(screen.getByText('Gunnery 5 · Piloting 6')).toBeVisible();
  });

  it('refuses the wrong trade in the store, and keeps one already seated', () => {
    expect(assignCampaignPilot('mech', 'bo')).toEqual({
      applied: false,
      reason: "bo's trade is Vehicle Driver. Atlas mech needs the trade Pilot.",
    });
    expect(roster().units[0].pilotId).toBeUndefined();
    // An older save: the driver is in the 'Mech already.
    roster().assignPilot('mech', 'bo');
    render(<UnitPilotPicker unitId="mech" />);
    expect(screen.getByText('bo is assigned to Atlas mech.')).toBeVisible();
  });
});

it('shows why an assignment was refused and changes nothing', () => {
  addUnit('one');
  roster().applyPilotPatches(
    new Map([['ann', { status: CampaignPilotStatus.Wounded }]]),
  );
  render(<CrewAssignmentPanel pilotId="ann" />);
  fireEvent.click(screen.getByTestId('assign-button-one'));
  expect(screen.getByRole('alert')).toHaveTextContent('ann cannot deploy.');
  expect(roster().units[0].pilotId).toBeUndefined();
  expect(useCampaignPersistenceStore.getState().dirty).toBe(false);
});

it('crews a vehicle: a second seat, the driver first, and taking one out', () => {
  addUnit('tank');
  campaignStore()
    .getState()
    .updateCampaign({
      unitMaxStates: {
        tank: {
          unitId: 'tank',
          maxArmorPerLocation: {},
          maxStructurePerLocation: {},
          maxAmmoPerBin: {},
          crewRole: CampaignPersonnelRole.VEHICLE_DRIVER,
          crewSize: 2,
        },
      },
    });
  roster().applyPilotPatches(
    new Map(
      ['ann', 'bo'].map((id) => [
        id,
        { primaryRole: CampaignPersonnelRole.VEHICLE_DRIVER },
      ]),
    ),
  );
  roster().assignPilot('tank', 'ann');

  render(<CrewAssignmentPanel pilotId="bo" />);
  expect(screen.getByText('Units With a Free Seat')).toBeInTheDocument();
  expect(screen.getByText('1 of 2 Seats Taken')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('assign-button-tank'));
  expect(roster().units[0]).toMatchObject({
    pilotId: 'ann',
    crewIds: ['bo'],
  });
  expect(screen.getByText('2 of 2 Seats Taken')).toBeInTheDocument();

  render(<UnitPilotPicker unitId="tank" />);
  expect(screen.getByTestId('unit-crew')).toHaveTextContent(/ann.*Driver.*bo/);
  useCampaignPersistenceStore.setState({ dirty: false });
  fireEvent.click(screen.getByRole('button', { name: 'Swap bo to Driver' }));
  expect(roster().units[0]).toMatchObject({ pilotId: 'bo', crewIds: ['ann'] });
  expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Swap ann to Driver' }));
  fireEvent.click(screen.getByRole('button', { name: 'Unassign ann' }));
  expect(roster().units[0]).toEqual(expect.objectContaining({ pilotId: 'bo' }));
  expect(roster().units[0]).not.toHaveProperty('crewIds');

  // Selling the vehicle leaves nobody assigned to it.
  assignCampaignPilot('tank', 'ann');
  expect(rosterWithoutUnit(roster(), 'tank')!.pilots).toEqual([
    expect.not.objectContaining({ assignedUnitId: 'tank' }),
    expect.not.objectContaining({ assignedUnitId: 'tank' }),
  ]);
});

it("offers an older 'Mech's seats as soon as its design is read", () => {
  addUnit('console');
  const limits = {
    unitId: 'console',
    maxArmorPerLocation: {},
    maxStructurePerLocation: {},
    maxAmmoPerBin: {},
    crewRole: CampaignPersonnelRole.PILOT,
  };
  campaignStore()
    .getState()
    .updateCampaign({ unitMaxStates: { console: limits } });
  roster().assignPilot('console', 'ann');
  render(<CrewAssignmentPanel pilotId="bo" />);
  expect(screen.queryByTestId('assign-button-console')).not.toBeInTheDocument();

  act(() => rememberSeats(limits, { mechCrew: 'COMMAND_CONSOLE' }));
  expect(screen.getByText('1 of 2 Seats Taken')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('assign-button-console'));
  expect(roster().units[0].crewIds).toEqual(['bo']);
  render(<UnitPilotPicker unitId="console" />);
  expect(screen.getByTestId('unit-crew')).toHaveTextContent(
    /ann.*Pilot.*bo.*Commander/,
  );
});

it("drops one person's refusal when the side panel shows the next", () => {
  addUnit('one');
  roster().applyPilotPatches(
    new Map([['ann', { status: CampaignPilotStatus.Wounded }]]),
  );
  const panel = (pilotId: string) => (
    <PersonnelSidePanel pilotId={pilotId} isOpen onClose={jest.fn()} />
  );
  const { rerender } = render(panel('ann'));
  fireEvent.click(screen.getByRole('tab', { name: 'Assignment' }));
  fireEvent.click(screen.getByTestId('assign-button-one'));
  expect(screen.getByRole('alert')).toHaveTextContent('ann cannot deploy.');

  rerender(panel('bo'));
  expect(screen.getByRole('tab', { name: 'Assignment' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(screen.queryByText('ann cannot deploy.')).not.toBeInTheDocument();
});

it('names the free seats of an older ’Mech once its design has been read', () => {
  addUnit('tripod');
  const limits = {
    unitId: 'tripod',
    maxArmorPerLocation: {},
    maxStructurePerLocation: { head: 4 },
    maxAmmoPerBin: {},
    crewRole: CampaignPersonnelRole.PILOT,
  };
  campaignStore()
    .getState()
    .updateCampaign({ unitMaxStates: { tripod: limits } });
  roster().assignPilot('tripod', 'ann');
  render(<UnitPilotPicker unitId="tripod" />);
  expect(screen.getByText('ann is assigned to Atlas tripod.')).toBeVisible();
  act(() => rememberSeats(limits, { mechCrew: 'TRIPOD' }));
  expect(screen.getByTestId('unit-crew')).toHaveTextContent(
    /Gunner\s*Empty: uses the pilot's skills/,
  );
});

it('takes pilots and gunners into a small craft one person flies', () => {
  const { VESSEL_PILOT, VESSEL_GUNNER } = CampaignPersonnelRole;
  addUnit('escort');
  const limits = {
    unitId: 'escort',
    maxArmorPerLocation: { NOSE: 5 },
    maxStructurePerLocation: {},
    maxAmmoPerBin: {},
    crewRole: VESSEL_PILOT,
  };
  campaignStore()
    .getState()
    .updateCampaign({ unitMaxStates: { escort: limits } });
  roster().applyPilotPatches(
    new Map([
      ['ann', { primaryRole: VESSEL_PILOT }],
      ['bo', { primaryRole: VESSEL_GUNNER }],
    ]),
  );
  // Nobody guns a craft that nobody flies.
  expect(assignCampaignPilot('escort', 'bo').reason).toBe(
    "bo's trade is Vessel Gunner. Atlas escort needs the trade Vessel Pilot.",
  );
  expect(assignCampaignPilot('escort', 'ann').applied).toBe(true);
  render(<UnitPilotPicker unitId="escort" />);
  // An older save, until the load has read the design.
  expect(screen.getByText('ann is assigned to Atlas escort.')).toBeVisible();
  act(() =>
    rememberSeats(limits, {
      vesselCrew: { pilots: 3, gunners: 1, crew: 0 },
    }),
  );
  expect(screen.getByText('1 of 4 Seats Taken')).toBeVisible();
  expect(screen.getByTestId('unit-crew')).toHaveTextContent(
    /ann\s*Pilot.*2 Pilot Seats\s*Empty: .*1 Gunner Seat\s*Empty: /,
  );
  fireEvent.click(screen.getByTestId('assign-pilot-bo'));
  expect(roster().units[0]).toMatchObject({ pilotId: 'ann', crewIds: ['bo'] });
  expect(screen.getByTestId('unit-crew')).toHaveTextContent(/bo\s*Gunner/);
  expect(screen.queryByText('1 Gunner Seat')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /^Swap/ }),
  ).not.toBeInTheDocument();
  // One sentence says it, though a MechWarrior is free.
  act(() =>
    roster().addPilot({
      ...roster().pilots[0]!,
      pilotId: 'cy',
      pilotName: 'cy',
      assignedUnitId: undefined,
      primaryRole: CampaignPersonnelRole.PILOT,
    }),
  );
  expect(screen.getByText(/No other Vessel Pilot is free/)).toBeVisible();
  expect(screen.queryByText(/of another trade/)).not.toBeInTheDocument();
  // The save's own limits stay as they were.
  expect(
    campaignStore().getState().campaign?.unitMaxStates?.escort,
  ).not.toHaveProperty('vesselCrew');
});
