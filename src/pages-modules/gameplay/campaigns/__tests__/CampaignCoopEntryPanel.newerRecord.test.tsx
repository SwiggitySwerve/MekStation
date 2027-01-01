/**
 * A failed co-op creation with the real stores and save queue. Taking the new
 * campaign back must never delete what another device saved in it.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { toast } from '@/components/shared/Toast';
import {
  CAMPAIGN_CHANGES_HEADER,
  CAMPAIGN_WRITE_ID_HEADER,
  CAMPAIGN_WRITE_VERSION_HEADER,
} from '@/lib/campaign/persistence/campaignDelivery';
import { campaignRecordTag } from '@/lib/campaign/persistence/campaignRecordTag';
import { protectIdentity } from '@/stores/__tests__/identity.test-helpers';
import {
  fakeServer,
  reply,
  rows,
} from '@/stores/campaign/__tests__/campaignWindows.test-helpers';
import {
  __resetCampaignPersistenceCoordinationForTests,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';

import { CampaignCoopEntryPanel } from '../CampaignCoopEntryPanel';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));
jest.mock('@/lib/campaign/coop/localSeatCredentialStore', () => ({
  ...jest.requireActual('@/lib/campaign/coop/localSeatCredentialStore'),
  mintCoopCredential: async () => ({
    wireToken: 'token',
    displayName: 'Host',
    token: { playerId: 'host' },
  }),
}));

type Answer = (stored: SerializedCampaign, writeId: string) => Response;

const openName = () => useCampaignStore().getState().campaign?.name;
let deletes: string[];

/** Another device saves `name` in the campaign the first save created. */
function savedElsewhere(stored: SerializedCampaign, name: string) {
  const newer = { ...stored, version: 2, body: { ...stored.body, name } };
  rows.set(stored.campaignId, newer);
  return newer;
}

/** `answer` replaces the lost answer to the first save. No room opens. */
async function failToCreate(answer: Answer): Promise<void> {
  let writeId = '';
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    if (url === '/api/multiplayer/matches')
      return reply(500, { error: 'Room creation failed' });
    const id = url.split('/api/campaigns/')[1];
    if (init?.method === 'PUT') {
      writeId = new Headers(init.headers).get(CAMPAIGN_WRITE_ID_HEADER)!;
      await fakeServer(input, init);
      const answered = answer(rows.get(id)!, writeId);
      if (answered.status === 409) return answered;
      throw new TypeError('Failed to fetch');
    }
    if (init?.method === 'DELETE') {
      deletes.push(id);
      const tag = campaignRecordTag(JSON.stringify(rows.get(id)));
      if (new Headers(init.headers).get('If-Match') !== tag)
        return reply(412, {});
      rows.delete(id);
      return reply(204, {});
    }
    return new Headers(init?.headers).has(CAMPAIGN_WRITE_ID_HEADER)
      ? receiptOf(rows.get(id)!, writeId)
      : fakeServer(input, init);
  });
  render(<CampaignCoopEntryPanel />);
  fireEvent.click(screen.getByTestId('create-coop-campaign-btn'));
  fireEvent.change(screen.getByTestId('create-coop-password-input'), {
    target: { value: 'vault-password' },
  });
  fireEvent.click(screen.getByTestId('create-coop-submit-btn'));
  await screen.findByTestId('create-coop-unavailable');
  await waitFor(() =>
    expect(screen.getByTestId('create-coop-submit-btn')).toBeEnabled(),
  );
}

const receiptOf: Answer = (row, writeId) =>
  Object.assign(reply(200, row), {
    headers: new Headers({
      [CAMPAIGN_CHANGES_HEADER]: '1',
      [CAMPAIGN_WRITE_ID_HEADER]: writeId,
      [CAMPAIGN_WRITE_VERSION_HEADER]: '1',
    }),
  });

beforeEach(async () => {
  localStorage.clear();
  rows.clear();
  deletes = [];
  jest.mocked(toast).mockClear();
  await protectIdentity();
  resetCampaignStore();
  __resetCampaignPersistenceCoordinationForTests();
  useCampaignPersistenceStore.getState().reset();
});

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  jest.restoreAllMocks();
});

it.each<[string, string, Answer]>([
  [
    'changed',
    'From another device',
    (stored, writeId) =>
      receiptOf(savedElsewhere(stored, 'From another device'), writeId),
  ],
  [
    'saved again as it was',
    'Co-op Campaign',
    (stored) => {
      const current = savedElsewhere(stored, stored.body.name);
      return reply(409, {
        kind: 'conflict',
        reason: 'base-state-unavailable',
        recoveryAction: 'resync-to-active-head',
        conflictingFields: [],
        currentVersion: 2,
        current,
      });
    },
  ],
])(
  'keeps the campaign that another device %s before the room failed',
  async (_what, name, answer) => {
    await failToCreate(answer);
    expect(deletes).toEqual([]);
    expect([...rows.values()]).toMatchObject([{ version: 2, body: { name } }]);
    expect(openName()).toBe(name);
    expect(toast).toHaveBeenCalledWith({
      variant: 'warning',
      message: 'Your new campaign was saved. Open it to start a co-op session.',
    });
    expect(screen.getByTestId('create-coop-unavailable')).toHaveTextContent(
      'The campaign could not be opened for others',
    );
  },
);

it('still takes back its own first save when only the answer was lost', async () => {
  await failToCreate(receiptOf);
  expect(deletes).toHaveLength(1);
  expect(rows.size).toBe(0);
  expect(openName()).toBeUndefined();
  expect(toast).not.toHaveBeenCalled();
});
