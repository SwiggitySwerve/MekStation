import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

import type {
  IClientMessage,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import { reconcileCoopBattle } from '@/lib/campaign/coop/reconcileCoopBattle';
import { formatCampaignProgressionRefusalReason } from '@/lib/multiplayer/server/CampaignProgressionGate';
import { PROGRESSION_ACK_WAIT_MS } from '@/lib/multiplayer/server/progressionAckWait';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import {
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  nowIso,
} from '@/types/multiplayer/Protocol';

import type { IMatchSocket } from '../ServerMatchSocketTypes';

import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import { CampaignHostRegistry } from '../CampaignHostRegistry';

class MockWireSocket extends EventEmitter implements IMatchSocket {
  readonly sent: IServerMessage[] = [];
  readonly closes: Array<{ code?: number; reason?: string }> = [];
  readyState = 1;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as IServerMessage);
  }

  close(code?: number, reason?: string): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.closes.push({ code, reason });
    this.emit('close');
  }

  inbound(message: IClientMessage | Record<string, unknown> | string): void {
    this.emit(
      'message',
      typeof message === 'string' ? message : JSON.stringify(message),
    );
  }
}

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
  // 32, matching bindCampaignSyncConnection.reconcile.test.ts. This is a
  // microtask DRAIN, not an assertion: it counts how far the harness
  // pumps the socket handler's promise chain before reading `sent`.
  // Projecting the join baseline (umbrella 12.1) reads the campaign log,
  // which put hydration past 8 ticks. Nothing about what the rows assert
  // changes - only how long the harness waits before asserting it.
  for (let i = 0; i < 32; i += 1) {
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

const quietLogger = {
  error: jest.fn(),
  log: jest.fn(),
  warn: jest.fn(),
};

describe('bindCampaignSyncConnection', () => {
  it('rejects a duplicate only to its sender without broadcasting a decision for the original', async () => {
    const registry = await makeRegistry('host-review');
    const guest = new MockWireSocket();
    const observer = new MockWireSocket();
    try {
      for (const socket of [guest, observer]) {
        await bindCampaignSyncConnection({
          socket,
          registry,
          matchId: 'match-campaign',
          verifiedPlayerId: 'pid_guest',
          logger: quietLogger,
          replicaStore: null,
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
      replicaStore: null,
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

    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      replicaStore: null,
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
        replicaStore: null,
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

      await bindCampaignSyncConnection({
        socket,
        registry,
        matchId: 'match-campaign',
        verifiedPlayerId: 'pid_host',
        logger: quietLogger,
        replicaStore: null,
      });
      socket.inbound({
        kind: 'CampaignJoin',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId: 'pid_host',
        role: 'host',
      });
      await flushAsyncHandlers();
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
        replicaStore: null,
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

      await bindCampaignSyncConnection({
        socket,
        registry,
        matchId: 'match-campaign',
        verifiedPlayerId: 'pid_host',
        logger: quietLogger,
        replicaStore: null,
      });
      socket.inbound({
        kind: 'CampaignJoin',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId: 'pid_host',
        role: 'host',
      });
      await flushAsyncHandlers();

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
        void input.revokedAt;
        if (revoked.has(input.participantId)) return false;
        active.delete(input.participantId);
        revoked.add(input.participantId);
        return true;
      },
    };
  }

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
      replicaStore: null,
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
      replicaStore: null,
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
      replicaStore: null,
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

  it('records a newcomer admitted by room code as a durable member', async () => {
    // The invite worked once; it should not be needed again.
    const socket = new MockWireSocket();
    const registry = await makeRegistry();
    const membership = fakeMembership();

    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      replicaStore: null,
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

    expect(membership.bound).toContainEqual({
      participantId: 'pid_guest',
      seat: 'player',
    });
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
      await bindCampaignSyncConnection({
        socket,
        registry,
        matchId: 'match-campaign',
        verifiedPlayerId: playerId,
        logger: quietLogger,
        replicaStore: null,
        membership,
      });
      socket.inbound({
        kind: 'CampaignJoin',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId,
        role: 'guest',
        roomCode: 'ABC234',
      });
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
      await bindCampaignSyncConnection({
        socket,
        registry,
        matchId: 'match-campaign',
        verifiedPlayerId: playerId,
        logger: quietLogger,
        replicaStore: null,
        membership,
      });
      socket.inbound({
        kind: 'CampaignJoin',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId,
        role: 'guest',
        roomCode: 'ABC234',
      });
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
      replicaStore: null,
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
      replicaStore: null,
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

  it('records the host as the gm seat', async () => {
    const socket = new MockWireSocket();
    const registry = await makeRegistry();
    const membership = fakeMembership();

    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_host',
      logger: quietLogger,
      replicaStore: null,
      membership,
    });
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      role: 'host',
      roomCode: 'ABC234',
    });
    await flushAsyncHandlers();

    expect(membership.bound).toContainEqual({
      participantId: 'pid_host',
      seat: 'gm',
    });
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
      replicaStore: null,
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
      replicaStore: null,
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

  it('pauses the campaign when the GM connection drops', async () => {
    // Authority belongs to the GM's connection. Losing it must stop the
    // campaign rather than carry on without the only participant
    // entitled to run it.
    const registry = await makeRegistry();
    const gm = new MockWireSocket();
    await bindHost(registry, gm);
    expect(registry.get('match-campaign')?.syncSession.isPaused()).toBe(false);

    gm.close();
    await flushAsyncHandlers();

    expect(registry.get('match-campaign')?.syncSession.isPaused()).toBe(true);
  });

  it('refuses a player command while the GM is absent', async () => {
    // The pause has to bite, or it is only a label. A player who stayed
    // connected keeps PLAYER authority and nothing more.
    const registry = await makeRegistry();
    const gm = new MockWireSocket();
    await bindHost(registry, gm);

    const player = new MockWireSocket();
    await bindCampaignSyncConnection({
      socket: player,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      replicaStore: null,
      membership: fakeMembership({ active: ['pid_guest'] }),
    });
    player.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
    });
    await flushAsyncHandlers();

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
    await bindCampaignSyncConnection({
      socket: player,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      replicaStore: null,
      membership: fakeMembership({ active: ['pid_guest'] }),
    });
    player.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
    });
    await flushAsyncHandlers();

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
    await bindCampaignSyncConnection({
      socket: player,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      replicaStore: null,
      membership: fakeMembership({ active: ['pid_guest'] }),
    });
    player.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
    });
    await flushAsyncHandlers();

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
    const registry = new CampaignHostRegistry();
    await registry.register('match-campaign', {
      campaignId: 'campaign-sync',
      hostPlayerId: 'pid_host',
      roomCode: null,
      state: createEmptyCampaignState('campaign-sync'),
    });
    expect(
      registry.get('match-campaign')?.syncSession.getRoomCode(),
    ).toBeNull();

    const socket = new MockWireSocket();
    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      replicaStore: null,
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

    expect(socket.sent).not.toContainEqual(
      expect.objectContaining({ kind: 'Error' }),
    );
  });

  it('refuses a newcomer on a campaign whose invite expired', async () => {
    // The control for the row above. A member gets in with nothing; a
    // stranger must not, even holding the code that used to work.
    const registry = new CampaignHostRegistry();
    await registry.register('match-campaign', {
      campaignId: 'campaign-sync',
      hostPlayerId: 'pid_host',
      roomCode: null,
      state: createEmptyCampaignState('campaign-sync'),
    });

    const socket = new MockWireSocket();
    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_stranger',
      logger: quietLogger,
      replicaStore: null,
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
      replicaStore: null,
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
      replicaStore: null,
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
      replicaStore: null,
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
      replicaStore: null,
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
      replicaStore: null,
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
        replicaStore: null,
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
    await bindCampaignSyncConnection({
      socket: guest,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      replicaStore: null,
    });
    guest.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
      roomCode: 'ABC234',
    });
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

  it('still accepts a proposal a player attributes to themselves', async () => {
    // The control. A guard that refused every proposal would pass the
    // row above while removing the feature it protects.
    const registry = await makeRegistry('host-review');
    const guest = new MockWireSocket();
    await bindCampaignSyncConnection({
      socket: guest,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      replicaStore: null,
    });
    guest.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
      roomCode: 'ABC234',
    });
    await flushAsyncHandlers();
    guest.sent.length = 0;

    guest.inbound({
      kind: 'CampaignProposal',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      proposal: {
        proposalId: 'proposal-own',
        campaignId: 'campaign-sync',
        proposingPlayerId: 'pid_guest',
        ts: nowIso(),
        intent: {
          kind: 'SpendFunds',
          campaignId: 'campaign-sync',
          intentId: 'intent-own',
          payload: { amount: 1_000, reason: 'Ammo' },
        },
      },
    });
    await flushAsyncHandlers();

    expect(
      sawError(guest, 'AUTH_REJECTED', 'campaign-proposal-attribution'),
    ).toBe(false);
    expect(
      registry.get('match-campaign')?.arbiter.getPendingProposals().length,
    ).toBe(1);
  });

  it('refuses a decision from anyone but the GM', async () => {
    // GM review is the entire point of `host-review` mode. Without this
    // a guest could submit a proposal and immediately approve their own,
    // committing it to the campaign with the GM never consulted.
    const registry = await makeRegistry('host-review');
    const guest = new MockWireSocket();
    await bindCampaignSyncConnection({
      socket: guest,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      replicaStore: null,
    });
    guest.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
      roomCode: 'ABC234',
    });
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

  it('still lets the GM decide', async () => {
    // The control. A guard that refused everyone would pass the row
    // above and break the feature it is protecting.
    const registry = await makeRegistry('host-review');
    const guest = new MockWireSocket();
    await bindCampaignSyncConnection({
      socket: guest,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      replicaStore: null,
    });
    guest.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
      roomCode: 'ABC234',
    });
    await flushAsyncHandlers();
    guest.inbound({
      kind: 'CampaignProposal',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      proposal: {
        proposalId: 'proposal-for-gm',
        campaignId: 'campaign-sync',
        proposingPlayerId: 'pid_guest',
        ts: nowIso(),
        intent: {
          kind: 'SpendFunds',
          campaignId: 'campaign-sync',
          intentId: 'intent-for-gm',
          payload: { amount: 1_000, reason: 'Ammo' },
        },
      },
    });
    await flushAsyncHandlers();

    const gm = new MockWireSocket();
    await bindCampaignSyncConnection({
      socket: gm,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_host',
      logger: quietLogger,
      replicaStore: null,
    });
    gm.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      role: 'host',
    });
    await flushAsyncHandlers();
    gm.inbound({
      kind: 'CampaignDecision',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      proposalId: 'proposal-for-gm',
      decision: 'approve',
    });
    await flushAsyncHandlers();

    expect(sawError(gm, 'AUTH_REJECTED', 'campaign-decision-requires-gm')).toBe(
      false,
    );
    expect(
      registry.get('match-campaign')?.arbiter.getPendingProposals().length,
    ).toBe(0);
  });

  it('routes a guest proposal through the server arbiter and broadcasts committed events', async () => {
    const socket = new MockWireSocket();
    const registry = await makeRegistry();

    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      replicaStore: null,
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

    socket.inbound({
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
    });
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
    await bindCampaignSyncConnection({
      socket: hostSocket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_host',
      logger: quietLogger,
      replicaStore: null,
    });
    await bindCampaignSyncConnection({
      socket: guestSocket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      replicaStore: null,
    });
    hostSocket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      role: 'host',
      roomCode: 'ABC234',
    });
    guestSocket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
      roomCode: 'ABC234',
    });
    await flushAsyncHandlers();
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
      replicaStore: null,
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

    await bindCampaignSyncConnection({
      socket: guestSocket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      replicaStore: null,
    });
    guestSocket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
      roomCode: 'ABC234',
    });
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

    const eventTypes = guestSocket.sent
      .filter((message) => message.kind === 'CampaignEvent')
      .map((message) => readCampaignEventType(message));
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

    await bindCampaignSyncConnection({
      socket: hostSocket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_host',
      logger: quietLogger,
      replicaStore: null,
    });
    await bindCampaignSyncConnection({
      socket: guestSocket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      replicaStore: null,
    });
    hostSocket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      role: 'host',
      roomCode: 'ABC234',
    });
    guestSocket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
      roomCode: 'ABC234',
    });
    await flushAsyncHandlers();

    guestSocket.inbound({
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
    });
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
      replicaStore: null,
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
        replicaStore: null,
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
        socket.sent.filter(
          (frame) =>
            (frame as { kind?: string }).kind === 'CampaignParticipation',
        ),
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

    await bindCampaignSyncConnection({
      socket: hostSocket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_host',
      logger: quietLogger,
      replicaStore: null,
    });
    await bindCampaignSyncConnection({
      socket: guestSocket,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      replicaStore: null,
    });
    hostSocket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      role: 'host',
      roomCode: 'ABC234',
    });
    guestSocket.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
      roomCode: 'ABC234',
    });
    await flushAsyncHandlers();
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
        replicaStore: null,
        membership: extras.membership,
      });
      return socket;
    }

    function joinAs(
      socket: MockWireSocket,
      playerId: string,
      role: 'host' | 'guest',
      extras: { lastSeq?: number; roomCode?: string } = {},
    ): void {
      socket.inbound({
        kind: 'CampaignJoin',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId,
        role,
        ...(role === 'guest' || extras.roomCode !== undefined
          ? { roomCode: extras.roomCode ?? 'ABC234' }
          : {}),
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

    async function putGuestBehind(
      host: MockWireSocket,
      intentId = 'spend-to-diverge',
    ): Promise<void> {
      sendHostIntent(host, {
        kind: 'SpendFunds',
        intentId,
        payload: { amount: 1_000, reason: 'Parts' },
      });
      await flushAsyncHandlers();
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

      sendHostIntent(host, {
        kind: 'AdvanceDay',
        intentId: 'advance-before-ack',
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
        intentId: 'advance-after-ack',
        payload: { days: 1 },
      });
      await flushAsyncHandlers();

      expect(sawError(host, 'CAMPAIGN_NOT_CONVERGED')).toBe(false);
      expect(registry.get('match-campaign')?.host.getState().day).toBe(1);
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

      guest.inbound({
        kind: 'CampaignProposal',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId: 'pid_guest',
        proposal: {
          proposalId: 'proposal-auto-advance-blocked',
          campaignId: 'campaign-sync',
          proposingPlayerId: 'pid_guest',
          ts: nowIso(),
          intent: {
            kind: 'AdvanceDay',
            campaignId: 'campaign-sync',
            intentId: 'guest-auto-advance-blocked',
            payload: { days: 1 },
          },
        },
      });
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

      guest.inbound({
        kind: 'CampaignProposal',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId: 'pid_guest',
        proposal: {
          proposalId: 'proposal-advance-blocked',
          campaignId: 'campaign-sync',
          proposingPlayerId: 'pid_guest',
          ts: nowIso(),
          intent: {
            kind: 'AdvanceDay',
            campaignId: 'campaign-sync',
            intentId: 'guest-advance-blocked',
            payload: { days: 1 },
          },
        },
      });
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

      sendHostIntent(host, {
        kind: 'AdvanceDay',
        intentId: 'advance-before-resync-ack',
        payload: { days: 1 },
      });
      await flushAsyncHandlers();
      await outwaitAckWindow();
      expect(sawNotConverged(host, 'pid_guest')).toBe(true);
      expect(registry.get('match-campaign')?.host.getState().day).toBe(0);

      sendCampaignAck(rejoined, 'pid_guest', revision);
      await flushAsyncHandlers();
      host.sent.length = 0;
      sendHostIntent(host, {
        kind: 'AdvanceDay',
        intentId: 'advance-after-resync-ack',
        payload: { days: 1 },
      });
      await flushAsyncHandlers();

      expect(sawError(host, 'CAMPAIGN_NOT_CONVERGED')).toBe(false);
      expect(registry.get('match-campaign')?.host.getState().day).toBe(1);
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
        guest.inbound({
          kind: 'CampaignProposal',
          matchId: 'match-campaign',
          ts: nowIso(),
          playerId: 'pid_guest',
          proposal: {
            proposalId: 'proposal-auto-advance-fresh',
            campaignId: 'campaign-sync',
            proposingPlayerId: 'pid_guest',
            ts: nowIso(),
            intent: {
              kind: 'AdvanceDay',
              campaignId: 'campaign-sync',
              intentId: 'guest-auto-advance-fresh',
              payload: { days: 1 },
            },
          },
        });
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
          sendHostIntent(ctx.host, {
            kind: 'AdvanceDay',
            intentId: 'advance-dup',
            payload: { days: 1 },
          });
          await flushAsyncHandlers();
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
        const refusal = (reason: string, intentId: string) => ({
          kind: 'Error',
          matchId: 'match-campaign',
          code: 'CAMPAIGN_NOT_CONVERGED',
          reason,
          intentId,
        });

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

        it('a duplicate auto-approved AdvanceDay proposal is refused at once, as on main', async () => {
          const { registry, guest } = await openHostAndGuest('auto-approve');
          const propose = () =>
            guest.inbound({
              kind: 'CampaignProposal',
              matchId: 'match-campaign',
              ts: nowIso(),
              playerId: 'pid_guest',
              proposal: {
                proposalId: 'proposal-auto-advance-dup',
                campaignId: 'campaign-sync',
                proposingPlayerId: 'pid_guest',
                ts: nowIso(),
                intent: {
                  kind: 'AdvanceDay',
                  campaignId: 'campaign-sync',
                  intentId: 'guest-auto-advance-dup',
                  payload: { days: 1 },
                },
              },
            });
          propose();
          await flushAsyncHandlers();
          expect(registry.get('match-campaign')?.host.getState().day).toBe(1);
          const events = await committedEvents(registry);
          const reason = await currentRefusalReason(registry);
          const timers = jest.getTimerCount();
          const before = guest.sent.length;

          propose();
          await flushAsyncHandlers();

          expect({
            answer: strip(guest.sent.slice(before)).filter(
              (frame) => frame.kind === 'Error',
            ),
            timers: jest.getTimerCount(),
            events: await committedEvents(registry),
          }).toEqual({
            answer: [refusal(reason, 'proposal-auto-advance-dup')],
            timers,
            events,
          });
        });
      });
    });

    it('answers correction-pending on the same CAMPAIGN_NOT_CONVERGED frame', async () => {
      const { registry, host } = await openHostAndGuest();
      const entry = registry.get('match-campaign');
      expect(entry).not.toBeNull();
      if (entry === null) return;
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

      const error = host.sent.find(
        (message) =>
          message.kind === 'Error' && message.code === 'CAMPAIGN_NOT_CONVERGED',
      );
      expect(error?.kind).toBe('Error');
      if (error?.kind !== 'Error') return;
      expect(error.reason).toContain('correction-pending');
      expect(error.reason).toContain('match-1');
      expect(error.reason).toContain('outcome-1');
      expect(error.reason).toContain('target-pending');
      expect(error.reason).toContain('requiredRevision 4');
    });

    it('answers replacement-artifacts-unverified on the same CAMPAIGN_NOT_CONVERGED frame', async () => {
      const { registry, host } = await openHostAndGuest();
      const entry = registry.get('match-campaign');
      expect(entry).not.toBeNull();
      if (entry === null) return;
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

      const error = host.sent.find(
        (message) =>
          message.kind === 'Error' && message.code === 'CAMPAIGN_NOT_CONVERGED',
      );
      expect(error?.kind).toBe('Error');
      if (error?.kind !== 'Error') return;
      expect(error.reason).toContain('replacement-artifacts-unverified');
      expect(error.reason).toContain('candidate-1');
      expect(error.reason).toContain('requiredRevision 3');
    });

    it('answers branch-not-active on the same CAMPAIGN_NOT_CONVERGED frame', async () => {
      const { registry, host } = await openHostAndGuest();
      const entry = registry.get('match-campaign');
      expect(entry).not.toBeNull();
      if (entry === null) return;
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

      const error = host.sent.find(
        (message) =>
          message.kind === 'Error' && message.code === 'CAMPAIGN_NOT_CONVERGED',
      );
      expect(error?.kind).toBe('Error');
      if (error?.kind !== 'Error') return;
      expect(error.reason).toContain('branch-not-active');
      expect(error.reason).toContain('candidate-1');
      expect(error.reason).toContain('building');
      expect(error.reason).toContain('requiredRevision 2');
    });
  });
});

