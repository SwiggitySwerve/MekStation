/**
 * The HOST badge is shown only to the profile that hosts the session.
 *
 * On a shared server every profile that opens a co-op campaign is served the
 * host's own record, `coopSession.mode: 'host'` included, so the record
 * alone cannot say who is looking at it.
 */
import type { StoreApi } from 'zustand';

import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { createStore } from 'zustand/vanilla';

import type { ICampaign } from '@/types/campaign/Campaign';

import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { registerCampaignStoreAccessor } from '@/stores/campaign/campaignStoreAccessor';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import { CampaignNavigation } from '../CampaignNavigation';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

type Accessor = Parameters<typeof registerCampaignStoreAccessor>[0];

function response(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

/** Open the host's saved record through the real load path. */
async function openSavedCampaign(matchId: string): Promise<ICampaign> {
  const saved: ICampaign = {
    ...buildPopulatedCampaign(),
    coopSession: createHostCoopSession('ABCDEF', matchId),
  };
  const store: StoreApi<Record<string, unknown>> = createStore((set) => ({
    campaign: null,
    cachedCampaignKey: null,
    setCachedCampaignKey: () => undefined,
    updateCampaign: () => undefined,
    switchCampaign: (campaign: ICampaign) => set({ campaign }),
  }));
  registerCampaignStoreAccessor(() => store as unknown as ReturnType<Accessor>);
  global.fetch = jest.fn(async (input: RequestInfo | URL) =>
    String(input).startsWith('/api/campaigns/')
      ? response(200, buildSerializedCampaign(saved, 'host-device', 1))
      : response(200, { meta: { matchId, hostPlayerId: 'pid_host' } }),
  ) as unknown as typeof fetch;
  await useCampaignPersistenceStore.getState().loadCampaign(saved.id);
  return store.getState().campaign as ICampaign;
}

function signIn(matchId: string, playerId: string): void {
  storeCoopCampaignToken({
    matchId,
    playerId,
    wireToken: `wire-${playerId}`,
    displayName: playerId,
  });
}

function renderBadge(campaign: ICampaign): HTMLElement {
  render(
    <CampaignNavigation
      campaignId={campaign.id}
      currentPage="missions"
      coopSession={campaign.coopSession}
    />,
  );
  return screen.getByTestId('coop-session-badge');
}

beforeEach(() => {
  window.sessionStorage.clear();
  useCampaignPersistenceStore.getState().reset();
});

it.each([
  ['a profile with no sign-in', null],
  ['a player who is not the host', 'pid_guest'],
])('does not call %s the host', async (_label, playerId) => {
  const matchId = `match-${playerId ?? 'stranger'}`;
  if (playerId) signIn(matchId, playerId);

  const badge = renderBadge(await openSavedCampaign(matchId));
  // Let any question to the server be answered before reading the badge.
  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(badge).toHaveTextContent('Co-op session');
  expect(badge).not.toHaveTextContent('Host');
  expect(screen.queryByTestId('coop-session-room-code')).toBeNull();
});

it('calls the signed-in host the host and shows the room code', async () => {
  signIn('match-own', 'pid_host');

  const badge = renderBadge(await openSavedCampaign('match-own'));

  await waitFor(() => expect(badge).toHaveTextContent('Co-op session: Host'));
  expect(screen.getByTestId('coop-session-room-code')).toHaveTextContent(
    'ABCDEF',
  );
  expect(global.fetch).toHaveBeenCalledWith(
    '/api/multiplayer/matches/match-own',
    expect.objectContaining({
      headers: { Authorization: 'Bearer wire-pid_host' },
    }),
  );
});
