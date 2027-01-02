import assert from 'node:assert/strict';

import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { reconcileCoopBattle } from '@/lib/campaign/coop/reconcileCoopBattle';
import { formatCampaignProgressionRefusalReason } from '@/lib/multiplayer/server/CampaignProgressionGate';
import { PROGRESSION_ACK_WAIT_MS } from '@/lib/multiplayer/server/progressionAckWait';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import {
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  nowIso,
} from '@/types/multiplayer/Protocol';

import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import { CampaignHostRegistry } from '../CampaignHostRegistry';
import {
  MockWireSocket,
  quietLogger,
} from './campaignGrantChannel.test-helpers';

async function makeRegistry(
  arbitrationMode: 'auto-approve' | 'host-review' = 'auto-approve',
): Promise<CampaignHostRegistry> {
  const registry = new CampaignHostRegistry();
  await registry.register('match-campaign', {
    campaignId: 'campaign-sync',
    hostPlayerId: 'pid_host',
    roomCode: 'ABC234',
    arbitrationMode,
    state: {
      ...createEmptyCampaignState('campaign-sync'),
      balance: 1_000_000,
      rosterUnits: {
        'unit-guest': {
          unitId: 'unit-guest',
          designation: 'Guest Mech',
          status: 'operational' as const,
          unitRef: 'guest-mech',
          unitSource: 'canonical' as const,
        },
        'unit-host': {
          unitId: 'unit-host',
          designation: 'Host Mech',
          status: 'operational' as const,
          unitRef: 'host-mech',
          unitSource: 'canonical' as const,
        },
      },
      forceUnits: {
        'force-guest': ['unit-guest'],
        'force-host': ['unit-host'],
      },
    },
  });
  return registry;
}

async function flushAsyncHandlers(): Promise<void> {
  // 64, as in bindCampaignSyncConnection.rebuild.test.ts. This is a
  // microtask DRAIN, not an assertion: it counts how far the harness
  // pumps the socket handler's promise chain before reading `sent`.
  // Projecting the join baseline (umbrella 12.1) reads the campaign log,
  // which put hydration past 8 ticks. Nothing about what the rows assert
  // changes - only how long the harness waits before asserting it.
  for (let i = 0; i < 64; i += 1) {
    await Promise.resolve();
  }
}

function participate(
  socket: MockWireSocket,
  participation: Record<string, unknown>,
): void {
  // Deliberately a loose record: these cases send payloads the schema
  // must REJECT, so the literal must not be checked against the valid
  // CampaignParticipation shape.
  socket.inbound({
    kind: 'CampaignParticipation',
    matchId: 'match-campaign',
    ts: nowIso(),
    playerId: 'pid_guest',
    participation,
  } as Record<string, unknown>);
}

/** What a socket was told about the game master, in order. */
function presenceOf(socket: MockWireSocket): string[] {
  return socket.sent
    .map((frame) => frame.kind)
    .filter((kind) => kind === 'MatchPaused' || kind === 'MatchResumed');
}

function sawError(
  socket: MockWireSocket,
  code: string,
  reason?: string,
): boolean {
  return socket.sent.some(
    (message) =>
      message.kind === 'Error' &&
      message.code === code &&
      (reason === undefined || message.reason === reason),
  );
}

/** In-memory membership port: the store's contract without a database. */
function fakeMembership(
  seed: {
    active?: readonly string[];
    revoked?: readonly string[];
    /** The gm seat is already held by a different durable identity. */
    gmSeatTaken?: boolean;
  } = {},
) {
  const active = new Set(seed.active ?? []);
  const revoked = new Set(seed.revoked ?? []);
  const bound: { participantId: string; seat: string }[] = [];
  return {
    bound,
    isActive: (_c: string, _s: string, participantId: string) =>
      active.has(participantId),
    isRevoked: (_c: string, _s: string, participantId: string) =>
      revoked.has(participantId),
    bind: (input: { participantId: string; seat: 'gm' | 'player' }) => {
      // The store's single-active-GM index answers this, and the
      // socket layer was throwing the answer away.
      if (input.seat === 'gm' && seed.gmSeatTaken === true) {
        return { kind: 'gm-seat-taken' as const };
      }
      // The real store refuses a third tactical seat inside its own
      // transaction. A fake that always says yes cannot show whether
      // the socket layer listens to that answer.
      if (
        input.seat === 'player' &&
        !bound.some((row) => row.participantId === input.participantId) &&
        bound.filter((row) => row.seat === 'player').length >= 2
      ) {
        return { kind: 'tactical-seats-full' as const, limit: 2 };
      }
      bound.push({ participantId: input.participantId, seat: input.seat });
      active.add(input.participantId);
      return { kind: 'bound' as const };
    },
    revoke: (input: { participantId: string; revokedAt: string }) => {
      if (revoked.has(input.participantId)) return false;
      active.delete(input.participantId);
      revoked.add(input.participantId);
      return true;
    },
  };
}

/**
 * Binds `playerId` and sends its join with the room code: the host as
 * `pid_host`, a guest otherwise. The caller waits.
 */
async function bindAndJoin(
  registry: CampaignHostRegistry,
  socket: MockWireSocket,
  playerId: string,
  membership?: NonNullable<
    Parameters<typeof bindCampaignSyncConnection>[0]['membership']
  >,
): Promise<void> {
  await bindCampaignSyncConnection({
    socket,
    registry,
    matchId: 'match-campaign',
    verifiedPlayerId: playerId,
    logger: quietLogger,
    grantChannel: null,
    membership,
  });
  socket.inbound({
    kind: 'CampaignJoin',
    matchId: 'match-campaign',
    ts: nowIso(),
    playerId,
    role: playerId === 'pid_host' ? 'host' : 'guest',
    roomCode: 'ABC234',
  });
}

/** Binds both seats before either joins, then waits for both joins. */
async function joinHostAndGuest(
  registry: CampaignHostRegistry,
  host: MockWireSocket,
  guest: MockWireSocket,
): Promise<void> {
  const seats = [
    [host, 'pid_host', 'host'],
    [guest, 'pid_guest', 'guest'],
  ] as const;
  for (const [socket, playerId] of seats) {
    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: playerId,
      logger: quietLogger,
      grantChannel: null,
    });
  }
  for (const [socket, playerId, role] of seats) {
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId,
      role,
      roomCode: 'ABC234',
    });
  }
  await flushAsyncHandlers();
}

function spendGuestProposal() {
  return {
    kind: 'CampaignProposal',
    matchId: 'match-campaign',
    ts: nowIso(),
    playerId: 'pid_guest',
    proposal: {
      proposalId: 'proposal-spend',
      campaignId: 'campaign-sync',
      proposingPlayerId: 'pid_guest',
      ts: nowIso(),
      intent: {
        kind: 'SpendFunds',
        campaignId: 'campaign-sync',
        intentId: 'intent-spend',
        payload: { amount: 50_000, reason: 'Ammo' },
      },
    },
  };
}

function advanceProposal(suffix: string) {
  return {
    kind: 'CampaignProposal',
    matchId: 'match-campaign',
    ts: nowIso(),
    playerId: 'pid_guest',
    proposal: {
      proposalId: `proposal-${suffix}`,
      campaignId: 'campaign-sync',
      proposingPlayerId: 'pid_guest',
      ts: nowIso(),
      intent: {
        kind: 'AdvanceDay',
        campaignId: 'campaign-sync',
        intentId: `guest-${suffix}`,
        payload: { days: 1 },
      },
    },
  };
}

/** A campaign opened with no invite code. */
async function registerWithoutInvite(): Promise<CampaignHostRegistry> {
  const registry = new CampaignHostRegistry();
  await registry.register('match-campaign', {
    campaignId: 'campaign-sync',
    hostPlayerId: 'pid_host',
    roomCode: null,
    state: createEmptyCampaignState('campaign-sync'),
  });
  return registry;
}

