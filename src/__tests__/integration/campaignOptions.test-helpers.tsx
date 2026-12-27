import { fireEvent, screen } from '@testing-library/react';
import { useStore } from 'zustand';

import { CampaignOptionsPanel } from '@/components/campaign/command/CampaignOptionsPanel';
import { changeCampaignOption } from '@/stores/campaign/campaignOptionActions';
import { useCampaignStore as campaignStore } from '@/stores/campaign/useCampaignStore';

export function Page(): React.ReactElement {
  const campaign = useStore(campaignStore(), (state) => state.campaign);
  return (
    <CampaignOptionsPanel
      campaign={campaign!}
      onChange={(key, value) => changeCampaignOption(key, value)}
    />
  );
}

/** A section has nothing on the page until it is opened. */
export const open = (...titles: string[]) => {
  // Found once: a search by label is slow in jsdom on a full page.
  const jump = screen.getByLabelText('Go To Section');
  for (const title of titles)
    fireEvent.change(jump, { target: { value: title } });
};
