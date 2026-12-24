/** The House or Clan of a campaign, from the wizard and set later. */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

jest.mock('next/router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    query: {},
    pathname: '/gameplay/campaigns/create',
  }),
}));

jest.mock('@/components/shared/Toast', () => ({
  ...jest.requireActual('@/components/shared/Toast'),
  useToast: () => ({ showToast: jest.fn() }),
}));

import CreateCampaignPage from '@/pages-modules/gameplay/campaigns/create/CreateCampaignPage';
import { changeCampaignFaction } from '@/stores/campaign/campaignOptionActions';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { clientSafeStorage } from '@/stores/utils/clientSafeStorage';
import { CampaignType } from '@/types/campaign/CampaignType';

function resetWorld(): void {
  resetCampaignStore();
  clientSafeStorage.removeItem('campaign-store');
}

const next = () => fireEvent.click(screen.getByTestId('wizard-next-btn'));
const choose = (type: string) =>
  fireEvent.click(screen.getByRole('button', { name: new RegExp(type) }));

describe('campaign faction', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it('offers a House or Clan for their types and saves the choice', async () => {
    render(<CreateCampaignPage />);
    fireEvent.change(screen.getByTestId('campaign-name-input'), {
      target: { value: 'Faction Co.' },
    });
    next();
    expect(screen.queryByTestId('campaign-faction-select')).toBeNull();
    choose('Clan Touman');
    expect(screen.getByTestId('campaign-faction-select')).toHaveValue('Wolf');
    choose('House Command');
    const select = screen.getByTestId('campaign-faction-select');
    expect(select).toHaveValue('Davion');
    fireEvent.change(select, { target: { value: 'Steiner' } });
    next();
    next();
    next();
    expect(screen.getByText('House Steiner')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByTestId('wizard-submit-btn'));
    });
    expect(useCampaignStore().getState().getCampaign()).toMatchObject({
      factionId: 'Steiner',
      campaignType: CampaignType.HOUSE_COMMAND,
    });
  });

  it('keeps the kind of force of an older save that named it as its faction', () => {
    useCampaignStore().getState().createCampaign('Old Co.', 'clan');
    expect(changeCampaignFaction('Wolf').applied).toBe(true);
    expect(useCampaignStore().getState().getCampaign()).toMatchObject({
      factionId: 'Wolf',
      campaignType: CampaignType.CLAN,
    });
  });
});
