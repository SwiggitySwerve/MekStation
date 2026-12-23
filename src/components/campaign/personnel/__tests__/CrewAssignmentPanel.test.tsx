/** The Assignment tab over the live campaign roster. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { CrewAssignmentPanel } from '../CrewAssignmentPanel';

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
