import { render, screen } from '@testing-library/react';

import { MissionCard } from '@/pages/gameplay/campaigns/[id]/missions';
import { MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';

function makeContract(status: MissionStatus) {
  return createContract({
    id: `mission-${status}`,
    name: `${status} Contract`,
    employerId: 'davion',
    targetId: 'liao',
    status,
  });
}

describe('MissionCard launch affordance', () => {
  it('renders a launch link for active missions', () => {
    render(
      <MissionCard
        campaignId="campaign-one"
        mission={makeContract(MissionStatus.ACTIVE)}
      />,
    );

    expect(screen.getByRole('link', { name: 'Launch' })).toHaveAttribute(
      'href',
      '/gameplay/campaigns/campaign-one/missions/mission-Active/launch',
    );
  });

  it.each([true, false])(
    'ends a contract only without a running battle (running: %s)',
    (battleOpen) => {
      render(
        <MissionCard
          campaignId="campaign-one"
          mission={makeContract(MissionStatus.ACTIVE)}
          battleOpen={battleOpen}
        />,
      );
      const end = screen.getByRole('button', { name: 'End Contract' });
      const reason = screen.queryByText(/Finish the battle first/);
      if (battleOpen) {
        expect(end).toBeDisabled();
        expect(reason).toBeInTheDocument();
      } else {
        expect(end).toBeEnabled();
        expect(reason).not.toBeInTheDocument();
      }
    },
  );

  it('hides the launch link for non-launchable missions', () => {
    render(
      <MissionCard
        campaignId="campaign-one"
        mission={makeContract(MissionStatus.SUCCESS)}
      />,
    );

    expect(
      screen.queryByRole('link', { name: 'Launch' }),
    ).not.toBeInTheDocument();
  });
});

describe('MissionCard salvage share', () => {
  it('shows what the salvage engine will use, not the rolled terms', () => {
    const mission = {
      ...makeContract(MissionStatus.ACTIVE),
      salvagePercent: 35,
    };
    render(<MissionCard campaignId="campaign-one" mission={mission} />);

    expect(screen.getByText('Salvage Rights').parentElement).toHaveTextContent(
      'Salvage Rights35%',
    );
  });
});
