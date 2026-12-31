import { act, render, screen } from '@testing-library/react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { useCampaignDamageStore } from '@/stores/campaign/campaignRepair';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';

import { CampaignDashboard } from '../CampaignDashboard';

jest.mock('@/lib/campaign/hooks/useCampaignActivityFeed', () => ({
  useCampaignActivityFeed: () => ({
    source: 'authoritative',
    status: 'ready',
    entries: [],
    viewerSeat: 'player',
  }),
}));

const WAITING = 'Waiting for the host to choose a contract.';

function showDashboard(mode: 'guest' | undefined, damaged: boolean): void {
  const campaign = createCampaign('Lancers', 'mercenary');
  act(() => {
    useCampaignStore().setState({
      campaign: {
        ...campaign,
        ...(mode && { coopSession: { mode, hostMatchId: 'm', roomCode: 'r' } }),
      } as ICampaign,
    });
    useCampaignDamageStore.setState({ damaged: { [campaign.id]: damaged } });
  });
  render(<CampaignDashboard readOnly />);
}

afterEach(() => {
  act(() => {
    resetCampaignStore();
    useCampaignDamageStore.setState({ damaged: {} });
  });
});

it('waits for the host in the campaign of a guest', () => {
  showDashboard('guest', false);
  expect(screen.getByRole('heading', { name: WAITING })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Active Contract' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Browse Contracts' })).toBeVisible();
  expect(screen.queryByText('View Only')).toBeNull();
});

// Nobody can choose a contract before the repair, so waiting would be wrong.
it.each([undefined, 'guest'] as const)(
  'marks a damaged campaign view only (session: %s)',
  (mode) => {
    showDashboard(mode, true);
    expect(screen.getByText('View Only')).toBeVisible();
    expect(screen.queryByText(WAITING)).toBeNull();
  },
);
