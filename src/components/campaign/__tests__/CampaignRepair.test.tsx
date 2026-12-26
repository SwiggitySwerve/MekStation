/** What a player reads about a damaged campaign, and the way to the repair.
 * @spec docs/OWNER-DECISIONS.md#shared-history-and-repair
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import type { ICampaignRepairInfo } from '@/types/campaign/CampaignRepair';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import {
  noteCampaignBlocked,
  noteCampaignDamage,
  useCampaignDamageStore,
} from '@/stores/campaign/campaignRepair';

import { CampaignRepairNotice, DamagedCampaignPage } from '../CampaignRepair';

const mockPush = jest.fn();
jest.mock('next/router', () => ({ useRouter: () => ({ push: mockPush }) }));

const lost = {
  backTo: '3025-06-01T00:00:00.000Z',
  from: '3025-06-20T00:00:00.000Z',
  battleIds: ['b1'],
  recountedBattleIds: ['b2'],
  balanceChange: -5000,
  salvagePool: 125,
  transactions: 0,
  pilots: [],
  units: [],
  missions: [],
};
const broken: ICampaignRepairInfo = {
  damage: 'record',
  detail: 'The saved campaign is damaged and cannot be read.',
  name: 'Grey Wolves',
  save: {
    source: 'battle',
    version: 7,
    savedAt: '2026-12-24T18:00:00.000Z',
    date: '3025-06-01T00:00:00.000Z',
    lastBattle: {
      missionName: 'Garrison on Galatea',
      countedOn: '3025-05-20T00:00:00.000Z',
    },
    lost,
  },
  repaired: null,
};

const realFetch = global.fetch;
let info: ICampaignRepairInfo | null;
let posted: { ok: boolean; body: unknown };
const requests = () =>
  (global.fetch as jest.Mock).mock.calls.map(([url, init]) => [
    init?.method ?? 'GET',
    url,
    init?.body && JSON.parse(init.body),
  ]);
beforeEach(() => {
  mockPush.mockReset();
  useCampaignDamageStore.setState({ damaged: {} });
  info = broken;
  posted = { ok: true, body: { campaignId: 'new' } };
  global.fetch = jest.fn(async (_url, init) =>
    init?.method
      ? { ok: posted.ok, status: 200, json: async () => posted.body }
      : { ok: true, status: 200, json: async () => ({ repair: info }) },
  ) as unknown as typeof fetch;
});
afterEach(() => {
  global.fetch = realFetch;
});

const day = (date: string) => formatCampaignDate(`${date}T00:00:00.000Z`);
const show = (element: React.ReactElement) =>
  act(async () => {
    render(element);
  });
const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getAllByRole('button', { name }).at(-1)!);
  });

describe('a campaign that cannot be opened', () => {
  it('says what the last good save holds and what is lost', async () => {
    await show(<DamagedCampaignPage campaignId="c/1" />);
    expect(
      screen.getByRole('heading', { name: 'Grey Wolves' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/cannot be read/)).toHaveTextContent(
      /kept as it is and takes no changes/,
    );
    const save = screen.getByTestId('campaign-repair-save');
    expect(save).toHaveTextContent(`Campaign Day${day('3025-06-01')}`);
    expect(save).toHaveTextContent('Salvage Pool125');
    expect(save).toHaveTextContent(`Garrison on Galatea, ${day('3025-05-20')}`);
    const gone = screen.getByTestId('battle-correction-loss');
    expect(gone).toHaveTextContent(
      `${day('3025-06-20')} → ${day('3025-06-01')}`,
    );
    expect(gone).toHaveTextContent('Battles Counted Again1');
    expect(gone).toHaveTextContent('Later Battles That No Longer Count1');
    // Nobody can count them, so no zero is claimed.
    expect(gone).not.toHaveTextContent('Transactions');
    expect(screen.getByText(/need a new invitation/)).toBeInTheDocument();
  });

  it('repairs from the save it showed and opens the new campaign', async () => {
    await show(<DamagedCampaignPage campaignId="c/1" />);
    await press('Repair Campaign');
    expect(requests().at(-1)).toEqual([
      'POST',
      '/api/campaigns/c%2F1/repair',
      { source: 'battle', version: 7 },
    ]);
    expect(mockPush).toHaveBeenCalledWith('/gameplay/campaigns/new');
  });

  it('says why it was not repaired and stays', async () => {
    posted = { ok: false, body: { error: 'A co-op session is running.' } };
    await show(<DamagedCampaignPage campaignId="c" />);
    await press('Repair Campaign');
    expect(screen.getByRole('alert')).toHaveTextContent('session is running');
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('leads to the campaign an earlier repair made', async () => {
    info = {
      ...broken,
      repaired: { campaignId: 'old', name: 'Grey Wolves (Repaired)' },
    };
    await show(<DamagedCampaignPage campaignId="c" />);
    expect(
      screen.queryByRole('button', { name: 'Repair Campaign' }),
    ).not.toBeInTheDocument();
    await press('Open Repaired Campaign');
    expect(mockPush).toHaveBeenCalledWith('/gameplay/campaigns/old');
  });

  it('offers nothing without a good save, and deletes only when asked twice', async () => {
    info = { ...broken, save: null };
    await show(<DamagedCampaignPage campaignId="c" />);
    expect(screen.getByText(/cannot be repaired/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Repair Campaign' }),
    ).not.toBeInTheDocument();
    await press('Delete Damaged Campaign');
    expect(requests()).toHaveLength(1);
    await press('Delete Campaign');
    expect(requests().at(-1)?.slice(0, 2)).toEqual([
      'DELETE',
      '/api/campaigns/c',
    ]);
    expect(mockPush).toHaveBeenCalledWith('/gameplay/campaigns');
  });
});

describe('over a campaign that opens', () => {
  const damagedAnswer = {
    headers: new Headers({ 'X-Campaign-Damaged': 'history' }),
  };
  const history: ICampaignRepairInfo = {
    ...broken,
    damage: 'history',
    detail: 'Step 2 of the 4 in this campaign was changed.',
    save: { ...broken.save!, source: 'record' },
  };

  it('asks nothing and shows nothing while the campaign is sound', async () => {
    noteCampaignDamage('c', { headers: new Headers() });
    await show(<CampaignRepairNotice campaignId="c" />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(requests()).toEqual([]);
  });

  it('says it is read only and asks before the repair', async () => {
    info = history;
    noteCampaignDamage('c', damagedAnswer);
    await show(<CampaignRepairNotice campaignId="c" />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      /Read Only.*Step 2 of the 4.*New changes are not saved/,
    );
    await press('Repair Campaign');
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Salvage Pool125');
    expect(dialog).not.toHaveTextContent('Nothing of the campaign is lost');
    expect(within(dialog).queryByText('What Is Lost')).not.toBeInTheDocument();
    expect(requests()).toHaveLength(1);
    await press('Repair Campaign');
    expect(mockPush).toHaveBeenCalledWith('/gameplay/campaigns/new');
  });

  it('shows the recovered pool and unavailable designs before confirming', async () => {
    info = {
      ...history,
      save: {
        ...history.save!,
        lost: {
          ...lost,
          journalIncomplete: true,
          salvagePool: 0,
          designs: ['Locust'],
        },
      },
    };
    noteCampaignDamage('c', damagedAnswer);
    await show(<CampaignRepairNotice campaignId="c" />);
    await press('Repair Campaign');
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(/salvage pool will be 0/i);
    expect(dialog).toHaveTextContent(/pilots and contracts/i);
    expect(dialog).toHaveTextContent(/Locust/);
    expect(dialog).toHaveTextContent(/end the co-op session first/i);
  });

  it('comes up when a save is refused because of the damage', async () => {
    info = history;
    await show(<CampaignRepairNotice campaignId="c" />);
    await act(async () => noteCampaignBlocked('c'));
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('offers no repair for a campaign of a newer version', async () => {
    info = {
      ...history,
      damage: 'newer',
      detail: 'This campaign was saved by a newer version of MekStation.',
      save: null,
    };
    noteCampaignDamage('c', damagedAnswer);
    await show(<CampaignRepairNotice campaignId="c" />);
    expect(screen.getByRole('status')).toHaveTextContent(/newer version/);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