describe('bindCampaignSyncConnection — audited participant removal', () => {
  it('revokes the durable seat, detaches the live player, and unblocks the next launch', async () => {
    const registry = await makeRegistry();
    const active = new Set(['pid_guest']);
    const revoked = new Set<string>();
    const membership = {
      isActive: (
        _campaignId: string,
        _sessionId: string,
        participantId: string,
      ) => active.has(participantId),
      isRevoked: (
        _campaignId: string,
        _sessionId: string,
        participantId: string,
      ) => revoked.has(participantId),
      bind: (input: { participantId: string; seat: 'gm' | 'player' }) => {
        active.add(input.participantId);
        return { kind: 'bound' as const };
      },
      revoke: (input: { participantId: string; revokedAt: string }) => {
        void input.revokedAt;
        if (revoked.has(input.participantId)) return false;
        active.delete(input.participantId);
        revoked.add(input.participantId);
        return true;
      },
    };
    const player = new MockWireSocket();
    const gm = new MockWireSocket();
    const entry = registry.get('match-campaign');
    expect(entry).not.toBeNull();
    if (entry === null) return;

    await bindCampaignSyncConnection({
      socket: player,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      membership,
      replicaStore: null,
    });
    player.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
      roomCode: 'ABC234',
    });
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

    await bindCampaignSyncConnection({
      socket: gm,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_host',
      logger: quietLogger,
      membership,
      replicaStore: null,
    });
    gm.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      role: 'host',
      roomCode: 'ABC234',
    });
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
    await bindCampaignSyncConnection({
      socket: rejoin,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_guest',
      logger: quietLogger,
      membership,
      replicaStore: null,
    });
    rejoin.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_guest',
      role: 'guest',
      roomCode: 'ABC234',
    });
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
    const active = new Set(['pid_guest']);
    const revoked = new Set<string>();
    let failNextRevoke = true;
    const membership = {
      isActive: (
        _campaignId: string,
        _sessionId: string,
        participantId: string,
      ) => active.has(participantId),
      isRevoked: (
        _campaignId: string,
        _sessionId: string,
        participantId: string,
      ) => revoked.has(participantId),
      bind: (input: { participantId: string; seat: 'gm' | 'player' }) => {
        active.add(input.participantId);
        return { kind: 'bound' as const };
      },
      revoke: (input: { participantId: string }) => {
        if (failNextRevoke) {
          failNextRevoke = false;
          throw new Error('simulated durable revoke interruption');
        }
        active.delete(input.participantId);
        revoked.add(input.participantId);
        return true;
      },
    };
    const entry = registry.get('match-campaign');
    expect(entry).not.toBeNull();
    if (entry === null) return;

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
    await bindCampaignSyncConnection({
      socket: firstGm,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_host',
      logger: quietLogger,
      membership,
      replicaStore: null,
    });
    firstGm.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      role: 'host',
      roomCode: 'ABC234',
    });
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
    await bindCampaignSyncConnection({
      socket: returningGm,
      registry,
      matchId: 'match-campaign',
      verifiedPlayerId: 'pid_host',
      logger: quietLogger,
      membership,
      replicaStore: null,
    });
    returningGm.inbound({
      kind: 'CampaignJoin',
      matchId: 'match-campaign',
      ts: nowIso(),
      playerId: 'pid_host',
      role: 'host',
      roomCode: 'ABC234',
    });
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

function readCampaignEventType(message: IServerMessage): string | null {
  if (message.kind !== 'CampaignEvent') return null;
  if (typeof message.event !== 'object' || message.event === null) return null;
  const event = message.event as { type?: unknown };
  return typeof event.type === 'string' ? event.type : null;
}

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
      replicaStore: null,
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
      replicaStore: null,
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
