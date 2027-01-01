import { fireEvent, render, screen } from '@testing-library/react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { WaitingContractStart } from '@/components/campaign/ContractStart';
import { stagedContract } from '@/lib/campaign/contracts/__tests__/contractCompletion.fixtures';
import { MissionCard } from '@/pages/gameplay/campaigns/[id]/missions';
import { createCampaign } from '@/types/campaign/Campaign';
import { MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';

let mockRunning: { href: string; encounterId: string }[] = [];
let mockIncomplete = false;
const mockRetry = jest.fn();
jest.mock('@/pages-modules/gameplay/games/useUnfinishedBattles', () => ({
  useUnfinishedBattles: () => ({
    battles: mockRunning,
    incomplete: mockIncomplete,
    retry: mockRetry,
  }),
}));
afterEach(() => {
  mockRunning = [];
  mockIncomplete = false;
  mockRetry.mockClear();
});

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

  it('says that a battle nobody offered is an extra one', () => {
    const mission = { ...makeContract(MissionStatus.ACTIVE), battles: [] };
    render(<MissionCard campaignId="campaign-one" mission={mission} next />);
    expect(
      screen.getByRole('link', { name: 'Launch Extra Battle' }),
    ).toBeVisible();
    expect(screen.getByText(/^No battle is offered now\./)).toBeVisible();
  });

  it('continues an extra battle that is running', () => {
    mockRunning = [{ href: '/gameplay/games/extra', encounterId: 'enc' }];
    const mission = { ...makeContract(MissionStatus.ACTIVE), battles: [] };
    render(<MissionCard campaignId="campaign-one" mission={mission} next />);
    expect(
      screen.getByRole('link', { name: 'Continue Battle' }),
    ).toHaveAttribute('href', '/gameplay/games/extra');
    expect(screen.queryByText(/No battle is offered/)).toBeNull();
  });

  it('starts no other extra battle while it cannot tell whether one runs', () => {
    mockIncomplete = true;
    const mission = {
      ...makeContract(MissionStatus.ACTIVE),
      battles: [],
      scenarioIds: ['enc'],
    };
    render(<MissionCard campaignId="campaign-one" mission={mission} next />);
    expect(screen.queryByRole('link', { name: /Launch/ })).toBeNull();
    expect(screen.queryByText(/No battle is offered/)).toBeNull();
    expect(screen.getByText(/could not check/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(mockRetry).toHaveBeenCalledTimes(1);
  });

  it('launches nothing while it cannot tell whether a shared battle runs', () => {
    const retry = jest.fn();
    render(
      <MissionCard
        campaignId="campaign-one"
        mission={makeContract(MissionStatus.ACTIVE)}
        onRetryBattles={retry}
      />,
    );
    expect(screen.queryByRole('link', { name: 'Launch' })).toBeNull();
    expect(screen.getByText(/could not check/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(retry).toHaveBeenCalledTimes(1);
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

describe('MissionCard of a contract the company has not reached', () => {
  const campaign = {
    ...createCampaign('Gray Dawn', 'mercenary'),
    currentDate: new Date('3025-01-01T00:00:00.000Z'),
    currentSystemId: 'terra',
  };
  const contract = {
    ...stagedContract(),
    systemId: 'Dieron',
    lifecycleRulesVersion: 3,
    startDate: '3025-01-19T00:00:00.000Z',
  };
  const card = (changes: Partial<ICampaign> = {}) =>
    render(
      <MissionCard
        campaignId={campaign.id}
        campaign={{ ...campaign, ...changes }}
        mission={contract}
      />,
    );

  it('says when it starts and how far it is, and offers no battle', async () => {
    card();
    expect(screen.getByText('Not Started')).toBeInTheDocument();
    expect(
      await screen.findByText(/^Dieron is 18 days of travel away/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Until then there are no battles and no pay\.$/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Open the Star Map' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Launch' })).toBeNull();
    expect(screen.getByRole('button', { name: 'End Contract' })).toBeEnabled();
  });

  it('can be fought from its first day', () => {
    card({ currentDate: new Date(contract.startDate) });
    expect(screen.queryByText('Not Started')).toBeNull();
    expect(screen.getByRole('link', { name: 'Launch' })).toBeInTheDocument();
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

describe('a contract saved as Adhara, in 3045', () => {
  const campaign = {
    ...createCampaign('Gray Dawn', 'mercenary'),
    currentDate: new Date('3045-03-01T00:00:00.000Z'),
  };
  const contract = {
    ...makeContract(MissionStatus.ACTIVE),
    systemId: 'Adhara',
    startDate: '3045-04-01T00:00:00.000Z',
  };
  const slow = { timeout: 20_000 };

  it('names the world as the map does that day on its card', async () => {
    render(
      <MissionCard
        campaignId={campaign.id}
        campaign={campaign}
        mission={contract}
      />,
    );
    expect(await screen.findByText('Trip', {}, slow)).toBeVisible();
    expect(screen.queryByText('Adhara')).toBeNull();
  });

  it('names it where the card says how far the company is', async () => {
    render(
      <WaitingContractStart
        campaign={{ ...campaign, currentSystemId: 'adhara-trip-3040' }}
        contract={contract}
      />,
    );
    expect(
      await screen.findByText('Your company is at Trip.', {}, slow),
    ).toBeVisible();
  });
});
