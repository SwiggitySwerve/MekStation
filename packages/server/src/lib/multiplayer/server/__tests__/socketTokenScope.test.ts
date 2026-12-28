/**
 * A token that passes the upgrade path's scope check is admitted by the binder
 * and streams. Refused scopes, which never reach a binder, are in auth.test.ts.
 */

import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { nowIso } from '@/types/multiplayer/Protocol';

import { expectedScopeForSocket, verifyPlayerToken } from '../auth';
import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import {
  bindMultiplayerSocketConnection,
  type IMatchHostRegistryLike,
} from '../bindMultiplayerSocketConnection';
import { CampaignHostRegistry } from '../CampaignHostRegistry';
import { MockWireSocket } from './campaignGrantChannel.test-helpers';
import { mintToken } from './mintPlayerToken.test-helpers';

function makeHost() {
  const host = {
    attachSocket: jest.fn(),
    admitSocket: jest.fn<
      Promise<{ kind: string; principalId: unknown } | null>,
      [unknown, unknown]
    >(async (socket: unknown, playerId: unknown) => {
      host.attachSocket(socket, playerId);
      return { kind: 'viewer', principalId: playerId };
    }),
    detachSocket: jest.fn(),
    handleSessionJoin: jest.fn().mockResolvedValue(undefined),
    handleIntent: jest.fn().mockResolvedValue([]),
    noteInbound: jest.fn(),
    recordIsClosed: jest.fn().mockResolvedValue(false),
    releaseConnection: jest.fn(),
  };
  return host;
}

function makeCombatRegistry(
  host: ReturnType<typeof makeHost> | null,
): IMatchHostRegistryLike {
  return {
    getOrCreate: jest.fn().mockResolvedValue(host),
  };
}

const quietLogger = {
  error: jest.fn(),
  log: jest.fn(),
  warn: jest.fn(),
};

async function flushAsyncHandlers(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve();
  }
}

async function makeCampaignRegistry(): Promise<CampaignHostRegistry> {
  const registry = new CampaignHostRegistry();
  await registry.register('match-campaign', {
    campaignId: 'campaign-sync',
    hostPlayerId: 'pid_host',
    roomCode: 'ABC234',
    arbitrationMode: 'auto-approve',
    state: {
      ...createEmptyCampaignState('campaign-sync'),
      balance: 1_000_000,
    },
  });
  return registry;
}

describe('combat binder token scope', () => {
  it('(b) correctly-scoped token admits and streams', async () => {
    const { token } = await mintToken({
      scope: { kind: 'match', id: 'match-live' },
    });
    const socket = new MockWireSocket();
    const host = makeHost();
    const result = await verifyPlayerToken(
      token,
      Date.now(),
      expectedScopeForSocket(undefined, 'match-live'),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    await bindMultiplayerSocketConnection({
      socket,
      registry: makeCombatRegistry(host),
      matchId: 'match-live',
      verifiedPlayerId: result.playerId,
      logger: quietLogger,
    });
    socket.inbound({
      kind: 'SessionJoin',
      matchId: 'match-live',
      ts: nowIso(),
      playerId: result.playerId,
      token: 'already-verified-at-upgrade',
      lastSeq: 0,
    });
    await flushAsyncHandlers();

    expect(host.admitSocket).toHaveBeenCalled();
    expect(host.handleSessionJoin).toHaveBeenCalled();
  });
});

describe('campaign binder token scope', () => {
  it('(b) correctly-scoped token admits and streams', async () => {
    const { token } = await mintToken({
      scope: { kind: 'campaign-session', id: 'match-campaign' },
    });
    const socket = new MockWireSocket();
    const result = await verifyPlayerToken(
      token,
      Date.now(),
      expectedScopeForSocket('campaign', 'match-campaign'),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const registry = await makeCampaignRegistry();
    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: result.playerId,
      logger: quietLogger,
      grantChannel: null,
    });
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: result.playerId,
      role: 'guest',
      roomCode: 'ABC234',
    });
    await flushAsyncHandlers();

    expect(socket.sent).toContainEqual(
      expect.objectContaining({
        kind: 'CampaignSnapshot',
        matchId: 'match-campaign',
      }),
    );
  });
});
