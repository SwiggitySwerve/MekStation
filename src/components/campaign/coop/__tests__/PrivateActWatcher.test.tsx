/** What a guest is told, and the host is not, when the game master acts in private. */
import { render } from '@testing-library/react';

import type { ICampaignSyncTransport } from '@/lib/campaign/coop/campaignSyncTransport';
import type { ICoopSession } from '@/types/campaign/CoopSession';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { toast } from '@/components/shared/Toast';
import {
  _resetCampaignSyncTransportsForTest,
  registerCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

import { PrivateActWatcher } from '../PrivateActWatcher';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));
jest.mock('@/lib/campaign/coop/coopCampaignAuthTokenStore', () => ({
  readCoopCampaignToken: () => ({ playerId: 'seat' }),
}));

function hear(coopSession: ICoopSession, role: 'host' | 'guest') {
  let listener: ((message: IServerMessage) => void) | undefined;
  render(<PrivateActWatcher campaignId="camp" coopSession={coopSession} />);
  // The page's connection may open after the watcher is there.
  registerCampaignSyncTransport({
    matchId: 'match',
    campaignId: 'camp',
    playerId: 'seat',
    role,
    onFrame: (handler: (message: IServerMessage) => void) => {
      listener = handler;
      return () => undefined;
    },
    close: () => undefined,
  } as unknown as ICampaignSyncTransport);
  const ts = '3025-01-01T00:00:00.000Z';
  listener?.({ kind: 'CampaignForcesChanged', matchId: 'match', ts });
  expect(toast).not.toHaveBeenCalled();
  listener?.({ kind: 'GameMasterActed', matchId: 'match', ts });
}

afterEach(() => {
  _resetCampaignSyncTransportsForTest();
  jest.mocked(toast).mockReset();
});

it('shows a guest a short notice', () => {
  hear({ ...createGuestCoopSession('s', 'ROOM'), matchId: 'match' }, 'guest');
  expect(toast).toHaveBeenCalledTimes(1);
  expect(toast).toHaveBeenCalledWith(
    expect.objectContaining({
      message: 'The game master made a private change.',
    }),
  );
});

it('shows the host nothing', () => {
  hear(createHostCoopSession('ROOM', 'match'), 'host');
  expect(toast).not.toHaveBeenCalled();
});
