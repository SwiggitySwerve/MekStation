/**
 * "Assign pilot" on a blocked unit: the link opens the personnel page, the
 * page seats a pilot in that unit, and the unit is no longer blocked.
 */
import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { selectUnitReadiness } from '@/lib/campaign/readiness/selectUnitReadiness';
import PersonnelPage from '@/pages/gameplay/campaigns/[id]/personnel';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

const mockQuery: Record<string, string> = {};
jest.mock('next/router', () => ({
  useRouter: () => ({ query: mockQuery, push: jest.fn(), replace: jest.fn() }),
}));
jest.mock('@/components/campaign/CampaignNavigation', () => ({
  CampaignNavigation: () => <nav />,
}));
jest.mock('@/components/campaign/coop', () => ({
  CampaignCoopRouteSurfaceConnected: () => null,
}));
jest.mock('@/components/shared/Toast', () => ({
  ...jest.requireActual<object>('@/components/shared/Toast'),
  useToast: () => ({ showToast: jest.fn() }),
}));

function pilot(
  pilotId: string,
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId,
    pilotName: `Pilot ${pilotId}`,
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
    ...overrides,
  };
}

const roster = () => useCampaignRosterStore.getState();
const campaign = (): ICampaign => campaignStore().getState().campaign!;
const readiness = (unitId: string) =>
  selectUnitReadiness({
    unit: roster().units.find((unit) => unit.unitId === unitId)!,
    pilots: roster().pilots,
    campaign: campaign(),
    baseCampaignHref: `/gameplay/campaigns/${campaign().id}`,
  });

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
  roster().reset();
  useCampaignPersistenceStore.getState().reset();
  campaignStore().getState().createCampaign('Seats', 'mercenary');
  roster().initRoster(campaign().id);
  const unit = (unitId: string, pilotId?: string) => ({
    unitId,
    unitRef: 'atlas-as7-d',
    unitName: `Atlas ${unitId}`,
    chassisVariant: 'AS7-D',
    readiness: 'Ready' as const,
    ...(pilotId === undefined ? {} : { pilotId }),
  });
  roster().addUnit(unit('empty'));
  roster().addUnit(unit('taken', 'seated'));
  roster().addPilot(pilot('free'));
  roster().addPilot(pilot('seated', { assignedUnitId: 'taken' }));
  roster().addPilot(pilot('hurt', { status: CampaignPilotStatus.Wounded }));
  for (const key of Object.keys(mockQuery)) delete mockQuery[key];
  mockQuery.id = campaign().id;
});

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

function openLink(unitId: string): void {
  const href = readiness(unitId).reasons.find(
    (reason) => reason.code === 'pilot_unassigned',
  )?.actionHref;
  new URL(href!, 'http://localhost').searchParams.forEach((value, key) => {
    mockQuery[key] = value;
  });
  render(<PersonnelPage />);
}

it('seats a free pilot from the blocked unit and unblocks it', async () => {
  expect(readiness('empty').status).toBe('blocked');
  openLink('empty');
  const picker = screen.getByTestId('unit-pilot-picker');
  expect(picker).toHaveTextContent('Atlas empty');
  expect(picker).toHaveTextContent('Pilot free');
  expect(picker).not.toHaveTextContent('Pilot seated');
  expect(picker).not.toHaveTextContent('Pilot hurt');

  await userEvent.click(
    screen.getByRole('button', { name: 'Assign Pilot free' }),
  );

  expect(readiness('empty').status).toBe('eligible');
  expect(roster().pilots.find((p) => p.pilotId === 'free')).toMatchObject({
    assignedUnitId: 'empty',
  });
  expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
  await waitFor(() =>
    expect(picker).toHaveTextContent('Pilot free is assigned to Atlas empty'),
  );
});

it('offers the survivor of a destroyed unit to a unit without a pilot', async () => {
  roster().addUnit({
    unitId: 'wreck',
    unitRef: 'atlas-as7-d',
    unitName: 'Atlas wreck',
    chassisVariant: 'AS7-D',
    readiness: 'Destroyed',
    pilotId: 'survivor',
  });
  roster().addPilot(pilot('survivor', { assignedUnitId: 'wreck' }));
  openLink('empty');
  expect(screen.getByTestId('unit-pilot-picker')).toHaveTextContent(
    'Atlas wreck Destroyed',
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Assign Pilot survivor' }),
  );
  expect(readiness('empty').status).toBe('eligible');
  expect(
    roster().units.find((unit) => unit.unitId === 'wreck')?.pilotId,
  ).toBeUndefined();
});

it('lists this campaign’s units on the assignment tab and moves a pilot', async () => {
  render(<PersonnelPage />);
  await userEvent.click(screen.getByTestId('pilot-row-seated'));
  await userEvent.click(screen.getByRole('tab', { name: 'Assignment' }));
  expect(screen.getByTestId('current-assignment-unit')).toHaveTextContent(
    'Atlas taken',
  );
  await userEvent.click(screen.getByTestId('unassign-button'));
  expect(readiness('taken').status).toBe('blocked');
  expect(
    roster().pilots.find((p) => p.pilotId === 'seated')?.assignedUnitId,
  ).toBeUndefined();

  await userEvent.click(screen.getByTestId('assign-button-empty'));
  expect(readiness('empty').status).toBe('eligible');
  expect(readiness('taken').status).toBe('blocked');
});
