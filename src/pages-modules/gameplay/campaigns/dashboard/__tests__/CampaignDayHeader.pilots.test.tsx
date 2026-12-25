/**
 * Days that need the pilots do not pass without them unless the player says so.
 * Real page header, real store and real day step; only the pilot list fails.
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { DayHeader } from './CampaignDayHeader.test-support';

const START = new Date('3025-01-02T00:00:00.000Z');
const { loadPilots } = usePilotStore.getState();
let reachable: boolean;

const today = () =>
  campaignStore().getState().campaign!.currentDate.toISOString().slice(0, 10);
const press = (name: string) =>
  userEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
  campaignStore()
    .getState()
    .createCampaign('Gray Dawn', 'mercenary', { startingFunds: 5_000_000 });
  const campaign = campaignStore().getState().campaign!;
  campaignStore()
    .getState()
    .switchCampaign({
      ...campaign,
      currentDate: START,
    });
  const roster = useCampaignRosterStore.getState();
  roster.reset();
  roster.initRoster(campaign.id);
  roster.addPilot({
    pilotId: 'pilot-mira',
    pilotName: 'Mira Holt',
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    hireDate: START,
  });
  reachable = false;
  usePilotStore.setState({
    pilots: [],
    vaultLoaded: false,
    error: null,
    loadPilots: async () => {
      await Promise.resolve();
      usePilotStore.setState(
        reachable
          ? { vaultLoaded: true, error: null }
          : { error: 'MekStation did not answer' },
      );
    },
  });
  render(<DayHeader />);
});

afterEach(() => {
  act(() => {
    resetCampaignStore();
    useCampaignRosterStore.getState().reset();
    usePilotStore.setState({
      pilots: [],
      vaultLoaded: false,
      error: null,
      loadPilots,
    });
  });
});

it.each([
  ['Advance Day', '3025-01-03'],
  ['Advance Week', '3025-01-09'],
])(
  '%s passes no day without the pilots, then all once they load',
  async (button, end) => {
    await press(button);
    expect(await screen.findByTestId('day-lacks-pilots')).toHaveTextContent(
      'No day has passed.',
    );
    expect(today()).toBe('3025-01-02');

    // Still away: asked again, still nothing passes.
    await press('Try Again');
    expect(await screen.findByTestId('day-lacks-pilots')).toBeVisible();
    expect(today()).toBe('3025-01-02');

    reachable = true;
    await press('Try Again');
    expect(screen.queryByTestId('day-lacks-pilots')).toBeNull();
    expect(today()).toBe(end);
  },
);

it('goes on without the records only when the player chooses it', async () => {
  await press('Advance Day');
  await screen.findByTestId('day-lacks-pilots');
  await press('Cancel');
  expect(screen.queryByTestId('day-lacks-pilots')).toBeNull();
  expect(today()).toBe('3025-01-02');

  await press('Advance Day');
  await screen.findByTestId('day-lacks-pilots');
  await press('Advance Without Pilot Records');
  expect(screen.queryByTestId('day-lacks-pilots')).toBeNull();
  expect(today()).toBe('3025-01-03');
  expect(usePilotStore.getState().vaultLoaded).toBe(false);
});
