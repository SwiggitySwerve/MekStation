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

import { CampaignDeletionNotice } from '../CampaignDeletionNotice';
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
  it('keeps the explanation when a pilot’s experience cannot be separated', async () => {
    info = {
      ...broken,
      save: null,
      detail: 'A pilot’s experience cannot be separated safely.',
    };
    await show(<DamagedCampaignPage campaignId="c" />);
    expect(screen.getByTestId('campaign-repair-notice')).toHaveTextContent(
      info.detail,
    );
    expect(screen.getByTestId('campaign-repair-notice')).not.toHaveTextContent(
      /no usable save was found/i,
    );
    expect(screen.queryByRole('button', { name: 'Review Repair' })).toBeNull();
  });

  it.each(['GET', 'POST', 'DELETE'])(
    'ignores a late %s after opening another campaign',
    async (method) => {
      let finish!: (reply: Partial<Response>) => void;
      const delayed = new Promise<Partial<Response>>((resolve) => {
        finish = resolve;
      });
      const wait = () =>
        (global.fetch as jest.Mock).mockImplementationOnce(() => delayed);
      if (method === 'GET') wait();
      const ui = render(<DamagedCampaignPage campaignId="a" />);
      if (method !== 'GET') {
        await screen.findByText('Review Repair');
        if (method === 'POST') await press('Review Repair');
        else {
          await press('Manage Original');
          fireEvent.click(
            screen.getByRole('button', { name: 'Delete Original' }),
          );
        }
        wait();
        await press(
          method === 'POST' ? 'Create Repaired Copy' : 'Delete Original',
        );
      }
      expect(requests().at(-1)?.[0]).toEqual(method);
      info = { ...broken, name: 'Second Company' };
      ui.rerender(<DamagedCampaignPage campaignId="b" />);
      await screen.findByText('Second Company');
      await act(async () =>
        finish({
          ok: true,
          status: 200,
          json: async () =>
            method === 'GET' ? { repair: broken } : { campaignId: 'copy-a' },
        }),
      );
      expect(screen.getByText('Second Company')).toBeVisible();
      expect(mockPush).not.toHaveBeenCalled();
    },
  );

  it('explains the wait without diagnosing the campaign before the answer', () => {
    (global.fetch as jest.Mock).mockImplementationOnce(
      () => new Promise(() => {}),
    );
    render(<DamagedCampaignPage campaignId="c" />);
    expect(screen.getByRole('status')).toHaveTextContent(
      /checking for a usable save/i,
    );
    expect(screen.queryByText(/damaged/i)).toBeNull();
    expect(
      screen.getByRole('heading', { name: 'Campaign Recovery' }),
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Back to Campaigns' }),
    ).toHaveAttribute('href', '/gameplay/campaigns');
  });

  it('leads Snow Owls to an update, never to deletion or repair', async () => {
    info = {
      ...broken,
      name: 'Snow Owls',
      damage: 'newer',
      save: null,
      detail: 'A newer version saved this campaign.',
    };
    await show(<DamagedCampaignPage campaignId="c" />);
    const page = screen.getByTestId('damaged-campaign');
    expect(page).toHaveTextContent(/Snow Owls.*Read Only.*Update Required/);
    expect(page).not.toHaveTextContent(/damaged|repair|delete/i);
    expect(
      screen.queryByRole('button', { name: 'Manage Original' }),
    ).toBeNull();
    await press('Update Help');
    expect(screen.getByRole('dialog')).toHaveTextContent(/Check for Updates/);
    expect(screen.getByRole('dialog')).toHaveTextContent(
      /desktop.*Help → Check for Updates.*reopen/i,
    );
    await press('Close');
    expect(requests()).toHaveLength(1);
  });

  it('reports an unchanged backup without presenting zeroes as losses', async () => {
    info = {
      ...broken,
      save: {
        ...broken.save!,
        source: 'backup',
        lost: {
          ...lost,
          from: lost.backTo,
          balanceChange: 0,
          battleIds: [],
          recountedBattleIds: [],
        },
      },
    };
    await show(<DamagedCampaignPage campaignId="c" />);
    await press('Review Repair');
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(/same campaign day and balance/i);
    expect(dialog).toHaveTextContent(/no later battles/i);
    expect(dialog).toHaveTextContent(/pilots, units and missions/i);
    expect(dialog).toHaveTextContent(/backup.*before.*shared log/i);
    expect(dialog).not.toHaveTextContent(/→|Pending Battles/);
  });

  it('checks for an existing copy after losing a POST reply and never posts twice', async () => {
    await show(<DamagedCampaignPage campaignId="c" />);
    await press('Review Repair');
    info = { ...broken, repaired: { campaignId: 'copy', name: 'Known Copy' } };
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    await press('Create Repaired Copy');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText(/Known Copy/)).toBeVisible();
    await press('Open Repaired Campaign');
    expect(requests().map(([method]) => method)).toEqual([
      'GET',
      'POST',
      'GET',
    ]);
    expect(mockPush).toHaveBeenCalledWith('/gameplay/campaigns/copy');
  });

  it('requires a fresh check if neither the POST nor its follow-up answered', async () => {
    await show(<DamagedCampaignPage campaignId="c" />);
    await press('Review Repair');
    (global.fetch as jest.Mock)
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'));
    await press('Create Repaired Copy');
    expect(screen.getByRole('alert')).toHaveTextContent(/could not confirm/i);
    expect(screen.queryByRole('button', { name: 'Retry Repair' })).toBeNull();
    await press('Check Again');
    expect(requests().map(([method]) => method)).toEqual([
      'GET',
      'POST',
      'GET',
      'GET',
    ]);
    expect(screen.getByRole('button', { name: 'Review Repair' })).toBeEnabled();
  });

  it('retries a dropped response against the newly reviewed save', async () => {
    await show(<DamagedCampaignPage campaignId="c" />);
    await press('Review Repair');
    info = { ...broken, save: { ...broken.save!, version: 8 } };
    posted = { ok: true, body: {} };
    await press('Create Repaired Copy');
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      /no copy was identified/i,
    );
    expect(screen.getByRole('alert')).not.toHaveTextContent(
      /could not confirm/i,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/save changed/i);
    const retry = screen.getByRole('dialog', { name: 'Copy Not Confirmed' });
    expect(retry).toHaveTextContent(/checked.*no copy/i);
    expect(retry).not.toHaveTextContent(/will open/);
    posted = { ok: true, body: { campaignId: 'new' } };
    await press('Retry Repair');
    expect(requests().at(-1)?.[2]).toEqual({ source: 'battle', version: 8 });
  });

  it('says what the last good save holds and what is lost', async () => {
    await show(<DamagedCampaignPage campaignId="c/1" />);
    expect(
      screen.getByRole('heading', { name: 'Grey Wolves' }),
    ).toBeInTheDocument();
    const notice = screen.getByTestId('damaged-campaign');
    expect(notice).toHaveTextContent(/Read Only/);
    expect(notice).toHaveTextContent(/cannot be read/);
    expect(notice).toHaveTextContent(day('3025-06-01'));
    expect(notice).toHaveTextContent(/playable copy/i);
    expect(notice).toHaveTextContent(
      /pre-battle save.*19 campaign days earlier/i,
    );
    expect(
      screen.queryByRole('button', { name: 'Create Repaired Copy' }),
    ).toBeNull();
    await press('Review Repair');
    expect(screen.getByRole('dialog')).toHaveTextContent(
      /original stays unchanged/i,
    );
    const save = screen.getByTestId('campaign-repair-save');
    expect(save).toHaveTextContent(`Campaign Day${day('3025-06-01')}`);
    expect(save).toHaveTextContent('Salvage Pool125');
    expect(save).toHaveTextContent(`Garrison on Galatea, ${day('3025-05-20')}`);
    const gone = screen.getByTestId('battle-correction-loss');
    expect(gone).toHaveTextContent(
      `${day('3025-06-20')} → ${day('3025-06-01')}`,
    );
    expect(save).toHaveTextContent('Last Battle Counted');
    expect(gone).toHaveTextContent(/1 later battle excluded/i);
    expect(gone).toHaveTextContent(/1 other result pending/i);
    expect(gone).not.toHaveTextContent(/b1|b2|Garrison/);
    expect(gone).toHaveTextContent('Balance Change');
    expect(gone).toHaveTextContent('19 days');
    expect(screen.getByRole('dialog')).toHaveTextContent(/advance a day/i);
    expect(gone).toHaveTextContent('damage, salvage and pay');
    // Nobody can count them, so no zero is claimed.
    expect(gone).not.toHaveTextContent('Transactions');
    expect(screen.getByText(/new invitation/)).toBeInTheDocument();
  });

  it('distinguishes an earlier battle on the same day from a result still pending', async () => {
    info = {
      ...broken,
      save: {
        ...broken.save!,
        lastBattle: { missionName: 'First patrol', countedOn: lost.backTo },
        lost: { ...lost, battleIds: [] },
      },
    };
    await show(<DamagedCampaignPage campaignId="c" />);
    await press('Review Repair');
    expect(screen.getByTestId('campaign-repair-save')).toHaveTextContent(
      /Last Battle CountedFirst patrol/,
    );
    const gone = screen.getByTestId('battle-correction-loss');
    expect(gone).toHaveTextContent(/No later battles excluded/i);
    expect(gone).toHaveTextContent(/1 result pending/i);
    expect(gone).not.toHaveTextContent(/other|again|First patrol/i);
  });

  it('previews the pending count independently of the later battles left out', async () => {
    info = {
      ...broken,
      save: {
        ...broken.save!,
        lost: { ...lost, battleIds: ['excluded-1', 'excluded-2'] },
      },
    };
    await show(<DamagedCampaignPage campaignId="c" />);
    expect(screen.getByTestId('campaign-repair-notice')).toHaveTextContent(
      /19 campaign days earlier.*1 result pending/i,
    );
    await press('Review Repair');
    const gone = screen.getByTestId('battle-correction-loss');
    expect(gone).toHaveTextContent(
      /2 later battles excluded.*1 other result pending/i,
    );
    expect(gone).not.toHaveTextContent(/excluded-1|excluded-2|b2/);
  });

  it('does not leave a success message for a later visit if navigation is cancelled', async () => {
    mockPush.mockResolvedValueOnce(false);
    await show(<DamagedCampaignPage campaignId="c" />);
    await press('Manage Original');
    await press('Delete Original');
    await press('Delete Original');
    expect(screen.getByRole('alert')).toHaveTextContent(
      /deleted.*reopen campaigns/i,
    );
    expect(render(<CampaignDeletionNotice />).container).toBeEmptyDOMElement();
    expect(screen.queryByRole('button', { name: 'Review Repair' })).toBeNull();
  });

  it('repairs from the save it showed and opens the new campaign', async () => {
    await show(<DamagedCampaignPage campaignId="c/1" />);
    await press('Review Repair');
    await press('Create Repaired Copy');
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
    await press('Review Repair');
    await press('Create Repaired Copy');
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
      screen.queryByRole('button', { name: 'Review Repair' }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('damaged-campaign')).toHaveTextContent(
      'Grey Wolves (Repaired)',
    );
    await press('Manage Original');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Original' }));
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Grey Wolves (Repaired) stays',
    );
    await press('Cancel');
    expect(requests()).toHaveLength(1);
    await press('Open Repaired Campaign');
    expect(mockPush).toHaveBeenCalledWith('/gameplay/campaigns/old');
  });

  it('keeps the named copy reachable from the inline deletion confirmation', async () => {
    info = {
      ...broken,
      repaired: { campaignId: 'retained/1', name: 'Survivor' },
    };
    await show(<DamagedCampaignPage campaignId="c" />);
    await press('Manage Original');
    expect(
      screen.getByRole('button', { name: 'Manage Original' }),
    ).toHaveAttribute('aria-expanded', 'true');
    const deletion = screen.getByRole('button', { name: 'Delete Original' });
    expect(screen.getByTestId('campaign-repair-notice')).toHaveTextContent(
      'Deleting the original also deletes its saves.',
    );
    fireEvent.keyDown(deletion, { key: 'Escape' });
    expect(
      screen.getByRole('button', { name: 'Manage Original' }),
    ).toHaveFocus();
    expect(
      screen.queryByRole('button', { name: 'Delete Original' }),
    ).toBeNull();
    await press('Manage Original');
    await press('Delete Original');
    await press('Delete Original');
    const receipt = render(<CampaignDeletionNotice />);
    expect(
      within(receipt.container).getByRole('link', { name: 'Survivor' }),
    ).toHaveAttribute('href', '/gameplay/campaigns/retained%2F1');
  });

  it('keeps no copy of the deleted original when the player leaves before the answer', async () => {
    const copy = 'unsaved-campaign-c';
    const opened = 'campaign-opened-roster:c';
    localStorage.setItem(copy, '{}');
    localStorage.setItem(opened, '{}');
    let finish!: (reply: Partial<Response>) => void;
    const page = render(<DamagedCampaignPage campaignId="c" />);
    await act(async () => {});
    await press('Manage Original');
    await press('Delete Original');
    (global.fetch as jest.Mock).mockReturnValueOnce(
      new Promise((resolve) => (finish = resolve)),
    );
    await press('Delete Original');
    expect(requests().at(-1)?.[0]).toBe('DELETE');
    page.unmount();
    expect(localStorage.getItem(copy)).not.toBeNull();
    await act(async () => finish({ ok: true }));
    expect(localStorage.getItem(copy)).toBeNull();
    expect(localStorage.getItem(opened)).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('offers nothing without a good save, and deletes only when asked twice', async () => {
    info = {
      ...broken,
      save: null,
      detail:
        'The campaign is damaged. No usable save was found on the host computer.',
    };
    await show(<DamagedCampaignPage campaignId="c" />);
    expect(
      screen.getByRole('heading', { name: 'Read Only · No Usable Save' }),
    ).toBeVisible();
    expect(screen.getByTestId('campaign-repair-notice')).toHaveTextContent(
      /damaged.*host computer/i,
    );
    expect(screen.getByTestId('campaign-repair-notice')).toHaveTextContent(
      /desktop host.*backup/i,
    );
    await press('How to Back Up');
    expect(screen.getByRole('dialog')).toHaveTextContent(
      /Preferences.*Data.*Export Data/,
    );
    await press('Close dialog');
    expect(
      screen.queryByRole('button', { name: 'Review Repair' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Delete Original' }),
    ).toBeNull();
    await press('Manage Original');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Original' }));
    expect(requests()).toHaveLength(1);
    await press('Delete Original');
    expect(requests().at(-1)?.slice(0, 2)).toEqual([
      'DELETE',
      '/api/campaigns/c',
    ]);
    expect(mockPush).toHaveBeenCalledWith('/gameplay/campaigns');
    const receipt = render(<CampaignDeletionNotice />);
    expect(within(receipt.container).getByRole('status')).toHaveTextContent(
      /Grey Wolves deleted/i,
    );
    receipt.unmount();
    const revisit = render(<CampaignDeletionNotice />);
    expect(revisit.container).toBeEmptyDOMElement();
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

  it('leads with the playable name before the reason and preserves both history numbers', async () => {
    info = {
      ...history,
      detail:
        "Step 5 of the 5 in this campaign's history was changed after it was saved.",
      repaired: { campaignId: 'copy', name: 'Silver Guard' },
    };
    noteCampaignDamage('c', damagedAnswer);
    await show(<CampaignRepairNotice campaignId="c" />);
    expect(screen.getByTestId('campaign-repair-notice')).toHaveTextContent(
      /Silver Guard.*History step 5 of 5 changed after saving/,
    );
  });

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
    expect(screen.getByTestId('campaign-repair-notice')).toHaveTextContent(
      /Read Only.*Step 2 of the 4/,
    );
    const heading = screen.getByRole('heading', { name: 'Read Only' });
    expect(heading).toHaveAttribute('id', 'campaign-repair');
    expect(heading).toHaveAttribute('tabindex', '-1');
    await press('Review Repair');
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Salvage Pool125');
    expect(dialog).not.toHaveTextContent('Nothing of the campaign is lost');
    expect(within(dialog).queryByText('What Is Lost')).not.toBeInTheDocument();
    expect(requests()).toHaveLength(1);
    await press('Create Repaired Copy');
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
    await press('Review Repair');
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(/salvage pool will be 0/i);
    expect(dialog).toHaveTextContent(/pilots and contracts/i);
    expect(dialog).toHaveTextContent(/Locust/);
    expect(within(dialog).getAllByRole('status')).toHaveLength(1);
    expect(dialog).toHaveTextContent(/new shared log/i);
    expect(dialog).toHaveTextContent(/end the co-op session first/i);
  });

  it('comes up when a save is refused because of the damage', async () => {
    info = history;
    await show(<CampaignRepairNotice campaignId="c" />);
    await act(async () => noteCampaignBlocked('c'));
    expect(screen.getByTestId('campaign-repair-notice')).toBeInTheDocument();
  });

  it('keeps the read-only warning and a retry when the check fails', async () => {
    info = history;
    noteCampaignDamage('c', damagedAnswer);
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    await show(<CampaignRepairNotice campaignId="c" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Read Only');
    await press('Check Again');
    expect(screen.getByRole('button', { name: 'Review Repair' })).toBeEnabled();
  });

  it('offers only the dashboard deletion callback after confirmation', async () => {
    info = history;
    const remove = jest.fn(async () => {});
    noteCampaignDamage('c', damagedAnswer);
    await show(<CampaignRepairNotice campaignId="c" deleteOriginal={remove} />);
    await press('Manage Original');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Original' }));
    expect(remove).not.toHaveBeenCalled();
    await press('Delete Original');
    expect(remove).toHaveBeenCalledTimes(1);
    expect(requests()).toHaveLength(1);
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
    expect(screen.getByRole('status')).toHaveTextContent(
      /changes won’t be saved/i,
    );
    expect(screen.queryByRole('button', { name: /repair|delete/i })).toBeNull();
    expect(screen.getByRole('button', { name: 'Update Help' })).toBeEnabled();
  });
});