describe('bindCampaignSyncConnection', () => {
  it('rejects a duplicate only to its sender without broadcasting a decision for the original', async () => {
    const registry = await makeRegistry('host-review');
    const guest = new MockWireSocket();
    const observer = new MockWireSocket();
    try {
      for (const socket of [guest, observer]) {
        await bindAndJoin(registry, socket, 'pid_guest');
        await flushAsyncHandlers();
      }
      const proposal = {
        proposalId: 'duplicate-wire',
        campaignId: 'campaign-sync',
        proposingPlayerId: 'pid_guest',
        ts: nowIso(),
        intent: {
          kind: 'SpendFunds',
          campaignId: 'campaign-sync',
          intentId: 'wire-original',
          payload: { amount: 1000, reason: 'Ammo' },
        },
      };
      guest.inbound({
        kind: 'CampaignProposal',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId: 'pid_guest',
        proposal,
      });
      await flushAsyncHandlers();
      guest.sent.length = 0;
      observer.sent.length = 0;
      guest.inbound({
        kind: 'CampaignProposal',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId: 'pid_guest',
        proposal: {
          ...proposal,
          intent: {
            ...proposal.intent,
            payload: { amount: 9000, reason: 'Replacement' },
          },
        },
      });
      await flushAsyncHandlers();
      expect(guest.sent).toEqual([
        expect.objectContaining({ kind: 'Error', reason: 'malformed-intent' }),
      ]);
      expect(observer.sent).toEqual([]);
      expect(
        registry.get('match-campaign')?.arbiter.getPendingProposals()[0]
          ?.proposal.intent,
      ).toEqual(proposal.intent);
    } finally {
      guest.close();
      observer.close();
      registry._reset();
    }
  });

  beforeEach(() => {
    quietLogger.error.mockClear();
    quietLogger.log.mockClear();
    quietLogger.warn.mockClear();
  });

  it('closes an unknown campaign match with a typed error', async () => {
    const socket = new MockWireSocket();
    const registry = new CampaignHostRegistry();

    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'missing-match',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      grantChannel: null,
    });

    expect(socket.sent).toEqual([
      expect.objectContaining({
        kind: 'Error',
        matchId: 'missing-match',
        code: 'UNKNOWN_MATCH',
      }),
      expect.objectContaining({
        kind: 'Close',
        matchId: 'missing-match',
        code: 'UNKNOWN_MATCH',
      }),
    ]);
    expect(socket.closes[0]).toMatchObject({
      code: 1008,
      reason: 'unknown-campaign-match',
    });
  });

  it('streams a campaign snapshot to a joined guest', async () => {
    const socket = new MockWireSocket();
    const registry = await makeRegistry();

    await bindAndJoin(registry, socket, 'pid_guest');
    await flushAsyncHandlers();

    expect(socket.sent).toContainEqual(
      expect.objectContaining({
        kind: 'CampaignSnapshot',
        matchId: 'match-campaign',
      }),
    );
  });

  describe('campaign heartbeat lifecycle', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('accepts a heartbeat and replies on the standard server cadence', async () => {
      const socket = new MockWireSocket();
      const registry = await makeRegistry();

      await bindCampaignSyncConnection({
        socket,
        registry,
        matchId: 'match-campaign',
        verifiedPlayerId: 'pid_guest',
        logger: quietLogger,
        grantChannel: null,
      });
      socket.inbound({
        kind: 'Heartbeat',
        matchId: 'match-campaign',
        ts: nowIso(),
      });
      await flushAsyncHandlers();
      jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);

      expect(sawError(socket, 'BAD_ENVELOPE', 'not-campaign-sync')).toBe(false);
      expect(socket.sent).toContainEqual(
        expect.objectContaining({
          kind: 'Heartbeat',
          matchId: 'match-campaign',
        }),
      );
      expect(socket.readyState).toBe(1);

      socket.close();
    });

    it('reaps an idle GM socket and pauses the campaign through existing cleanup', async () => {
      const socket = new MockWireSocket();
      const registry = await makeRegistry();

      await bindHost(registry, socket);
      expect(registry.get('match-campaign')?.syncSession.isPaused()).toBe(
        false,
      );

      jest.advanceTimersByTime(
        HEARTBEAT_TIMEOUT_MS + HEARTBEAT_INTERVAL_MS + 1,
      );
      await flushAsyncHandlers();

      expect(socket.readyState).toBe(3);
      expect(registry.get('match-campaign')?.syncSession.isPaused()).toBe(true);
    });

    it('keeps a quiet campaign socket connected on heartbeat cadence alone', async () => {
      const socket = new MockWireSocket();
      const registry = await makeRegistry();

      await bindCampaignSyncConnection({
        socket,
        registry,
        matchId: 'match-campaign',
        verifiedPlayerId: 'pid_guest',
        logger: quietLogger,
        grantChannel: null,
      });

      const ticks = Math.ceil(
        (HEARTBEAT_TIMEOUT_MS * 4) / HEARTBEAT_INTERVAL_MS,
      );
      for (let tick = 0; tick < ticks; tick += 1) {
        jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
        socket.inbound({
          kind: 'Heartbeat',
          matchId: 'match-campaign',
          ts: nowIso(),
        });
        await flushAsyncHandlers();
      }

      expect(socket.readyState).toBe(1);
      expect(sawError(socket, 'BAD_ENVELOPE', 'not-campaign-sync')).toBe(false);

      socket.close();
    });

    it('treats an authenticated campaign intent as liveness traffic', async () => {
      const socket = new MockWireSocket();
      const registry = await makeRegistry();

      await bindHost(registry, socket);

      jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS * 2);
      socket.inbound({
        kind: 'CampaignHostIntent',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId: 'pid_host',
        intent: {
          kind: 'AdvanceDay',
          campaignId: 'campaign-sync',
          intentId: 'heartbeat-liveness-intent',
          payload: { days: 1 },
        },
      });
      await flushAsyncHandlers();
      jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS * 2);

      expect(socket.readyState).toBe(1);
      expect(registry.get('match-campaign')?.host.getState().day).toBe(1);

      socket.close();
    });
  });

  it('refuses a revoked member even when they present a valid room code', async () => {
    // The property that did not exist before durable membership:
    // revocation used to last exactly as long as the member stayed
    // disconnected, because the room code was the whole check.
    const socket = new MockWireSocket();
    const registry = await makeRegistry();
    const membership = fakeMembership({ revoked: ['pid_guest'] });

    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      grantChannel: null,
      membership,
    });
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
      roomCode: 'ABC234',
    });
    await flushAsyncHandlers();

    expect(socket.sent).toContainEqual(
      expect.objectContaining({
        kind: 'Error',
        code: 'AUTH_REJECTED',
        reason: 'membership-revoked',
      }),
    );
    expect(socket.sent).not.toContainEqual(
      expect.objectContaining({ kind: 'CampaignSnapshot' }),
    );
  });

  it('takes a pick sent right behind the join that seats its player', async () => {
    const registry = await makeRegistry();
    const socket = new MockWireSocket();
    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      grantChannel: null,
      membership: fakeMembership({ active: ['pid_guest'] }),
    });
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
      roomCode: 'ABC234',
    });
    participate(socket, {
      missionId: 'mission-alpha',
      forceId: 'force-guest',
      choice: 'deploy',
    });
    await flushAsyncHandlers();
    expect(sawError(socket, 'AUTH_REJECTED')).toBe(false);
    expect(
      registry.get('match-campaign')?.getParticipationRecords('mission-alpha'),
    ).toMatchObject([
      { playerId: 'pid_guest', choice: 'deploy', force: { id: 'force-guest' } },
    ]);
  });

  it('admits a returning member whose room code is now wrong', async () => {
    // Durable routing, not invite routing: a rotated or expired code
    // must not lock out someone already admitted.
    const socket = new MockWireSocket();
    const registry = await makeRegistry();
    const membership = fakeMembership({ active: ['pid_guest'] });

    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      grantChannel: null,
      membership,
    });
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
      roomCode: 'ZZZ999',
    });
    await flushAsyncHandlers();

    expect(socket.sent).not.toContainEqual(
      expect.objectContaining({ kind: 'Error', code: 'UNKNOWN_MATCH' }),
    );
  });

  it('refuses a third tactical player and leaves the first two seated', async () => {
    // Exactly two tactical slots is the campaign's topology, and the
    // store already refuses the third inside its bind transaction. The
    // socket layer was discarding that answer, so the third player was
    // admitted and streamed the campaign anyway.
    const registry = await makeRegistry();
    const membership = fakeMembership();

    const join = async (playerId: string) => {
      const socket = new MockWireSocket();
      await bindAndJoin(registry, socket, playerId, membership);
      await flushAsyncHandlers();
      return socket;
    };

    await join('pid_p1');
    await join('pid_p2');
    const third = await join('pid_p3');

    expect(
      sawError(third, 'AUTH_REJECTED', 'campaign-tactical-seats-full'),
    ).toBe(true);
    // The two who were already seated keep their seats: a refusal must
    // not disturb existing membership.
    expect(membership.bound).toEqual([
      { participantId: 'pid_p1', seat: 'player' },
      { participantId: 'pid_p2', seat: 'player' },
    ]);
  });

  it('a refused third player is sent NOTHING but the refusal', async () => {
    // The membership-smoke law: a refusal must produce no admission
    // artifact. joinGuest streamed the baseline BEFORE the seat cap
    // answered, so a seats-full stranger left with the campaign
    // snapshot in hand - the code even documented the trade-off. The
    // seat now binds before anything streams.
    const registry = await makeRegistry();
    const membership = fakeMembership();

    const join = async (playerId: string) => {
      const socket = new MockWireSocket();
      await bindAndJoin(registry, socket, playerId, membership);
      await flushAsyncHandlers();
      return socket;
    };

    const first = await join('pid_p1');
    await join('pid_p2');
    const third = await join('pid_p3');

    // Falsification: restore the stream-then-bind order and the
    // snapshot assertion below reds while the refusal stays green.
    expect(third.sent.filter((frame) => frame.kind !== 'Error')).toHaveLength(
      0,
    );
    // CONTROL: an admitted player still receives the snapshot, so a
    // guard that starved everyone would fail here rather than pass.
    expect(first.sent.some((frame) => frame.kind === 'CampaignSnapshot')).toBe(
      true,
    );
  });

  it('refuses a GM whose seat durable membership gives to someone else', async () => {
    // The registry decides `role === 'host'` by comparing the verified
    // principal to its OWN in-memory hostPlayerId. Durable membership is
    // the authority, and when the two disagree the store says so with
    // gm-seat-taken - which was discarded. Worse, the session was
    // RESUMED before the bind ran, so a contested GM unpaused a campaign
    // on the way to being ignored.
    const registry = await makeRegistry();
    const membership = fakeMembership({ gmSeatTaken: true });
    const socket = new MockWireSocket();

    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_host',
      logger: quietLogger,
      grantChannel: null,
      membership,
    });
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      role: 'host',
    });
    await flushAsyncHandlers();

    expect(sawError(socket, 'AUTH_REJECTED', 'campaign-gm-seat-taken')).toBe(
      true,
    );
    // And nothing was handed over: an admitted GM is sent the campaign
    // snapshot and subscribed to the stream. A refusal that still did
    // that would have given a contested GM the live campaign anyway.
    expect(socket.sent.some((frame) => frame.kind === 'CampaignSnapshot')).toBe(
      false,
    );
  });

  it('still admits the GM when the seat is theirs', async () => {
    // The control. A guard that refused every host would pass the row
    // above while making every campaign unhostable.
    const registry = await makeRegistry();
    const membership = fakeMembership();
    const socket = new MockWireSocket();

    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_host',
      logger: quietLogger,
      grantChannel: null,
      membership,
    });
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      role: 'host',
    });
    await flushAsyncHandlers();

    expect(sawError(socket, 'AUTH_REJECTED', 'campaign-gm-seat-taken')).toBe(
      false,
    );
    expect(membership.bound).toContainEqual({
      participantId: 'pid_host',
      seat: 'gm',
    });
    // ...and they really were admitted, not merely un-refused.
    expect(socket.sent.some((frame) => frame.kind === 'CampaignSnapshot')).toBe(
      true,
    );
  });

  it('refuses a campaign envelope claiming another player before any payload', async () => {
    // The campaign socket guards EVERY inbound kind at one place rather
    // than per-kind, so the host-intent handler downstream can compare
    // `envelope.playerId` to the registered host and still be safe. That
    // safety is entirely borrowed from this check - a proof of the
    // downstream comparison would prove nothing without it.
    const socket = new MockWireSocket();
    const registry = await makeRegistry();

    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      grantChannel: null,
    });
    socket.inbound({
      kind: 'CampaignHostIntent',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      intent: {
        kind: 'AdvanceDay',
        campaignId: 'campaign-sync',
        intentId: 'intent-impersonated',
        payload: { days: 1 },
      },
    });
    await flushAsyncHandlers();

    expect(sawError(socket, 'AUTH_REJECTED', 'player-mismatch')).toBe(true);
    expect(socket.closes[0]).toMatchObject({ reason: 'player-mismatch' });
    // No campaign state reached the impersonator - not a snapshot, not
    // an event, not the pending-proposal list.
    expect(
      socket.sent.every(
        (message) => message.kind === 'Error' || message.kind === 'Close',
      ),
    ).toBe(true);
  });

  async function bindHost(
    registry: CampaignHostRegistry,
    socket: MockWireSocket,
  ): Promise<void> {
    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_host',
      logger: quietLogger,
      grantChannel: null,
    });
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      role: 'host',
    });
    await flushAsyncHandlers();
  }

  it('refuses a player command while the GM is absent', async () => {
    // The pause has to bite, or it is only a label. A player who stayed
    // connected keeps PLAYER authority and nothing more.
    const registry = await makeRegistry();
    const gm = new MockWireSocket();
    await bindHost(registry, gm);

    const player = new MockWireSocket();
    await joinAsMember(registry, player);

    gm.close();
    await flushAsyncHandlers();
    player.sent.length = 0;

    player.inbound({
      kind: 'CampaignProposal',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      proposal: { kind: 'AdvanceDay', payload: {} },
    });
    await flushAsyncHandlers();

    expect(sawError(player, 'MATCH_PAUSED', 'campaign-paused-gm-absent')).toBe(
      true,
    );
  });

  /** Joins as a durable player who presents no room code. */
  async function joinAsMember(
    registry: Awaited<ReturnType<typeof makeRegistry>>,
    socket: MockWireSocket,
  ): Promise<void> {
    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      grantChannel: null,
      membership: fakeMembership({ active: ['pid_guest'] }),
    });
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
    });
    await flushAsyncHandlers();
  }

  it('tells a connected player when the GM leaves and returns, and names the refused proposal', async () => {
    const registry = await makeRegistry();
    const gm = new MockWireSocket();
    await bindHost(registry, gm);
    const player = new MockWireSocket();
    await joinAsMember(registry, player);
    expect(presenceOf(player)).toEqual(['MatchResumed']);

    gm.close();
    await flushAsyncHandlers();
    expect(presenceOf(player)).toEqual(['MatchResumed', 'MatchPaused']);
    player.inbound({
      kind: 'CampaignProposal',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      proposal: { proposalId: 'proposal-1' },
    });
    await flushAsyncHandlers();
    expect(player.sent).toContainEqual(
      expect.objectContaining({
        code: 'MATCH_PAUSED',
        intentId: 'proposal-1',
      }),
    );

    await bindHost(registry, new MockWireSocket());
    expect(presenceOf(player)).toEqual([
      'MatchResumed',
      'MatchPaused',
      'MatchResumed',
    ]);
  });

  it('answers a member who joined while the GM was away once the GM is back', async () => {
    const registry = await makeRegistry();
    const gm = new MockWireSocket();
    await bindHost(registry, gm);
    gm.close();
    await flushAsyncHandlers();

    const player = new MockWireSocket();
    await joinAsMember(registry, player);
    expect(player.sent.map((frame) => frame.kind)).toEqual(['MatchPaused']);

    await bindHost(registry, new MockWireSocket());
    await flushAsyncHandlers();
    expect(player.sent.map((frame) => frame.kind)).toContain(
      'CampaignSnapshot',
    );
    expect(presenceOf(player).at(-1)).toBe('MatchResumed');
  });

  it('does not let a player resume the campaign by reconnecting', async () => {
    // No implicit promotion. A player's connection arriving is not the
    // GM's, so the pause must survive it - otherwise losing the GM and
    // rejoining as a player would quietly hand the campaign back.
    const registry = await makeRegistry();
    const gm = new MockWireSocket();
    await bindHost(registry, gm);
    gm.close();
    await flushAsyncHandlers();

    const player = new MockWireSocket();
    await joinAsMember(registry, player);

    expect(registry.get('match-campaign')?.syncSession.isPaused()).toBe(true);
  });

  it('resumes when the SAME GM reconnects', async () => {
    // The other half of "no promotion": the pause is not a dead end.
    // Authority waited for them and comes back when they do.
    const registry = await makeRegistry();
    const first = new MockWireSocket();
    await bindHost(registry, first);
    first.close();
    await flushAsyncHandlers();
    expect(registry.get('match-campaign')?.syncSession.isPaused()).toBe(true);

    const second = new MockWireSocket();
    await bindHost(registry, second);

    expect(registry.get('match-campaign')?.syncSession.isPaused()).toBe(false);
  });

  it('does not pause while the GM still holds another connection', async () => {
    // A second tab, or a reconnect that lands before the old socket's
    // close is processed. Tracking presence as a flag paused a session
    // the GM was still sitting in; it is a count for exactly this.
    const registry = await makeRegistry();
    const firstTab = new MockWireSocket();
    const secondTab = new MockWireSocket();
    await bindHost(registry, firstTab);
    await bindHost(registry, secondTab);

    firstTab.close();
    await flushAsyncHandlers();

    expect(registry.get('match-campaign')?.syncSession.isPaused()).toBe(false);

    secondTab.close();
    await flushAsyncHandlers();

    expect(registry.get('match-campaign')?.syncSession.isPaused()).toBe(true);
  });

  it('does not pause when a non-GM connection closes', async () => {
    // A player disconnecting is ordinary. Only the GM's loss pauses.
    const registry = await makeRegistry();
    const gm = new MockWireSocket();
    await bindHost(registry, gm);

    const player = new MockWireSocket();
    await joinAsMember(registry, player);

    player.close();
    await flushAsyncHandlers();

    expect(registry.get('match-campaign')?.syncSession.isPaused()).toBe(false);
  });

  it('cold-recovers a durable member after the invite expired', async () => {
    // Rehydration of a LAUNCHED campaign: the store cleared the code,
    // so the session opens with no invite at all. The member inside it
    // must still get back in - previously the member path re-presented
    // the entry's invite on their behalf, so expiring it locked out
    // exactly the people expiry was never aimed at.
    const registry = await registerWithoutInvite();
    expect(
      registry.get('match-campaign')?.syncSession.getRoomCode(),
    ).toBeNull();

    const socket = new MockWireSocket();
    await joinAsMember(registry, socket);

    expect(socket.sent).not.toContainEqual(
      expect.objectContaining({ kind: 'Error' }),
    );
  });

  it('refuses a newcomer on a campaign whose invite expired', async () => {
    // The control for the row above. A member gets in with nothing; a
    // stranger must not, even holding the code that used to work.
    const registry = await registerWithoutInvite();

    const socket = new MockWireSocket();
    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_stranger',
      logger: quietLogger,
      grantChannel: null,
      membership: fakeMembership(),
    });
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_stranger',
      role: 'guest',
      roomCode: 'ABC234',
    });
    await flushAsyncHandlers();

    expect(socket.sent).toContainEqual(
      expect.objectContaining({ kind: 'Error', code: 'UNKNOWN_MATCH' }),
    );
  });

  it('lets a durable member cold-reconnect with no room code at all', async () => {
    // The reconnection a page reload produces. The first join is an
    // invited newcomer; the SECOND presents no code whatsoever, which is
    // the situation after a client loses whatever it had cached. Before
    // durable membership this was simply a rejected join.
    const registry = await makeRegistry();
    const membership = fakeMembership();

    const first = new MockWireSocket();
    await bindCampaignSyncConnection({
      socket: first,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      grantChannel: null,
      membership,
    });
    first.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
      roomCode: 'ABC234',
    });
    await flushAsyncHandlers();
    expect(membership.bound).toContainEqual({
      participantId: 'pid_guest',
      seat: 'player',
    });

    // Cold restart of the client: brand new socket, no room code.
    const reconnected = new MockWireSocket();
    await bindCampaignSyncConnection({
      socket: reconnected,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      grantChannel: null,
      membership,
    });
    reconnected.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
    });
    await flushAsyncHandlers();

    expect(reconnected.sent).not.toContainEqual(
      expect.objectContaining({ kind: 'Error' }),
    );
  });

  it('still refuses a stranger who presents no room code', async () => {
    // The control. Without it, the row above would pass against a server
    // that had simply stopped checking anything at all.
    const socket = new MockWireSocket();
    const registry = await makeRegistry();

    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_stranger',
      logger: quietLogger,
      grantChannel: null,
      membership: fakeMembership(),
    });
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_stranger',
      role: 'guest',
    });
    await flushAsyncHandlers();

    expect(socket.sent).toContainEqual(
      expect.objectContaining({ kind: 'Error', code: 'UNKNOWN_MATCH' }),
    );
  });

  it('does not fan out to a socket whose join was rejected', async () => {
    // `addSocketToMatch` runs as the FIRST statement of the join
    // handler, before the room code is checked. A guest who presents the
    // wrong code is told UNKNOWN_MATCH and the handler returns - but the
    // socket is already in the broadcast set and nothing removes it, so
    // it keeps receiving every campaign event for a campaign it was
    // refused entry to. Umbrella 6.1: authenticated durable membership
    // must precede registration as a fan-out recipient.
    const rejected = new MockWireSocket();
    const host = new MockWireSocket();
    const registry = await makeRegistry();

    await bindCampaignSyncConnection({
      socket: rejected,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_intruder',
      logger: quietLogger,
      grantChannel: null,
    });
    rejected.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_intruder',
      role: 'guest',
      roomCode: 'ZZZ999',
    });
    await flushAsyncHandlers();

    // The refusal itself is correct and stays correct.
    expect(rejected.sent).toContainEqual(
      expect.objectContaining({ kind: 'Error', code: 'UNKNOWN_MATCH' }),
    );
    const afterRefusal = rejected.sent.length;

    // Now drive a real broadcast on that campaign.
    await bindCampaignSyncConnection({
      socket: host,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_host',
      logger: quietLogger,
      grantChannel: null,
    });
    host.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      role: 'host',
      roomCode: 'ABC234',
    });
    await flushAsyncHandlers();
    host.inbound({
      kind: 'CampaignProposal',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      proposal: {
        proposalId: 'proposal-leak',
        campaignId: 'campaign-sync',
        proposingPlayerId: 'pid_host',
        ts: nowIso(),
        intent: {
          kind: 'SpendFunds',
          campaignId: 'campaign-sync',
          intentId: 'intent-leak',
          payload: { amount: 1_000, reason: 'Ammo' },
        },
      },
    });
    await flushAsyncHandlers();

    // The refused socket must have received NOTHING further.
    expect(rejected.sent.slice(afterRefusal)).toEqual([]);
  });

  describe('a proposal from a socket that only knows the match id', () => {
    const frame = (proposalId: string) => ({
      kind: 'CampaignProposal' as const,
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      proposal: {
        proposalId,
        campaignId: 'campaign-sync',
        proposingPlayerId: 'pid_guest',
        ts: nowIso(),
        intent: {
          kind: 'SpendFunds',
          campaignId: 'campaign-sync',
          intentId: `intent-${proposalId}`,
          payload: { amount: 1_000, reason: 'Ammo' },
        },
      },
    });
    const connect = async () => {
      const registry = await makeRegistry('host-review');
      const socket = new MockWireSocket();
      await bindCampaignSyncConnection({
        socket,
        registry,
        matchId: 'match-campaign',
        verifiedPlayerId: 'pid_guest',
        logger: quietLogger,
        grantChannel: null,
        membership: fakeMembership(),
      });
      const pending = () =>
        registry.get('match-campaign')?.arbiter.getPendingProposals().length;
      return { socket, pending };
    };

    it('is refused and never reaches the game master', async () => {
      const { socket, pending } = await connect();
      socket.inbound(frame('proposal-stranger'));
      await flushAsyncHandlers();
      expect(sawError(socket, 'AUTH_REJECTED', 'campaign-not-a-member')).toBe(
        true,
      );
      expect(pending()).toBe(0);
    });

    it('is taken right behind the join that seats the player', async () => {
      const { socket, pending } = await connect();
      socket.inbound({
        kind: 'CampaignJoin',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId: 'pid_guest',
        role: 'guest',
        roomCode: 'ABC234',
      });
      socket.inbound(frame('proposal-member'));
      await flushAsyncHandlers();
      expect(pending()).toBe(1);
    });
  });

  it('refuses a proposal attributed to someone else', async () => {
    // The inbound guard proves `envelope.playerId`, but the proposal
    // carries its OWN `proposingPlayerId` one level down, and that was
    // never compared. The GM's review screen renders it verbatim, so an
    // unchecked field decides whose name the GM sees next to a request
    // they are about to approve.
    const registry = await makeRegistry('host-review');
    const guest = new MockWireSocket();
    await bindAndJoin(registry, guest, 'pid_guest');
    await flushAsyncHandlers();
    guest.sent.length = 0;

    guest.inbound({
      kind: 'CampaignProposal',
      matchId: 'match-campaign',
      ts: nowIso(),
      // Matches the proved identity, so the envelope guard is satisfied.
      playerId: 'pid_guest',
      proposal: {
        proposalId: 'proposal-misattributed',
        campaignId: 'campaign-sync',
        // ...but the proposal names someone else as its author.
        proposingPlayerId: 'pid_other',
        ts: nowIso(),
        intent: {
          kind: 'SpendFunds',
          campaignId: 'campaign-sync',
          intentId: 'intent-misattributed',
          payload: { amount: 750_000, reason: 'Not my idea' },
        },
      },
    });
    await flushAsyncHandlers();

    expect(
      sawError(guest, 'AUTH_REJECTED', 'campaign-proposal-attribution'),
    ).toBe(true);
    // Refusing must also mean not queueing it for the GM to see.
    expect(
      registry.get('match-campaign')?.arbiter.getPendingProposals().length,
    ).toBe(0);
  });

  it('refuses a decision from anyone but the GM', async () => {
    // GM review is the entire point of `host-review` mode. Without this
    // a guest could submit a proposal and immediately approve their own,
    // committing it to the campaign with the GM never consulted.
    const registry = await makeRegistry('host-review');
    const guest = new MockWireSocket();
    await bindAndJoin(registry, guest, 'pid_guest');
    await flushAsyncHandlers();

    guest.inbound({
      kind: 'CampaignProposal',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      proposal: {
        proposalId: 'proposal-self-approved',
        campaignId: 'campaign-sync',
        proposingPlayerId: 'pid_guest',
        ts: nowIso(),
        intent: {
          kind: 'SpendFunds',
          campaignId: 'campaign-sync',
          intentId: 'intent-self-approved',
          payload: { amount: 500_000, reason: 'Helping myself' },
        },
      },
    });
    await flushAsyncHandlers();
    guest.sent.length = 0;

    // The guest now approves their OWN proposal.
    guest.inbound({
      kind: 'CampaignDecision',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      proposalId: 'proposal-self-approved',
      decision: 'approve',
    });
    await flushAsyncHandlers();

    expect(
      sawError(guest, 'AUTH_REJECTED', 'campaign-decision-requires-gm'),
    ).toBe(true);
    // And nothing was decided: the proposal is still waiting for the GM.
    expect(
      registry.get('match-campaign')?.arbiter.getPendingProposals().length,
    ).toBe(1);
  });

  it('routes a guest proposal through the server arbiter and broadcasts committed events', async () => {
    const socket = new MockWireSocket();
    const registry = await makeRegistry();

    await bindAndJoin(registry, socket, 'pid_guest');
    await flushAsyncHandlers();

    socket.inbound(spendGuestProposal());
    await flushAsyncHandlers();

    expect(socket.sent).toContainEqual(
      expect.objectContaining({
        kind: 'CampaignDecision',
        proposalId: 'proposal-spend',
        result: expect.objectContaining({ status: 'committed' }),
      }),
    );
    expect(socket.sent).toContainEqual(
      expect.objectContaining({
        kind: 'CampaignEvent',
        event: expect.objectContaining({ type: 'FundsChanged' }),
      }),
    );
  });

  it('routes an authenticated host intent through the registered host and pushes the guest event', async () => {
    const hostSocket = new MockWireSocket();
    const guestSocket = new MockWireSocket();
    const registry = await makeRegistry();
    await joinHostAndGuest(registry, hostSocket, guestSocket);
    guestSocket.sent.length = 0;

    hostSocket.inbound({
      kind: 'CampaignHostIntent',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      intent: {
        kind: 'AdvanceDay',
        campaignId: 'campaign-sync',
        intentId: 'host-day-1',
        payload: { days: 1 },
      },
    });
    await flushAsyncHandlers();

    expect(registry.get('match-campaign')?.host.getState().day).toBe(1);
    expect(guestSocket.sent).toContainEqual(
      expect.objectContaining({
        kind: 'CampaignEvent',
        event: expect.objectContaining({
          type: 'CampaignDayAdvanced',
          payload: { newDay: 1 },
        }),
      }),
    );
  });

  it('rejects a guest attempting to send a host-only campaign intent', async () => {
    const guestSocket = new MockWireSocket();
    const registry = await makeRegistry();
    await bindCampaignSyncConnection({
      socket: guestSocket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      grantChannel: null,
    });

    guestSocket.inbound({
      kind: 'CampaignHostIntent',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      intent: {
        kind: 'AdvanceDay',
        campaignId: 'campaign-sync',
        intentId: 'guest-day-1',
        payload: { days: 1 },
      },
    });
    await flushAsyncHandlers();

    expect(registry.get('match-campaign')?.host.getState().day).toBe(0);
    expect(guestSocket.sent).toContainEqual(
      expect.objectContaining({
        kind: 'Error',
        code: 'AUTH_REJECTED',
        intentId: 'guest-day-1',
      }),
    );
  });

  it('broadcasts post-battle reconciliation events to joined campaign-sync guests', async () => {
    const guestSocket = new MockWireSocket();
    const registry = await makeRegistry();

    await bindAndJoin(registry, guestSocket, 'pid_guest');
    await flushAsyncHandlers();
    guestSocket.sent.length = 0;

    const entry = registry.get('match-campaign');
    expect(entry).not.toBeNull();
    await reconcileCoopBattle(entry!.host, {
      campaignId: 'campaign-sync',
      matchId: 'battle-post-1',
      fundsDelta: -25_000,
      fundsReason: 'Repair costs',
      salvageValue: 75_000,
      rosterChanges: [
        {
          unitId: 'unit-A',
          designation: 'Atlas AS7-D',
          status: 'damaged',
        },
      ],
    });
    await flushAsyncHandlers();

    const eventTypes = guestSocket.sent.flatMap((message) =>
      message.kind === 'CampaignEvent' ? [message.event.type] : [],
    );
    expect(eventTypes).toEqual([
      'FundsChanged',
      'SalvageAllocated',
      'RosterUnitChanged',
    ]);
  });

  it('round-trips a host-review proposal from guest to host decision', async () => {
    const hostSocket = new MockWireSocket();
    const guestSocket = new MockWireSocket();
    const registry = await makeRegistry('host-review');

    await joinHostAndGuest(registry, hostSocket, guestSocket);

    guestSocket.inbound(spendGuestProposal());
    await flushAsyncHandlers();

    expect(guestSocket.sent).toContainEqual(
      expect.objectContaining({
        kind: 'CampaignDecision',
        proposalId: 'proposal-spend',
        result: { status: 'pending', proposalId: 'proposal-spend' },
      }),
    );
    expect(hostSocket.sent).toContainEqual(
      expect.objectContaining({
        kind: 'CampaignProposal',
        proposal: expect.objectContaining({
          proposal: expect.objectContaining({ proposalId: 'proposal-spend' }),
          balanceAtSubmit: 1_000_000,
          effectSummary: expect.stringContaining('Spend'),
        }),
      }),
    );

    hostSocket.inbound({
      kind: 'CampaignDecision',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      proposalId: 'proposal-spend',
      decision: 'approve',
    });
    await flushAsyncHandlers();

    expect(guestSocket.sent).toContainEqual(
      expect.objectContaining({
        kind: 'CampaignDecision',
        proposalId: 'proposal-spend',
        result: expect.objectContaining({ status: 'committed' }),
      }),
    );
    expect(hostSocket.sent).toContainEqual(
      expect.objectContaining({
        kind: 'CampaignEvent',
        event: expect.objectContaining({ type: 'FundsChanged' }),
      }),
    );
  });

  it('rejects unknown campaign frame kinds loudly', async () => {
    const socket = new MockWireSocket();
    const registry = await makeRegistry();

    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      grantChannel: null,
    });
    socket.inbound({
      kind: 'CampaignTimeTravel',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
    });
    await flushAsyncHandlers();

    expect(socket.sent).toContainEqual(
      expect.objectContaining({
        kind: 'Error',
        code: 'BAD_ENVELOPE',
        reason: expect.stringContaining('Unknown campaign-sync frame kind'),
      }),
    );
  });

  it('lets players change their force and the game master set it', async () => {
    const hostSocket = new MockWireSocket();
    const guestSocket = new MockWireSocket();
    const registry = await makeRegistry();
    for (const [socket, playerId, role] of [
      [hostSocket, 'pid_host', 'host'],
      [guestSocket, 'pid_guest', 'guest'],
    ] as const) {
      await bindCampaignSyncConnection({
        socket,
        registry,
        matchId: 'match-campaign',
        verifiedPlayerId: playerId,
        logger: quietLogger,
        grantChannel: null,
      });
      socket.inbound({
        kind: 'CampaignJoin',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId,
        role,
        roomCode: 'ABC234',
      });
    }
    await flushAsyncHandlers();
    const picks = () =>
      Object.fromEntries(
        (
          registry
            .get('match-campaign')
            ?.getParticipationRecords('mission-alpha') ?? []
        ).map((record) => [record.playerId, record.force?.id ?? 'hq']),
      );
    const send = async (
      socket: MockWireSocket,
      playerId: string,
      forceId: string | undefined,
      extra: Record<string, unknown> = {},
    ) => {
      socket.inbound({
        kind: 'CampaignParticipation',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId,
        ...extra,
        participation: {
          missionId: 'mission-alpha',
          choice: forceId ? 'deploy' : 'command-hq',
          ...(forceId ? { forceId } : {}),
        },
      });
      await flushAsyncHandlers();
    };

    await send(hostSocket, 'pid_host', 'force-host');
    await send(guestSocket, 'pid_guest', undefined);
    expect(picks()).toEqual({ pid_host: 'force-host', pid_guest: 'hq' });

    // A change of mind is recorded; another player's force is not theirs.
    await send(guestSocket, 'pid_guest', 'force-guest');
    await send(guestSocket, 'pid_guest', 'force-host');
    expect(sawError(guestSocket, 'INVALID_INTENT', 'foreign-force')).toBe(true);
    await send(guestSocket, 'pid_guest', undefined, {
      forPlayerId: 'pid_host',
    });
    expect(sawError(guestSocket, 'INVALID_INTENT', 'host-only')).toBe(true);
    expect(picks()).toEqual({
      pid_host: 'force-host',
      pid_guest: 'force-guest',
    });

    // The game master gives the guest the host's force: they swap.
    hostSocket.sent.length = 0;
    guestSocket.sent.length = 0;
    await send(hostSocket, 'pid_host', 'force-host', {
      forPlayerId: 'pid_guest',
    });
    expect(picks()).toEqual({
      pid_host: 'force-guest',
      pid_guest: 'force-host',
    });
    for (const socket of [hostSocket, guestSocket])
      expect(
        socket.sent.filter((frame) => frame.kind === 'CampaignParticipation'),
      ).toHaveLength(2);

    // Opening the page again keeps what stands and hears it.
    guestSocket.sent.length = 0;
    await send(guestSocket, 'pid_guest', undefined, { asDefault: true });
    expect(guestSocket.sent).toContainEqual(
      expect.objectContaining({
        kind: 'CampaignParticipation',
        playerId: 'pid_guest',
        participation: expect.objectContaining({ forceId: 'force-host' }),
      }),
    );
    expect(picks()).toMatchObject({ pid_guest: 'force-host' });

    // The host's ground reaches everybody, with no pick changed; only the
    // host's own pick can set it or take it back.
    const heardGrounds = () =>
      guestSocket.sent.flatMap((frame) =>
        frame.kind === 'CampaignParticipation'
          ? [[frame.role, frame.ground]]
          : [],
      );
    const said = async (
      ...pick: Parameters<typeof send>
    ): Promise<ReturnType<typeof heardGrounds>> => {
      guestSocket.sent.length = 0;
      await send(...pick);
      return heardGrounds().sort();
    };
    const woods = [
      ['guest', undefined],
      ['host', 'Heavy Woods'],
    ];
    const byDefault = { asDefault: true };
    expect(
      await said(hostSocket, 'pid_host', 'force-guest', {
        ...byDefault,
        ground: 'Heavy Woods',
      }),
    ).toEqual(woods);
    expect(
      await said(guestSocket, 'pid_guest', undefined, {
        ...byDefault,
        ground: 'Clear',
      }),
    ).toEqual(woods);
    await send(hostSocket, 'pid_host', 'force-host', {
      forPlayerId: 'pid_guest',
    });
    expect(await said(guestSocket, 'pid_guest', undefined, byDefault)).toEqual(
      woods,
    );
    expect(
      await said(hostSocket, 'pid_host', 'force-guest', byDefault),
    ).toEqual([
      ['guest', undefined],
      ['host', undefined],
    ]);

    // Removing a player frees their force for the others.
    await registry.get('match-campaign')?.host.applyHostIntent({
      kind: 'RemoveParticipant',
      campaignId: registry.get('match-campaign')?.campaignId ?? '',
      intentId: 'remove-guest',
      payload: { participantId: 'pid_guest' },
    });
    expect(picks()).toEqual({ pid_host: 'force-guest' });
  });

  it('broadcasts participation choices and records them in the registry', async () => {
    const hostSocket = new MockWireSocket();
    const guestSocket = new MockWireSocket();
    const registry = await makeRegistry();
    const choice = {
      missionId: 'mission-alpha',
      forceId: 'force-guest',
      choice: 'deploy',
    };

    await joinHostAndGuest(registry, hostSocket, guestSocket);
    const records = () =>
      registry
        .get('match-campaign')
        ?.getParticipationRecords('mission-alpha') ?? [];

    participate(guestSocket, choice);
    await flushAsyncHandlers();
    expect(records()[0]).toMatchObject({
      playerId: 'pid_guest',
      role: 'guest',
      choice: 'deploy',
      force: { id: 'force-guest' },
    });
    participate(guestSocket, choice);
    await flushAsyncHandlers();
    expect(records()).toHaveLength(1);

    guestSocket.sent.length = 0;
    participate(guestSocket, {
      missionId: 'mission-alpha',
      playerId: 'pid_host',
      role: 'host',
      choice: 'deploy',
      force: { id: 'force-guest', unitIds: ['unit-forged'] },
    });
    await flushAsyncHandlers();
    expect(sawError(guestSocket, 'BAD_ENVELOPE')).toBe(true);
    expect(records()).toHaveLength(1);

    guestSocket.sent.length = 0;
    participate(guestSocket, { ...choice, forceId: 'foreign-force' });
    await flushAsyncHandlers();
    expect(sawError(guestSocket, 'INVALID_INTENT', 'foreign-force')).toBe(true);

    registry.get('match-campaign')?.advanceRevision(1);
    guestSocket.sent.length = 0;
    participate(guestSocket, choice);
    await flushAsyncHandlers();
    expect(sawError(guestSocket, 'INVALID_INTENT', 'stale-revision')).toBe(
      true,
    );

    expect(hostSocket.sent).toContainEqual(
      expect.objectContaining({
        kind: 'CampaignParticipation',
        playerId: 'pid_guest',
        role: 'guest',
        participation: expect.objectContaining(choice),
      }),
    );
    expect(records()).toEqual([
      expect.objectContaining({
        playerId: 'pid_guest',
        role: 'guest',
        choice: 'deploy',
      }),
    ]);
  });

  describe('campaign progression requires convergence', () => {
    // A behind guest who is live and was handed the head holds an
    // AdvanceDay for up to PROGRESSION_ACK_WAIT_MS; fake timers run that
    // window out without a real sleep.
    beforeEach(() => {
      jest.useFakeTimers({
        doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'],
      });
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    async function outwaitAckWindow(): Promise<void> {
      jest.advanceTimersByTime(PROGRESSION_ACK_WAIT_MS);
      await flushAsyncHandlers();
    }

    async function bindPlayer(
      registry: CampaignHostRegistry,
      playerId: string,
      extras: {
        membership?: ReturnType<typeof fakeMembership>;
      } = {},
    ): Promise<MockWireSocket> {
      const socket = new MockWireSocket();
      await bindCampaignSyncConnection({
        socket,
        registry,
        matchId: 'match-campaign',
        verifiedPlayerId: playerId,
        logger: quietLogger,
        grantChannel: null,
        membership: extras.membership,
      });
      return socket;
    }

    function joinAs(
      socket: MockWireSocket,
      playerId: string,
      role: 'host' | 'guest',
      extras: { lastSeq?: number } = {},
    ): void {
      socket.inbound({
        kind: 'CampaignJoin',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId,
        role,
        ...(role === 'guest' ? { roomCode: 'ABC234' } : {}),
        ...(extras.lastSeq !== undefined ? { lastSeq: extras.lastSeq } : {}),
      });
    }

    function sendHostIntent(
      socket: MockWireSocket,
      intent: {
        kind: 'AdvanceDay' | 'SpendFunds';
        intentId: string;
        payload: Record<string, unknown>;
      },
    ): void {
      socket.inbound({
        kind: 'CampaignHostIntent',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId: 'pid_host',
        intent: {
          kind: intent.kind,
          campaignId: 'campaign-sync',
          intentId: intent.intentId,
          payload: intent.payload,
        },
      } as Record<string, unknown>);
    }

    function sendCampaignAck(
      socket: MockWireSocket,
      playerId: string,
      revision: number,
    ): void {
      socket.inbound({
        kind: 'CampaignAck',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId,
        campaignId: 'campaign-sync',
        revision,
      });
    }

    function readEventSequence(message: IServerMessage): number | null {
      if (message.kind !== 'CampaignEvent') return null;
      if (typeof message.event !== 'object' || message.event === null) {
        return null;
      }
      const sequence = (message.event as { sequence?: unknown }).sequence;
      return typeof sequence === 'number' ? sequence : null;
    }

    function latestGuestEventSequence(socket: MockWireSocket): number {
      const sequences = socket.sent
        .map(readEventSequence)
        .filter((sequence): sequence is number => sequence !== null);
      expect(sequences.length).toBeGreaterThan(0);
      return Math.max(...sequences);
    }

    function sawNotConverged(
      socket: MockWireSocket,
      playerId: string,
    ): boolean {
      return socket.sent.some(
        (message) =>
          message.kind === 'Error' &&
          message.code === 'CAMPAIGN_NOT_CONVERGED' &&
          typeof message.reason === 'string' &&
          message.reason.includes(playerId) &&
          message.reason.includes('requiredRevision'),
      );
    }

    async function openHostAndGuest(
      arbitrationMode: 'auto-approve' | 'host-review' = 'auto-approve',
      extras: {
        membership?: ReturnType<typeof fakeMembership>;
      } = {},
    ): Promise<{
      registry: CampaignHostRegistry;
      host: MockWireSocket;
      guest: MockWireSocket;
    }> {
      const registry = await makeRegistry(arbitrationMode);
      const host = await bindPlayer(registry, 'pid_host');
      const guest = await bindPlayer(registry, 'pid_guest', extras);
      joinAs(host, 'pid_host', 'host');
      joinAs(guest, 'pid_guest', 'guest');
      await flushAsyncHandlers();
      return { registry, host, guest };
    }

    async function putGuestBehind(host: MockWireSocket): Promise<void> {
      sendHostIntent(host, {
        kind: 'SpendFunds',
        intentId: 'spend-to-diverge',
        payload: { amount: 1_000, reason: 'Parts' },
      });
      await flushAsyncHandlers();
    }

    /** AdvanceDay is refused until the behind guest acks, then commits. */
    async function refusedUntilAcked(
      registry: CampaignHostRegistry,
      host: MockWireSocket,
      guest: MockWireSocket,
      revision: number,
      label: string,
    ): Promise<void> {
      sendHostIntent(host, {
        kind: 'AdvanceDay',
        intentId: `advance-before-${label}`,
        payload: { days: 1 },
      });
      await flushAsyncHandlers();
      await outwaitAckWindow();
      expect(sawNotConverged(host, 'pid_guest')).toBe(true);
      expect(registry.get('match-campaign')?.host.getState().day).toBe(0);

      sendCampaignAck(guest, 'pid_guest', revision);
      await flushAsyncHandlers();
      host.sent.length = 0;
      sendHostIntent(host, {
        kind: 'AdvanceDay',
        intentId: `advance-after-${label}`,
        payload: { days: 1 },
      });
      await flushAsyncHandlers();

      expect(sawError(host, 'CAMPAIGN_NOT_CONVERGED')).toBe(false);
      expect(registry.get('match-campaign')?.host.getState().day).toBe(1);
    }

    it('refuses AdvanceDay while a guest is behind on an old ack', async () => {
      const membership = fakeMembership({ active: ['pid_guest'] });
      const { registry, host } = await openHostAndGuest('auto-approve', {
        membership,
      });
      await putGuestBehind(host);

      sendHostIntent(host, {
        kind: 'AdvanceDay',
        intentId: 'advance-blocked',
        payload: { days: 1 },
      });
      await flushAsyncHandlers();
      await outwaitAckWindow();

      expect(sawNotConverged(host, 'pid_guest')).toBe(true);
      expect(registry.get('match-campaign')?.host.getState().day).toBe(0);
    });

    it('commits AdvanceDay once every retained participant is converged', async () => {
      const { registry, host } = await openHostAndGuest();

      sendHostIntent(host, {
        kind: 'AdvanceDay',
        intentId: 'advance-converged',
        payload: { days: 1 },
      });
      await flushAsyncHandlers();

      expect(sawError(host, 'CAMPAIGN_NOT_CONVERGED')).toBe(false);
      expect(registry.get('match-campaign')?.host.getState().day).toBe(1);
    });

    it('a CampaignAck from a behind guest lets the previously refused AdvanceDay commit', async () => {
      const { registry, host, guest } = await openHostAndGuest();
      await putGuestBehind(host);
      const revision = latestGuestEventSequence(guest);

      await refusedUntilAcked(registry, host, guest, revision, 'ack');
    });

    it('commits SpendFunds while a guest is behind', async () => {
      const { registry, host } = await openHostAndGuest();
      await putGuestBehind(host);
      const afterFirst = registry
        .get('match-campaign')
        ?.host.getState().balance;

      sendHostIntent(host, {
        kind: 'SpendFunds',
        intentId: 'spend-while-behind',
        payload: { amount: 500, reason: 'Ammo' },
      });
      await flushAsyncHandlers();

      expect(sawError(host, 'CAMPAIGN_NOT_CONVERGED')).toBe(false);
      expect(registry.get('match-campaign')?.host.getState().balance).toBe(
        (afterFirst ?? 0) - 500,
      );
      expect(registry.get('match-campaign')?.host.getState().day).toBe(0);
    });

    it('refuses an auto-approved AdvanceDay proposal while a participant is behind', async () => {
      // In auto-approve mode, SUBMITTING an AdvanceDay proposal commits
      // it immediately - so the gate must run before submission there.
      // The proposal is refused outright, not queued: queuing it would
      // commit it the moment the arbiter saw it.
      const { registry, host, guest } = await openHostAndGuest('auto-approve');
      await putGuestBehind(host);

      guest.inbound(advanceProposal('auto-advance-blocked'));
      await flushAsyncHandlers();
      await outwaitAckWindow();

      expect(sawNotConverged(guest, 'pid_guest')).toBe(true);
      expect(registry.get('match-campaign')?.host.getState().day).toBe(0);
      expect(
        registry.get('match-campaign')?.arbiter.getPendingProposals().length,
      ).toBe(0);
    });

    it('refuses an approved AdvanceDay proposal while a participant is behind', async () => {
      const { registry, host, guest } = await openHostAndGuest('host-review');
      await putGuestBehind(host);

      guest.inbound(advanceProposal('advance-blocked'));
      await flushAsyncHandlers();
      host.inbound({
        kind: 'CampaignDecision',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId: 'pid_host',
        proposalId: 'proposal-advance-blocked',
        decision: 'approve',
      });
      await flushAsyncHandlers();
      await outwaitAckWindow();

      expect(sawNotConverged(host, 'pid_guest')).toBe(true);
      expect(registry.get('match-campaign')?.host.getState().day).toBe(0);
      expect(
        registry.get('match-campaign')?.arbiter.getPendingProposals().length,
      ).toBe(1);
    });

    it('a reconnecting guest must ack the resync tail before AdvanceDay commits', async () => {
      const { registry, host, guest } = await openHostAndGuest();
      guest.close();
      await flushAsyncHandlers();
      await putGuestBehind(host);

      const rejoined = await bindPlayer(registry, 'pid_guest');
      joinAs(rejoined, 'pid_guest', 'guest', { lastSeq: 0 });
      await flushAsyncHandlers();
      expect(rejoined.sent).toContainEqual(
        expect.objectContaining({
          kind: 'CampaignEvent',
          event: expect.objectContaining({ type: 'FundsChanged' }),
        }),
      );
      const revision = latestGuestEventSequence(rejoined);

      await refusedUntilAcked(registry, host, rejoined, revision, 'resync-ack');
    });

    /** Today's refusal for the current gate, as the session formats it. */
    async function currentRefusalReason(
      registry: CampaignHostRegistry,
    ): Promise<string> {
      const gate = await registry
        .get('match-campaign')
        ?.syncSession.evaluateScenarioLaunch();
      assert.ok(gate && !gate.ok, 'expected a refusing gate');
      return formatCampaignProgressionRefusalReason(gate);
    }

    function notConvergedReasons(socket: MockWireSocket): string[] {
      return socket.sent.flatMap((message) =>
        message.kind === 'Error' &&
        message.code === 'CAMPAIGN_NOT_CONVERGED' &&
        typeof message.reason === 'string'
          ? [message.reason]
          : [],
      );
    }

    /** The committed log, minus wall-clock stamps. */
    async function committedEvents(
      registry: CampaignHostRegistry,
    ): Promise<unknown[]> {
      const entry = registry.get('match-campaign');
      assert.ok(entry);
      const events = await entry.host.getEventLog().getCampaignEvents(0);
      return events.map(({ ts: _ts, ...rest }) => rest);
    }

    // What a command was let through on can be out of date once the host's lock
    // is free, so it is judged again there.
    describe('judges a command that waited its turn again', () => {
      type Host = NonNullable<ReturnType<CampaignHostRegistry['get']>>['host'];
      type Doors = Parameters<Parameters<Host['runBatchExclusive']>[0]>[0];
      type Kind = 'AdvanceDay' | 'SpendFunds';
      type World = Awaited<ReturnType<typeof seated>>;

      const ROUTES = ['host command', 'auto-approved proposal', 'approval'];
      const COMMANDS = ROUTES.flatMap((route) =>
        (['AdvanceDay', 'SpendFunds'] as const).map(
          (kind) => [kind, route] as const,
        ),
      );
      const COMMITTED = {
        AdvanceDay: { day: 1, balance: 1_000_000 },
        SpendFunds: { day: 0, balance: 950_000 },
      };

      const proposalOf = (kind: Kind) =>
        kind === 'AdvanceDay'
          ? advanceProposal('queued')
          : spendGuestProposal();

      /** Both seats joined, their memberships in one store. */
      async function seated(route: string, kind: Kind = 'AdvanceDay') {
        const membership = fakeMembership({
          active: ['pid_host', 'pid_guest'],
        });
        const registry = await makeRegistry(
          route === 'approval' ? 'host-review' : 'auto-approve',
        );
        const host = await bindPlayer(registry, 'pid_host', { membership });
        const guest = await bindPlayer(registry, 'pid_guest', { membership });
        joinAs(host, 'pid_host', 'host');
        joinAs(guest, 'pid_guest', 'guest');
        await flushAsyncHandlers();
        const entry = registry.get('match-campaign');
        assert.ok(entry);
        const { proposalId } = proposalOf(kind).proposal;
        if (route === 'approval') {
          guest.inbound(proposalOf(kind));
          await flushAsyncHandlers();
          expect(entry.arbiter.getPendingProposals()).toHaveLength(1);
        }
        const asker = route === 'auto-approved proposal' ? guest : host;
        asker.sent.length = 0;
        return {
          membership,
          host,
          guest,
          asker,
          entry,
          route,
          kind,
          proposalId,
        };
      }

      function decide(
        { host, proposalId }: World,
        decision: 'approve' | 'veto',
      ): void {
        host.inbound({
          kind: 'CampaignDecision',
          matchId: 'match-campaign',
          ts: nowIso(),
          playerId: 'pid_host',
          proposalId,
          decision,
        });
      }

      function ask(world: World): void {
        const { host, guest, route, kind } = world;
        if (route === 'host command')
          sendHostIntent(host, {
            kind,
            intentId: 'command-queued',
            payload:
              kind === 'AdvanceDay'
                ? { days: 1 }
                : { amount: 50_000, reason: 'Ammo' },
          });
        else if (route === 'approval') decide(world, 'approve');
        else guest.inbound(proposalOf(kind));
      }

      /** `send` waits for the lock while `first` runs under it. */
      async function behind(
        { entry: { host } }: World,
        send: () => unknown,
        first: (doors: Doors) => unknown = () => undefined,
      ): Promise<void> {
        let release = (): void => undefined;
        const held = host.runBatchExclusive(async (doors) => {
          await new Promise<void>((resolve) => (release = resolve));
          await first(doors);
        });
        await send();
        await flushAsyncHandlers();
        release();
        await held;
        await flushAsyncHandlers();
        await flushAsyncHandlers();
      }

      const spendFirst = (doors: Doors) =>
        doors.applyHostIntent({
          kind: 'SpendFunds',
          campaignId: 'campaign-sync',
          intentId: 'spend-between',
          payload: { amount: 1_000, reason: 'Parts' },
        });

      const remove = (host: MockWireSocket) =>
        host.inbound({
          kind: 'CampaignHostIntent',
          matchId: 'match-campaign',
          ts: nowIso(),
          playerId: 'pid_host',
          intent: {
            kind: 'RemoveParticipant',
            campaignId: 'campaign-sync',
            intentId: 'remove-guest',
            payload: { participantId: 'pid_guest' },
          },
        });

      /** The removal is ahead of the command in the queue. */
      const removeThenAsk = async (world: World): Promise<void> => {
        remove(world.host);
        await flushAsyncHandlers();
        ask(world);
      };

      /** The refused command changed nothing and can be asked for again. */
      function expectUntouched(
        { entry, route, proposalId }: World,
        before: unknown,
      ): void {
        expect(entry.host.getState()).toEqual(before);
        expect(entry.arbiter.getPendingProposals()).toHaveLength(
          route === 'approval' ? 1 : 0,
        );
        expect(entry.arbiter.hasSubmittedProposal(proposalId)).toBe(
          route === 'approval',
        );
      }

      it.each(ROUTES)(
        'refuses the day of the %s once a player is behind, and takes it again later',
        async (route) => {
          const world = await seated(route);
          const { asker, entry, guest } = world;

          await behind(world, () => ask(world), spendFirst);

          expect(sawNotConverged(asker, 'pid_guest')).toBe(true);
          expect(entry.host.getState()).toMatchObject({
            day: 0,
            balance: 999_000,
          });
          expect(asker.sent.map(({ kind }) => kind)).not.toContain(
            'CampaignDecision',
          );

          // Nothing was used up: the same request is good once they caught up.
          sendCampaignAck(guest, 'pid_guest', latestGuestEventSequence(guest));
          await flushAsyncHandlers();
          ask(world);
          await flushAsyncHandlers();
          expect(entry.host.getState().day).toBe(1);
        },
      );

      it.each(ROUTES)(
        'holds back no other %s for a player who is behind',
        async (route) => {
          const world = await seated(route, 'SpendFunds');
          await behind(world, () => ask(world), spendFirst);

          expect(world.entry.host.getState().balance).toBe(949_000);
        },
      );

      it.each(COMMANDS)(
        'refuses the %s of the %s once the game master has gone',
        async (kind, route) => {
          const world = await seated(route, kind);
          const { asker, entry, host } = world;
          const before = entry.host.getState();

          await behind(
            world,
            () => ask(world),
            () => host.close(),
          );

          expect(entry.syncSession.isPaused()).toBe(true);
          expectUntouched(world, before);
          if (asker !== host)
            expect(
              sawError(asker, 'MATCH_PAUSED', 'campaign-paused-gm-absent'),
            ).toBe(true);
        },
      );

      it.each(COMMANDS)(
        'refuses the %s of the %s once the seat of its sender is gone',
        async (kind, route) => {
          const world = await seated(route, kind);
          const { asker, entry, guest, membership } = world;
          const before = entry.host.getState();

          await behind(
            world,
            () => ask(world),
            () =>
              membership.revoke({
                participantId: asker === guest ? 'pid_guest' : 'pid_host',
                revokedAt: nowIso(),
              }),
          );

          expect(sawError(asker, 'AUTH_REJECTED', 'membership-revoked')).toBe(
            true,
          );
          expectUntouched(world, before);
        },
      );

      it.each(['AdvanceDay', 'SpendFunds'] as const)(
        'takes no %s from a player removed just before it',
        async (kind) => {
          const world = await seated('auto-approved proposal', kind);
          await behind(world, () => removeThenAsk(world));

          expect(
            sawError(world.guest, 'AUTH_REJECTED', 'membership-revoked'),
          ).toBe(true);
          expect(world.entry.host.getState()).toMatchObject({
            day: 0,
            balance: 1_000_000,
          });
        },
      );

      describe('approving the order of a player who was removed', () => {
        const KINDS = ['AdvanceDay', 'SpendFunds'] as const;

        function expectRejected({ entry, host, proposalId }: World): void {
          expect(entry.host.getState()).toMatchObject({
            day: 0,
            balance: 1_000_000,
          });
          // Settled like any order that is no longer valid, so it leaves the
          // game master's list.
          expect(entry.arbiter.getPendingProposals()).toEqual([]);
          expect(host.sent).toContainEqual(
            expect.objectContaining({
              kind: 'CampaignDecision',
              proposalId,
              result: expect.objectContaining({
                status: 'mechanically-rejected',
                reason: 'not-a-participant',
              }),
            }),
          );
        }

        it.each(KINDS)('commits no %s', async (kind) => {
          const world = await seated('approval', kind);
          remove(world.host);
          await flushAsyncHandlers();
          ask(world);
          await flushAsyncHandlers();
          expectRejected(world);
        });

        it.each(KINDS)(
          'commits no %s when the removal came while it waited',
          async (kind) => {
            const world = await seated('approval', kind);
            await behind(world, () => removeThenAsk(world));
            expectRejected(world);
          },
        );

        it.each(KINDS)('commits the %s of one invited again', async (kind) => {
          const world = await seated('approval', kind);
          remove(world.host);
          await flushAsyncHandlers();
          world.membership.bind({ participantId: 'pid_guest', seat: 'player' });
          ask(world);
          await flushAsyncHandlers();
          expect(world.entry.host.getState()).toMatchObject(COMMITTED[kind]);
        });
      });

      it('waits for no player removed just before the day', async () => {
        const world = await seated('host command');
        await behind(world, () => removeThenAsk(world));

        expect(sawError(world.host, 'CAMPAIGN_NOT_CONVERGED')).toBe(false);
        expect(world.entry.host.getState().day).toBe(1);
      });

      it.each(COMMANDS)(
        'commits the %s of the %s sent twice once',
        async (kind, route) => {
          const world = await seated(route, kind);
          const { asker, entry } = world;
          await behind(world, () => {
            ask(world);
            ask(world);
          });

          expect(sawError(asker, 'CAMPAIGN_NOT_CONVERGED')).toBe(false);
          expect(entry.host.getState()).toMatchObject(COMMITTED[kind]);
          // Both copies of a host command are acknowledged.
          expect(
            asker.sent.filter((frame) => frame.kind === 'IntentAck'),
          ).toHaveLength(route === 'host command' ? 2 : 0);
        },
      );

      describe('a force the game master picks for a player', () => {
        const picksOf = ({ entry }: World) =>
          entry.getParticipationRecords('mission-alpha');
        const pickForGuest = ({ host }: World) =>
          host.inbound({
            kind: 'CampaignParticipation',
            matchId: 'match-campaign',
            ts: nowIso(),
            playerId: 'pid_host',
            forPlayerId: 'pid_guest',
            participation: {
              missionId: 'mission-alpha',
              choice: 'deploy',
              forceId: 'force-guest',
            },
          });
        const PICKED = expect.objectContaining({
          playerId: 'pid_guest',
          force: expect.objectContaining({ id: 'force-guest' }),
        });

        it.each(['pid_host', 'pid_guest'])(
          'is not recorded once the seat of %s is gone',
          async (participantId) => {
            const world = await seated('host command');
            const { entry, guest, host, membership } = world;
            const before = [picksOf(world), entry.host.getState()];
            guest.sent.length = 0;

            await behind(
              world,
              () => pickForGuest(world),
              () => membership.revoke({ participantId, revokedAt: nowIso() }),
            );

            expect([picksOf(world), entry.host.getState()]).toEqual(before);
            expect(sawError(host, 'INVALID_INTENT', 'not-a-participant')).toBe(
              true,
            );
            expect(guest.sent).toEqual([]);
          },
        );

        it('is recorded though the game master has gone meanwhile', async () => {
          const world = await seated('host command');
          await behind(
            world,
            () => pickForGuest(world),
            () => world.host.close(),
          );

          expect(world.entry.syncSession.isPaused()).toBe(true);
          expect(picksOf(world)).toContainEqual(PICKED);
        });
      });

      describe('the ground the host sends with their own pick', () => {
        const GROUND = 'Heavy Woods';
        /** Picks for themselves: the headquarters, or a force. */
        const choose = (
          { host }: World,
          participation: Record<string, unknown> = { choice: 'command-hq' },
          more: Record<string, unknown> = {},
        ) =>
          host.inbound({
            kind: 'CampaignParticipation',
            matchId: 'match-campaign',
            ts: nowIso(),
            playerId: 'pid_host',
            ground: GROUND,
            ...more,
            participation: { missionId: 'mission-alpha', ...participation },
          });
        const groundOf = ({ entry }: World) =>
          entry.getHostChoices('mission-alpha').ground;
        const heard = ({ guest }: World) =>
          guest.sent.flatMap((frame) =>
            frame.kind === 'CampaignParticipation' && frame.role === 'host'
              ? [frame.ground]
              : [],
          );

        /** The host stands at the headquarters, with nothing said of ground. */
        async function standing(): Promise<World> {
          const world = await seated('host command');
          world.host.inbound({
            kind: 'CampaignParticipation',
            matchId: 'match-campaign',
            ts: nowIso(),
            playerId: 'pid_host',
            participation: { missionId: 'mission-alpha', choice: 'command-hq' },
          });
          await flushAsyncHandlers();
          world.guest.sent.length = 0;
          world.host.sent.length = 0;
          return world;
        }

        it('is dropped with a pick refused because their seat is gone', async () => {
          const world = await standing();
          const { host, membership } = world;
          await behind(
            world,
            () => choose(world),
            () =>
              membership.revoke({
                participantId: 'pid_host',
                revokedAt: nowIso(),
              }),
          );

          expect(sawError(host, 'INVALID_INTENT', 'not-a-participant')).toBe(
            true,
          );
          expect(groundOf(world)).toBeUndefined();
          expect(heard(world)).toEqual([]);
        });

        it('is dropped with a pick refused for its force, and kept with a good one', async () => {
          const world = await standing();
          choose(world, { choice: 'deploy', forceId: 'force-of-nobody' });
          await flushAsyncHandlers();

          expect(sawError(world.host, 'INVALID_INTENT', 'foreign-force')).toBe(
            true,
          );
          expect(groundOf(world)).toBeUndefined();
          expect(heard(world)).toEqual([]);

          choose(world, { choice: 'deploy', forceId: 'force-host' });
          await flushAsyncHandlers();
          expect(groundOf(world)).toBe(GROUND);
          expect(heard(world)).toEqual([GROUND]);
        });

        it.each([
          ['climate', 'frozen'],
          ['hidden', 'contact'],
          ['battleId', 'battle-2'],
        ] as const)('tells the players a new %s alone', async (word, value) => {
          const world = await standing();
          choose(world);
          await flushAsyncHandlers();
          world.guest.sent.length = 0;
          const told = { [word]: value };
          choose(world, undefined, told);
          await flushAsyncHandlers();
          expect(world.guest.sent).toContainEqual(
            expect.objectContaining({ role: 'host', ground: GROUND, ...told }),
          );
        });

        it('tells the players after a launch that the host chose nothing', async () => {
          const world = await standing();
          choose(world);
          await flushAsyncHandlers();
          world.guest.sent.length = 0;
          world.entry.forgetHostChoices('mission-alpha');
          choose(world, undefined, { ground: undefined });
          await flushAsyncHandlers();
          expect(heard(world)).toStrictEqual([undefined]);
        });

        it('takes none of the words from a guest', async () => {
          const world = await standing();
          world.guest.inbound({
            kind: 'CampaignParticipation',
            matchId: 'match-campaign',
            ts: nowIso(),
            playerId: 'pid_guest',
            climate: 'arid',
            hidden: 'exact',
            battleId: 'battle-2',
            participation: { missionId: 'mission-alpha', choice: 'command-hq' },
          });
          await flushAsyncHandlers();
          expect(heard(world).length).toBeGreaterThan(0);
          const { climate, hidden, battleId } =
            world.entry.getHostChoices('mission-alpha');
          expect([climate, hidden, battleId]).toEqual(Array(3).fill(undefined));
        });

        it.each([
          ['their pick stays the same', () => undefined],
          ['they have gone meanwhile', ({ host }: World) => host.close()],
        ])('reaches the players though %s', async (_when, first) => {
          const world = await standing();
          const { entry } = world;
          const log = entry.host.getEventLog();
          const before = await log.getCampaignEvents(0);
          await behind(
            world,
            () => choose(world),
            () => first(world),
          );

          expect(groundOf(world)).toBe(GROUND);
          expect(heard(world)).toEqual([GROUND]);
          expect(await log.getCampaignEvents(0)).toEqual(before);
        });
      });

      it.each(['AdvanceDay', 'SpendFunds'] as const)(
        'leaves a %s vetoed while its approval waited vetoed',
        async (kind) => {
          const world = await seated('approval', kind);
          const { entry, host } = world;
          const before = entry.host.getState();
          await behind(world, () => {
            ask(world);
            decide(world, 'veto');
          });

          expect(sawError(host, 'BAD_ENVELOPE', 'unknown-proposal')).toBe(true);
          expect(entry.host.getState()).toEqual(before);
        },
      );
    });

    describe('waits for an acknowledgement already in flight (2.3.45)', () => {
      it('commits the AdvanceDay when the behind guest acknowledges during the wait', async () => {
        const { registry, host, guest } = await openHostAndGuest();
        await putGuestBehind(host);
        const revision = latestGuestEventSequence(guest);

        sendHostIntent(host, {
          kind: 'AdvanceDay',
          intentId: 'advance-raced',
          payload: { days: 1 },
        });
        await flushAsyncHandlers();
        // Held, not refused: the guest was handed the head and is live.
        expect(sawError(host, 'CAMPAIGN_NOT_CONVERGED')).toBe(false);
        expect(registry.get('match-campaign')?.host.getState().day).toBe(0);

        // The ack frame is processed while the evaluation waits.
        sendCampaignAck(guest, 'pid_guest', revision);
        await flushAsyncHandlers();

        expect(sawError(host, 'CAMPAIGN_NOT_CONVERGED')).toBe(false);
        expect(registry.get('match-campaign')?.host.getState().day).toBe(1);
      });

      it('commits the same event log as an AdvanceDay that arrived after the ack', async () => {
        const calm = await openHostAndGuest();
        await putGuestBehind(calm.host);
        sendCampaignAck(
          calm.guest,
          'pid_guest',
          latestGuestEventSequence(calm.guest),
        );
        await flushAsyncHandlers();
        sendHostIntent(calm.host, {
          kind: 'AdvanceDay',
          intentId: 'advance-1',
          payload: { days: 1 },
        });
        await flushAsyncHandlers();

        const raced = await openHostAndGuest();
        await putGuestBehind(raced.host);
        sendHostIntent(raced.host, {
          kind: 'AdvanceDay',
          intentId: 'advance-1',
          payload: { days: 1 },
        });
        await flushAsyncHandlers();
        sendCampaignAck(
          raced.guest,
          'pid_guest',
          latestGuestEventSequence(raced.guest),
        );
        await flushAsyncHandlers();

        const expected = await committedEvents(calm.registry);
        expect(expected.at(-1)).toEqual(
          expect.objectContaining({ type: 'CampaignDayAdvanced' }),
        );
        expect(await committedEvents(raced.registry)).toEqual(expected);
      });

      it('refuses at once, with the same reason, when the behind guest is not connected', async () => {
        const { registry, host, guest } = await openHostAndGuest();
        guest.close();
        await flushAsyncHandlers();
        await putGuestBehind(host);
        const reason = await currentRefusalReason(registry);
        expect(reason).toMatch(/^participants-behind pid_guest:\d+; /);

        sendHostIntent(host, {
          kind: 'AdvanceDay',
          intentId: 'advance-absent',
          payload: { days: 1 },
        });
        await flushAsyncHandlers();

        // No timer was advanced: this refusal did not wait.
        expect(notConvergedReasons(host)).toEqual([reason]);
        expect(registry.get('match-campaign')?.host.getState().day).toBe(0);
      });

      it('answers a second AdvanceDay during the wait with the refusal at once, and no second timer', async () => {
        const { registry, host, guest } = await openHostAndGuest();
        await putGuestBehind(host);
        const revision = latestGuestEventSequence(guest);
        const reason = await currentRefusalReason(registry);

        sendHostIntent(host, {
          kind: 'AdvanceDay',
          intentId: 'advance-first',
          payload: { days: 1 },
        });
        await flushAsyncHandlers();
        const timers = jest.getTimerCount();

        sendHostIntent(host, {
          kind: 'AdvanceDay',
          intentId: 'advance-second',
          payload: { days: 1 },
        });
        await flushAsyncHandlers();
        expect(host.sent).toContainEqual(
          expect.objectContaining({
            kind: 'Error',
            code: 'CAMPAIGN_NOT_CONVERGED',
            reason,
            intentId: 'advance-second',
          }),
        );
        expect(jest.getTimerCount()).toBe(timers);

        sendCampaignAck(guest, 'pid_guest', revision);
        await flushAsyncHandlers();
        expect(notConvergedReasons(host)).toEqual([reason]);
        expect(registry.get('match-campaign')?.host.getState().day).toBe(1);
      });

      it('refuses with the unchanged reason when no ack lands within the window', async () => {
        const { registry, host } = await openHostAndGuest();
        await putGuestBehind(host);
        const reason = await currentRefusalReason(registry);

        sendHostIntent(host, {
          kind: 'AdvanceDay',
          intentId: 'advance-unacked',
          payload: { days: 1 },
        });
        await flushAsyncHandlers();
        jest.advanceTimersByTime(PROGRESSION_ACK_WAIT_MS - 1);
        await flushAsyncHandlers();
        expect(sawError(host, 'CAMPAIGN_NOT_CONVERGED')).toBe(false);

        jest.advanceTimersByTime(1);
        await flushAsyncHandlers();
        expect(host.sent).toContainEqual(
          expect.objectContaining({
            kind: 'Error',
            code: 'CAMPAIGN_NOT_CONVERGED',
            reason,
            intentId: 'advance-unacked',
          }),
        );
        expect(registry.get('match-campaign')?.host.getState().day).toBe(0);
      });

      // Review S6 (#3577 delta): only a RESUBMITTED proposal skips the wait.
      // A fresh auto-approved AdvanceDay still waits for the in-flight ack.
      it('holds a fresh auto-approved AdvanceDay proposal for an in-flight ack, then commits it', async () => {
        const { registry, host, guest } =
          await openHostAndGuest('auto-approve');
        await putGuestBehind(host);
        const timers = jest.getTimerCount();
        guest.inbound(advanceProposal('auto-advance-fresh'));
        await flushAsyncHandlers();
        const during = {
          refused: sawError(guest, 'CAMPAIGN_NOT_CONVERGED'),
          timers: jest.getTimerCount() - timers,
        };
        sendCampaignAck(guest, 'pid_guest', latestGuestEventSequence(guest));
        await flushAsyncHandlers();

        expect({
          during,
          refused: sawError(guest, 'CAMPAIGN_NOT_CONVERGED'),
          day: registry.get('match-campaign')?.host.getState().day,
        }).toEqual({
          during: { refused: false, timers: 1 },
          refused: false,
          day: 1,
        });
      });

      // Review S4: a participant who leaves during the wait is no longer in
      // flight, so the detach wakes the wait and the refusal goes out at once.
      it('refuses at once when the behind guest disconnects during the wait', async () => {
        const { registry, host, guest } = await openHostAndGuest();
        await putGuestBehind(host);
        const reason = await currentRefusalReason(registry);

        sendHostIntent(host, {
          kind: 'AdvanceDay',
          intentId: 'advance-detached',
          payload: { days: 1 },
        });
        await flushAsyncHandlers();
        expect(sawError(host, 'CAMPAIGN_NOT_CONVERGED')).toBe(false);

        guest.close();
        await flushAsyncHandlers();

        // No timer was advanced: the detach woke the wait.
        expect(notConvergedReasons(host)).toEqual([reason]);
        expect(registry.get('match-campaign')?.host.getState().day).toBe(0);
      });

      // Review B2 (master ruling 3, probes L1-L3): a duplicate resend of a
      // committed AdvanceDay takes no wait and commits nothing. Its answer is
      // the ack the first reply carried: the GM resends only when that reply
      // was lost, and a refusal would tell it the day never happened.
      describe('a duplicate resend of a committed AdvanceDay', () => {
        const strip = (frames: readonly IServerMessage[]) =>
          frames.map((frame) => {
            const { ts: _ts, ...rest } = frame as IServerMessage & {
              ts?: string;
            };
            return rest;
          });
        async function committedAdvance() {
          const ctx = await openHostAndGuest();
          await putGuestBehind(ctx.host);
          sendCampaignAck(
            ctx.guest,
            'pid_guest',
            latestGuestEventSequence(ctx.guest),
          );
          await flushAsyncHandlers();
          await resend(ctx.host);
          expect(ctx.registry.get('match-campaign')?.host.getState().day).toBe(
            1,
          );
          return ctx;
        }
        async function resend(host: MockWireSocket): Promise<number> {
          const before = host.sent.length;
          sendHostIntent(host, {
            kind: 'AdvanceDay',
            intentId: 'advance-dup',
            payload: { days: 1 },
          });
          await flushAsyncHandlers();
          return before;
        }
        const acked = {
          kind: 'IntentAck',
          matchId: 'match-campaign',
          intentId: 'advance-dup',
        };

        it('L1: the guest never acks the commit - acknowledged at once', async () => {
          const ctx = await committedAdvance();
          const events = await committedEvents(ctx.registry);
          const timers = jest.getTimerCount();

          const before = await resend(ctx.host);

          expect({
            answer: strip(ctx.host.sent.slice(before)),
            timers: jest.getTimerCount(),
            events: await committedEvents(ctx.registry),
          }).toEqual({
            answer: [acked],
            timers,
            events,
          });
        });

        it('L2: everyone acked before the resend - acknowledged with no wait', async () => {
          const ctx = await committedAdvance();
          sendCampaignAck(
            ctx.guest,
            'pid_guest',
            latestGuestEventSequence(ctx.guest),
          );
          await flushAsyncHandlers();
          const events = await committedEvents(ctx.registry);
          const timers = jest.getTimerCount();

          const before = await resend(ctx.host);

          expect({
            answer: strip(ctx.host.sent.slice(before)),
            timers: jest.getTimerCount(),
            events: await committedEvents(ctx.registry),
          }).toEqual({ answer: [acked], timers, events });
        });

        it('L3: an ack landing after the resend does not change its answer', async () => {
          const ctx = await committedAdvance();
          const events = await committedEvents(ctx.registry);
          const timers = jest.getTimerCount();

          const before = await resend(ctx.host);
          const immediate = strip(ctx.host.sent.slice(before));
          const timersAfterResend = jest.getTimerCount();
          sendCampaignAck(
            ctx.guest,
            'pid_guest',
            latestGuestEventSequence(ctx.guest),
          );
          await flushAsyncHandlers();
          jest.advanceTimersByTime(PROGRESSION_ACK_WAIT_MS);
          await flushAsyncHandlers();

          expect({
            immediate,
            timersAfterResend,
            answer: strip(ctx.host.sent.slice(before)),
            events: await committedEvents(ctx.registry),
          }).toEqual({
            immediate: [acked],
            timersAfterResend: timers,
            answer: [acked],
            events,
          });
        });

        it('a duplicate auto-approved AdvanceDay proposal is answered at once, as it stands', async () => {
          const { registry, guest } = await openHostAndGuest('auto-approve');
          const propose = () =>
            guest.inbound(advanceProposal('auto-advance-dup'));
          propose();
          await flushAsyncHandlers();
          expect(registry.get('match-campaign')?.host.getState().day).toBe(1);
          const events = await committedEvents(registry);
          // The gate is closed, and would refuse a new day.
          expect(await currentRefusalReason(registry)).toContain('pid_guest:0');
          const timers = jest.getTimerCount();
          const before = guest.sent.length;

          propose();
          await flushAsyncHandlers();

          expect({
            answer: strip(guest.sent.slice(before)),
            timers: jest.getTimerCount(),
            events: await committedEvents(registry),
          }).toEqual({
            answer: [
              {
                kind: 'CampaignDecision',
                matchId: 'match-campaign',
                proposalId: 'proposal-auto-advance-dup',
                result: expect.objectContaining({
                  status: 'committed',
                  proposalId: 'proposal-auto-advance-dup',
                }),
              },
            ],
            timers,
            events,
          });
        });
      });
    });

    it('answers correction-pending on the same CAMPAIGN_NOT_CONVERGED frame', async () => {
      const { registry, host } = await openHostAndGuest();
      const entry = registry.get('match-campaign');
      assert.ok(entry);
      jest
        .spyOn(entry.syncSession, 'evaluateScenarioLaunch')
        .mockResolvedValue({
          ok: false,
          reason: 'correction-pending',
          requiredRevision: 4,
          sagaKey: {
            matchId: 'match-1',
            outcomeId: 'outcome-1',
            outcomeVersion: 2,
          },
          state: 'target-pending',
          behind: [],
        });

      sendHostIntent(host, {
        kind: 'AdvanceDay',
        intentId: 'advance-correction-pending',
        payload: { days: 1 },
      });
      await flushAsyncHandlers();

      const [reason] = notConvergedReasons(host);
      expect(reason).toContain('correction-pending');
      expect(reason).toContain('match-1');
      expect(reason).toContain('outcome-1');
      expect(reason).toContain('target-pending');
      expect(reason).toContain('requiredRevision 4');
    });

    it('answers replacement-artifacts-unverified on the same CAMPAIGN_NOT_CONVERGED frame', async () => {
      const { registry, host } = await openHostAndGuest();
      const entry = registry.get('match-campaign');
      assert.ok(entry);
      jest
        .spyOn(entry.syncSession, 'evaluateScenarioLaunch')
        .mockResolvedValue({
          ok: false,
          reason: 'replacement-artifacts-unverified',
          requiredRevision: 3,
          branchId: 'candidate-1',
          behind: [],
        });

      sendHostIntent(host, {
        kind: 'AdvanceDay',
        intentId: 'advance-unverified-artifacts',
        payload: { days: 1 },
      });
      await flushAsyncHandlers();

      const [reason] = notConvergedReasons(host);
      expect(reason).toContain('replacement-artifacts-unverified');
      expect(reason).toContain('candidate-1');
      expect(reason).toContain('requiredRevision 3');
    });

    it('answers branch-not-active on the same CAMPAIGN_NOT_CONVERGED frame', async () => {
      const { registry, host } = await openHostAndGuest();
      const entry = registry.get('match-campaign');
      assert.ok(entry);
      jest
        .spyOn(entry.syncSession, 'evaluateScenarioLaunch')
        .mockResolvedValue({
          ok: false,
          reason: 'branch-not-active',
          requiredRevision: 2,
          branchId: 'candidate-1',
          status: 'building',
          behind: [],
        });

      sendHostIntent(host, {
        kind: 'AdvanceDay',
        intentId: 'advance-branch-not-active',
        payload: { days: 1 },
      });
      await flushAsyncHandlers();

      const [reason] = notConvergedReasons(host);
      expect(reason).toContain('branch-not-active');
      expect(reason).toContain('candidate-1');
      expect(reason).toContain('building');
      expect(reason).toContain('requiredRevision 2');
    });
  });
});

