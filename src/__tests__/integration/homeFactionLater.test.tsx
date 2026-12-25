/** A House or Clan campaign made without a faction names one on Options. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { homeFaction } from '@/lib/campaign/homeFaction';
import CampaignOptionsPage from '@/pages/gameplay/campaigns/[id]/options';
import { setHomeFaction } from '@/stores/campaign/campaignOptionActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignType } from '@/types/campaign/CampaignType';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';

jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { id: campaignStore().getState().campaign?.id },
    isReady: true,
    push: jest.fn(),
    replace: jest.fn(),
    pathname: '/gameplay/campaigns/[id]/options',
    asPath: '/gameplay/campaigns/x/options',
    events: { on: jest.fn(), off: jest.fn() },
  }),
}));

const live = () => campaignStore().getState().campaign!;

function start(campaignType: CampaignType): void {
  campaignStore().getState().createCampaign('Later', campaignType);
  campaignStore().getState().updateCampaign({ campaignType });
}

beforeEach(() => {
  window.localStorage.clear();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});
afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

it('names the House once, and the panel is gone afterwards', async () => {
  start(CampaignType.HOUSE_COMMAND);
  render(<CampaignOptionsPage />);
  const davion = await screen.findByRole('option', { name: /^Davion/ });
  fireEvent.change(screen.getByLabelText('Faction'), {
    target: { value: (davion as HTMLOptionElement).value },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Set Faction' }));
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Set Faction' })).toBeNull(),
  );
  expect(homeFaction(live())).toBe((davion as HTMLOptionElement).value);
  expect(await setHomeFaction('Liao')).toEqual({
    applied: false,
    reason: 'This campaign already serves a faction.',
  });
});

const wrong = {
  applied: false,
  reason: 'This campaign cannot serve that faction.',
};

it('refuses a Clan for a House, and a guest', async () => {
  start(CampaignType.HOUSE_COMMAND);
  expect(await setHomeFaction('Clan Wolf')).toEqual(wrong);
  expect(await setHomeFaction('mercenary')).toEqual(wrong);
  campaignStore()
    .getState()
    .updateCampaign({ coopSession: createGuestCoopSession('s', 'ROOM') });
  expect(await setHomeFaction('Davion')).toEqual({
    applied: false,
    reason: 'Only the host can change the options.',
  });
});

it('offers a mercenary company no faction', async () => {
  start(CampaignType.MERCENARY);
  expect(await setHomeFaction('Davion')).toEqual(wrong);
  render(<CampaignOptionsPage />);
  expect(screen.queryByText('Name Your Faction')).toBeNull();
});
