import { act, renderHook } from '@testing-library/react';

import {
  clearCoopCampaignToken,
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { requestHostSession } from '@/lib/campaign/coop/hostSessionHandover';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

import { useHostSessionHandover } from '../useHostSessionHandover';

jest.mock('@/lib/campaign/coop/hostSessionHandover', () => ({
  ...jest.requireActual<object>('@/lib/campaign/coop/hostSessionHandover'),
  requestHostSession: jest.fn(),
}));

const host = createHostCoopSession('ABCDEF', 'match-1');
const signIn = {
  matchId: 'match-1',
  playerId: 'host',
  wireToken: 'wire',
  displayName: 'Host',
};

describe('useHostSessionHandover', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    rememberHostedCoopMatch('match-1', 'host');
  });

  it('holds the page until the other windows were asked', async () => {
    let answered = (): void => undefined;
    jest.mocked(requestHostSession).mockReturnValue(
      new Promise((resolve) => {
        answered = resolve;
      }),
    );
    const { result } = renderHook(() => useHostSessionHandover(host, true));
    expect(result.current).toBe(true);
    // Nobody had it: the page goes on without a sign-in.
    await act(async () => answered());
    expect(result.current).toBe(false);
  });

  it('never takes the page away when a sign-in is dropped later', async () => {
    storeCoopCampaignToken(signIn);
    const view = renderHook(() => useHostSessionHandover(host, true));
    expect(view.result.current).toBe(false);
    clearCoopCampaignToken('match-1');
    view.rerender();
    expect(view.result.current).toBe(false);
  });

  it('does not hold a guest or a single-player campaign', () => {
    const guest = createGuestCoopSession('match-1', 'ABCDEF');
    expect(
      renderHook(() => useHostSessionHandover(guest, true)).result.current,
    ).toBe(false);
    expect(
      renderHook(() => useHostSessionHandover(undefined, true)).result.current,
    ).toBe(false);
  });
});
