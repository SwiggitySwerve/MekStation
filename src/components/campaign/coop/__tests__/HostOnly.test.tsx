import { act, render, screen } from '@testing-library/react';

import { CampaignHeaderContent } from '@/pages-modules/gameplay/campaigns/dashboard/CampaignDashboardPage.sections';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import {
  createGuestCoopSession,
  createHostCoopSession,
  type ICoopSession,
} from '@/types/campaign/CoopSession';

/** The dashboard's day buttons, seen by somebody with this session. */
function showDayButtons(coopSession: ICoopSession | undefined): void {
  const store = useCampaignStore();
  store.getState().createCampaign('Shared', 'mercenary');
  const { campaign } = store.getState();
  if (!campaign) throw new Error('no campaign');
  act(() => store.setState({ campaign: { ...campaign, coopSession } }));
  render(
    <CampaignHeaderContent
      currentDate={campaign.currentDate}
      onAdvanceDay={jest.fn()}
      onAdvanceWeek={jest.fn()}
      onAdvanceMonth={jest.fn()}
    />,
  );
}

it('tells a guest who can advance the day instead of showing buttons', () => {
  showDayButtons(createGuestCoopSession('match-1', 'ROOM42'));
  expect(
    screen.getByText('Only the host can advance the day.'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button')).toBeNull();
});

it.each([
  ['the host', createHostCoopSession('ROOM42', 'match-1')],
  ['a campaign played alone', undefined],
])('keeps the buttons for %s', (_who, session) => {
  showDayButtons(session);
  expect(screen.getAllByRole('button')).toHaveLength(3);
  expect(screen.queryByTestId('host-only')).toBeNull();
});