describe('bindCampaignSyncConnection — audited participant removal', () => {
  it('revokes the durable seat, detaches the live player, and unblocks the next launch', async () => {
    const registry = await makeRegistry();
    const membership = fakeMembership({ active: ['pid_guest'] });
    const player = new MockWireSocket();
    const gm = new MockWireSocket();
    const entry = registry.get('match-campaign');
    assert.ok(entry);

    await bindAndJoin(registry, player, 'pid_guest', membership);
    await flushAsyncHandlers();
    expect(player.sent).toContainEqual(
      expect.objectContaining({ kind: 'CampaignSnapshot' }),
    );

    const advanced = await entry.host.applyHostIntent({
      kind: 'AdvanceDay',
      campaignId: 'campaign-sync',
      intentId: 'advance-before-removal',
      payload: {},
    });
    expect(advanced.ok).toBe(true);
    expect(await entry.syncSession.evaluateScenarioLaunch()).toEqual(
      expect.objectContaining({ ok: false, reason: 'participants-behind' }),
    );

    await bindAndJoin(registry, gm, 'pid_host', membership);
    await flushAsyncHandlers();

    gm.inbound({
      kind: 'CampaignHostIntent',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      intent: {
        kind: 'RemoveParticipant',
        campaignId: 'campaign-sync',
        intentId: 'remove-unavailable-player',
        payload: { participantId: 'pid_guest', reason: 'unavailable' },
      },
    });
    await flushAsyncHandlers();

    const events = await entry.host.getEventLog().getCampaignEvents(0);
    expect(events.at(-1)).toMatchObject({
      type: 'ParticipantRemoved',
      authorPlayerId: 'pid_host',
      scope: 'campaign',
      payload: { participantId: 'pid_guest', reason: 'unavailable' },
    });
    expect(
      membership.isRevoked('campaign-sync', 'match-campaign', 'pid_guest'),
    ).toBe(true);
    expect(await entry.syncSession.evaluateScenarioLaunch()).toEqual({
      ok: true,
      requiredRevision: 2,
    });

    player.inbound({
      kind: 'CampaignAck',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      campaignId: 'campaign-sync',
      revision: 1,
    });
    await flushAsyncHandlers();
    expect(player.closes).toContainEqual(
      expect.objectContaining({ reason: 'membership-revoked' }),
    );

    const rejoin = new MockWireSocket();
    await bindAndJoin(registry, rejoin, 'pid_guest', membership);
    await flushAsyncHandlers();
    expect(sawError(rejoin, 'AUTH_REJECTED', 'membership-revoked')).toBe(true);

    gm.inbound({
      kind: 'CampaignHostIntent',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      intent: {
        kind: 'AdvanceDay',
        campaignId: 'campaign-sync',
        intentId: 'advance-after-removal',
        payload: {},
      },
    });
    await flushAsyncHandlers();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(sawError(gm, 'MATCH_PAUSED')).toBe(false);
    expect(sawError(gm, 'CAMPAIGN_NOT_CONVERGED')).toBe(false);
    expect(
      (await entry.host.getEventLog().getCampaignEvents(0)).at(-1),
    ).toMatchObject({
      type: 'CampaignDayAdvanced',
    });
    expect(entry.host.getState().day).toBe(2);
  });

  it('heals a committed removal on the next authenticated join after its durable revoke crashes', async () => {
    const registry = await makeRegistry();
    const fake = fakeMembership({ active: ['pid_guest'] });
    let failNextRevoke = true;
    const membership = {
      ...fake,
      revoke: (input: { participantId: string; revokedAt: string }) => {
        if (failNextRevoke) {
          failNextRevoke = false;
          throw new Error('simulated durable revoke interruption');
        }
        return fake.revoke(input);
      },
    };
    const entry = registry.get('match-campaign');
    assert.ok(entry);

    const joined = await entry.syncSession.joinMember(() => {}, 'pid_guest');
    expect(joined.ok).toBe(true);
    expect(
      await entry.host.applyHostIntent({
        kind: 'AdvanceDay',
        campaignId: 'campaign-sync',
        intentId: 'advance-before-interrupted-revoke',
        payload: {},
      }),
    ).toEqual(expect.objectContaining({ ok: true }));
    expect(await entry.syncSession.evaluateScenarioLaunch()).toEqual(
      expect.objectContaining({ ok: false, reason: 'participants-behind' }),
    );

    const firstGm = new MockWireSocket();
    await bindAndJoin(registry, firstGm, 'pid_host', membership);
    await flushAsyncHandlers();
    firstGm.inbound({
      kind: 'CampaignHostIntent',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      intent: {
        kind: 'RemoveParticipant',
        campaignId: 'campaign-sync',
        intentId: 'remove-before-interrupted-revoke',
        payload: { participantId: 'pid_guest' },
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(
      (await entry.host.getEventLog().getCampaignEvents(0)).at(-1),
    ).toMatchObject({
      type: 'ParticipantRemoved',
      payload: { participantId: 'pid_guest' },
    });
    expect(
      membership.isRevoked('campaign-sync', 'match-campaign', 'pid_guest'),
    ).toBe(false);
    expect(await entry.syncSession.evaluateScenarioLaunch()).toEqual(
      expect.objectContaining({ ok: false, reason: 'participants-behind' }),
    );

    const returningGm = new MockWireSocket();
    await bindAndJoin(registry, returningGm, 'pid_host', membership);
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(
      membership.isRevoked('campaign-sync', 'match-campaign', 'pid_guest'),
    ).toBe(true);
    expect(await entry.syncSession.evaluateScenarioLaunch()).toEqual({
      ok: true,
      requiredRevision: 2,
    });
  });
});

describe('bindCampaignSyncConnection — ACKs naming an applied view', () => {
  const appliedView = {
    viewId: 'view-guessed',
    receiptId: 'receipt-guessed',
    previousReceiptId: null,
  };

  async function joinedLegacyGuest() {
    const registry = await makeRegistry();
    const entry = registry.get('match-campaign')!;
    const socket = new MockWireSocket();
    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      grantChannel: null,
    });
    const joined = new Promise<void>((resolve) => {
      const send = socket.send.bind(socket);
      socket.send = (data: string) => {
        send(data);
        if (socket.sent.at(-1)?.kind === 'CampaignSnapshot') resolve();
      };
    });
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
      roomCode: 'ABC234',
    });
    await joined;
    const acknowledged = jest.spyOn(
      entry.syncSession,
      'noteParticipantAcknowledged',
    );
    return { socket, acknowledged };
  }

  function receiptAck(extra: Record<string, unknown> = {}) {
    return {
      kind: 'CampaignAck',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      campaignId: 'campaign-sync',
      appliedView,
      ...extra,
    };
  }

  it('refuses an ACK naming an applied view, with no numeric fallback', async () => {
    const { socket, acknowledged } = await joinedLegacyGuest();
    const before = socket.sent.length;

    // The refusal is sent synchronously by the inbound handler itself.
    socket.inbound(receiptAck());

    expect(socket.sent.slice(before)).toEqual([
      expect.objectContaining({
        kind: 'Error',
        code: 'BAD_ENVELOPE',
        reason: 'malformed-envelope',
      }),
    ]);
    expect(acknowledged).not.toHaveBeenCalled();
    expect(socket.closes).toEqual([]);
  });

  it.each([
    ['mixed receipt and revision', { revision: 3 }],
    ['malformed present appliedView', { appliedView: { viewId: 'v' } }],
  ])('refuses a %s ACK without downgrading it', async (_label, extra) => {
    const { socket, acknowledged } = await joinedLegacyGuest();
    const before = socket.sent.length;

    socket.inbound(receiptAck(extra));

    expect(socket.sent.slice(before)).toEqual([
      expect.objectContaining({ kind: 'Error', code: 'BAD_ENVELOPE' }),
    ]);
    expect(acknowledged).not.toHaveBeenCalled();
  });

  it('keeps the metadata-absent numeric ACK on a legacy connection', async () => {
    const { socket, acknowledged } = await joinedLegacyGuest();

    socket.inbound({
      kind: 'CampaignAck',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      campaignId: 'campaign-sync',
      revision: 0,
    });

    expect(acknowledged).toHaveBeenCalledWith('pid_guest', 0);
  });
});

