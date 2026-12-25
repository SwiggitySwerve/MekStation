/** The Personnel page lists ages and can be narrowed to one status. */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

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
jest.mock('@/components/campaign/personnel/PersonnelSidePanel', () => ({
  PersonnelSidePanel: ({ pilotId }: { pilotId: string }) => (
    <aside>Panel of {pilotId}</aside>
  ),
}));

const roster = () => useCampaignRosterStore.getState();

function addPerson(
  pilotId: string,
  overrides: Partial<ICampaignRosterEntry> = {},
) {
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
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    hireDate: new Date('3025-01-01T00:00:00Z'),
    ...overrides,
  });
}

const row = (id: string) => screen.queryByTestId(`pilot-row-${id}`);
const filters = () => screen.queryByRole('tablist', { name: 'Status' });
const filter = (name: string) =>
  screen.getByRole('tab', { name: new RegExp(`^${name}`) });

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
  roster().reset();
  useCampaignPersistenceStore.getState().reset();
  campaignStore().getState().createCampaign('Ranks', 'mercenary');
  roster().initRoster(campaignStore().getState().campaign!.id);
  mockQuery.id = campaignStore().getState().campaign!.id;
});

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

it('narrows the list to one status and closes a panel it hides', async () => {
  const year = new Date(
    campaignStore().getState().campaign!.currentDate,
  ).getUTCFullYear();
  addPerson('Ann', { birthDate: `${year - 35}-01-01` });
  addPerson('Bo', {
    primaryRole: CampaignPersonnelRole.DOCTOR,
    secondaryRole: CampaignPersonnelRole.SOLDIER,
  });
  addPerson('Cy', { status: CampaignPilotStatus.MIA });
  addPerson('Dee', { status: CampaignPilotStatus.KIA });
  render(<PersonnelPage />);

  expect(row('Ann')).toHaveTextContent('Age 35');
  expect(row('Bo')).not.toHaveTextContent('Age');
  expect(row('Ann')).toHaveTextContent('Pilot');
  expect(row('Bo')).toHaveTextContent('Doctor · Soldier');
  expect(
    Array.from(filters()!.querySelectorAll('button'), (b) => b.textContent),
  ).toEqual(['All4', 'Active2', 'Missing1', 'Killed1']);

  await userEvent.click(row('Ann')!);
  await userEvent.click(filter('Active'));
  expect(filter('Active')).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('Panel of Ann')).toBeVisible();
  expect(row('Cy')).not.toBeInTheDocument();

  await userEvent.click(filter('Missing'));
  expect(row('Cy')).toBeInTheDocument();
  expect(row('Ann')).not.toBeInTheDocument();
  expect(screen.queryByText('Panel of Ann')).not.toBeInTheDocument();
});

it('has no filter while everybody has the same status', () => {
  addPerson('Ann');
  addPerson('Bo');
  render(<PersonnelPage />);
  expect(row('Bo')).toBeInTheDocument();
  expect(filters()).not.toBeInTheDocument();
});

it('shows who is tired, only while the campaign has fatigue on', () => {
  addPerson('Ann', { fatigue: 9 });
  addPerson('Bo', { fatigue: 2 });
  const { unmount } = render(<PersonnelPage />);
  expect(row('Ann')).not.toHaveTextContent('Fatigued');
  unmount();

  const campaign = campaignStore().getState().campaign!;
  campaignStore()
    .getState()
    .updateCampaign({
      options: { ...campaign.options, ...{ useFatigue: true } },
    });
  render(<PersonnelPage />);
  expect(row('Ann')).toHaveTextContent('Fatigued');
  expect(row('Bo')).not.toHaveTextContent(/Tired|Fatigue/);
});

it('opens the person a link names, until they are closed', () => {
  addPerson('ann');
  addPerson('ben');
  mockQuery.pilot = 'ben';
  render(<PersonnelPage />);
  delete mockQuery.pilot;
  expect(screen.getByText('Panel of ben')).toBeVisible();
});

it('marks a bondsman', () => {
  addPerson('ann');
  addPerson('bondsman-ben', { isBondsman: true });
  render(<PersonnelPage />);
  expect(row('bondsman-ben')).toHaveTextContent('Bondsman');
  expect(row('ann')).not.toHaveTextContent('Bondsman');
});