describe('bindCampaignSyncConnection — SetHouseRules stays off shared paths', () => {
  const RULES_INTENT = {
    kind: 'SetHouseRules',
    campaignId: 'campaign-sync',
    intentId: 'rules-intent',
    payload: {
      baseId: 'mekstation',
      baseVersion: 1,
      revision: 1,
      overrides: { rangedPenaltyPerWound: 0 },
    },
  };

  async function joined(
    registry: CampaignHostRegistry,
    playerId: 'pid_host' | 'pid_guest',
  ): Promise<MockWireSocket> {
    const socket = new MockWireSocket();
    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: playerId,
      logger: quietLogger,
      grantChannel: null,
    });
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId,
      role: playerId === 'pid_host' ? 'host' : 'guest',
      roomCode: 'ABC234',
    });
    await flushAsyncHandlers();
    socket.sent.length = 0;
    return socket;
  }

  async function committedEventCount(
    registry: CampaignHostRegistry,
  ): Promise<number> {
    const entry = registry.get('match-campaign');
    assert.ok(entry);
    return (await entry.host.getEventLog().getCampaignEvents(0)).length;
  }

  function published(socket: MockWireSocket): boolean {
    return socket.sent.some(
      (message) =>
        message.kind === 'CampaignEvent' || message.kind === 'CampaignSnapshot',
    );
  }

  it('refuses a GM host intent carrying SetHouseRules', async () => {
    const registry = await makeRegistry();
    const host = await joined(registry, 'pid_host');
    const guest = await joined(registry, 'pid_guest');
    const before = await committedEventCount(registry);
    try {
      host.inbound({
        kind: 'CampaignHostIntent',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId: 'pid_host',
        intent: RULES_INTENT,
      } as Record<string, unknown>);
      await flushAsyncHandlers();

      expect(sawError(host, 'BAD_ENVELOPE')).toBe(true);
      expect(
        registry.get('match-campaign')?.host.getState(),
      ).not.toHaveProperty('houseRules');
      expect(await committedEventCount(registry)).toBe(before);
      expect(published(guest)).toBe(false);
    } finally {
      host.close();
      guest.close();
      registry._reset();
    }
  });

  it.each(['auto-approve', 'host-review'] as const)(
    'refuses a guest SetHouseRules proposal under %s and leaves nothing to approve',
    async (mode) => {
      const registry = await makeRegistry(mode);
      const host = await joined(registry, 'pid_host');
      const guest = await joined(registry, 'pid_guest');
      const before = await committedEventCount(registry);
      try {
        guest.inbound({
          kind: 'CampaignProposal',
          matchId: 'match-campaign',
          ts: nowIso(),
          playerId: 'pid_guest',
          proposal: {
            proposalId: 'rules-proposal',
            campaignId: 'campaign-sync',
            proposingPlayerId: 'pid_guest',
            ts: nowIso(),
            intent: RULES_INTENT,
          },
        });
        await flushAsyncHandlers();
        expect(guest.sent).toContainEqual(
          expect.objectContaining({
            kind: 'CampaignDecision',
            result: expect.objectContaining({
              status: 'mechanically-rejected',
              reason: 'malformed-intent',
            }),
          }),
        );
        expect(
          registry.get('match-campaign')?.arbiter.getPendingProposals(),
        ).toEqual([]);

        // The GM cannot approve it into the campaign afterwards.
        host.sent.length = 0;
        host.inbound({
          kind: 'CampaignDecision',
          matchId: 'match-campaign',
          ts: nowIso(),
          playerId: 'pid_host',
          proposalId: 'rules-proposal',
          decision: 'approve',
        });
        await flushAsyncHandlers();

        expect(sawError(host, 'BAD_ENVELOPE', 'unknown-proposal')).toBe(true);
        expect(
          registry.get('match-campaign')?.host.getState(),
        ).not.toHaveProperty('houseRules');
        expect(await committedEventCount(registry)).toBe(before);
        expect(published(guest) || published(host)).toBe(false);
      } finally {
        host.close();
        guest.close();
        registry._reset();
      }
    },
  );
});
