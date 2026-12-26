import type {
  ICampaignSyncTransport,
  ICampaignSyncWebSocket,
} from '@/lib/campaign/coop/campaignSyncTransport';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';
import type { IVaultIdentity } from '@/types/vault';

import * as transportModule from '@/lib/campaign/coop/campaignSyncTransport';
import {
  campaignSnapshotFromMessage,
  connectCampaignSyncTransport,
  _resetCampaignSyncTransportsForTest,
  connectStoredCampaignSyncTransport,
  getActiveCampaignSyncTransport,
  registerCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { issuePlayerToken } from '@/lib/multiplayer/client/issuePlayerToken';
import {
  credentialProtocols,
  fromBase64Url,
  WS_CREDENTIAL_PREFIX,
} from '@/lib/multiplayer/socketCredentialProtocol';
import { generateKeyPair } from '@/services/vault/IdentityService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { decodeTokenFromWire } from '@/types/multiplayer/Player';
import { HEARTBEAT_INTERVAL_MS } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

interface IMockSocket extends ICampaignSyncWebSocket {
  readonly sentRaw: string[];
  fireOpen(): void;
  inject(message: unknown): void;
}

function makeSocketFactory(): {
  readonly urls: string[];
  readonly offered: (string[] | undefined)[];
  factory: (url: string, protocols?: string[]) => ICampaignSyncWebSocket;
  lastSocket: () => IMockSocket;
} {
  const sockets: IMockSocket[] = [];
  const urls: string[] = [];
  const offered: (string[] | undefined)[] = [];
  return {
    urls,
    offered,
    factory: (url: string, protocols?: string[]) => {
      urls.push(url);
      offered.push(protocols);
      const socket: IMockSocket = {
        readyState: 1,
        onopen: null,
        onmessage: null,
        onerror: null,
        onclose: null,
        sentRaw: [],
        send(data: string) {
          socket.sentRaw.push(data);
        },
        close() {
          socket.readyState = 3;
          socket.onclose?.({});
        },
        fireOpen() {
          socket.onopen?.({});
        },
        inject(message: unknown) {
          socket.onmessage?.({ data: JSON.stringify(message) });
        },
      };
      sockets.push(socket);
      return socket;
    },
    lastSocket: () => sockets[sockets.length - 1],
  };
}

describe('proposal transport closure', () => {
  afterEach(() => {
    _resetCampaignSyncTransportsForTest();
  });

  it('announces closure once, not for a dropped socket, and isolates a fresh transport', () => {
    const sockets = makeSocketFactory();
    const transport = connectCampaignSyncTransport({
      matchId: 'close-match',
      role: 'guest',
      playerId: 'guest',
      wireToken: 'token',
      socketFactory: sockets.factory,
    });
    const socket = sockets.lastSocket();
    const closed = jest.fn();
    transport.onClose?.(closed);
    // Nobody asked for this close, so the transport is retried, not closed.
    socket.close();
    expect(closed).not.toHaveBeenCalled();
    transport.close();
    expect(closed).toHaveBeenCalledTimes(1);
    socket.onclose?.({});
    transport.close();
    expect(closed).toHaveBeenCalledTimes(1);
    const late = jest.fn();
    transport.onClose?.(late);
    expect(late).toHaveBeenCalledTimes(1);
  });
});

describe('bound campaign transports', () => {
  it('refuses retargeting a cached transport to another campaign binding', () => {
    const transport = connectCampaignSyncTransport({
      matchId: 'm1',
      playerId: 'guest',
      role: 'guest',
      wireToken: 'token',
      expectedCampaignId: 'c1',
      socketFactory: makeSocketFactory().factory,
    });
    const stored = (expectedCampaignId: string) =>
      connectStoredCampaignSyncTransport({
        matchId: 'm1',
        role: 'guest',
        expectedCampaignId,
      });
    expect(stored('other')).toBeNull();
    expect(stored('c1')).toBe(transport);
    transport.close();
  });
});

describe('campaignSyncTransport', () => {
  beforeEach(() => {
    _resetCampaignSyncTransportsForTest();
  });

  it('keeps the quiet channel alive: heartbeats flow on the shared cadence', () => {
    // The campaign socket now participates in the same liveness policy
    // as the match socket (the server reaps idle connections), so a
    // client that never sends heartbeats would be reaped for reading
    // the screen quietly. RED before the transport scheduled them.
    jest.useFakeTimers();
    try {
      const sockets = makeSocketFactory();
      const transport = connectCampaignSyncTransport({
        matchId: 'match-hb',
        role: 'guest',
        playerId: 'pid_guest',
        wireToken: 'wire-token',
        roomCode: 'ABC234',
        url: 'ws://example.test/api/multiplayer/socket',
        socketFactory: sockets.factory,
      });
      sockets.lastSocket().fireOpen();
      const before = sockets.lastSocket().sentRaw.length;

      // The server beats back; without that the socket counts as dead.
      for (let beat = 0; beat < 3; beat += 1) {
        jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
        sockets.lastSocket().inject({
          kind: 'Heartbeat',
          matchId: 'match-hb',
          ts: '2026-12-24T00:00:00.000Z',
        });
      }

      const beats = sockets
        .lastSocket()
        .sentRaw.slice(before)
        .map((raw) => JSON.parse(raw) as { kind: string; matchId?: string })
        .filter((frame) => frame.kind === 'Heartbeat');
      expect(beats.length).toBeGreaterThanOrEqual(3);
      expect(beats[0]).toMatchObject({ matchId: 'match-hb' });

      // close() stops the cadence - a closed transport must not tick.
      const closedAt = sockets.lastSocket().sentRaw.length;
      transport.close();
      jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS * 3);
      expect(
        sockets
          .lastSocket()
          .sentRaw.slice(closedAt)
          .map((raw) => JSON.parse(raw) as { kind: string })
          .filter((frame) => frame.kind === 'Heartbeat'),
      ).toHaveLength(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('opens the campaign channel and sends CampaignJoin', () => {
    const sockets = makeSocketFactory();
    connectCampaignSyncTransport({
      matchId: 'match-1',
      role: 'guest',
      playerId: 'pid_guest',
      wireToken: 'wire-token',
      roomCode: 'ABC234',
      url: 'ws://example.test/api/multiplayer/socket',
      socketFactory: sockets.factory,
    });

    expect(sockets.urls[0]).toContain('channel=campaign');
    expect(sockets.urls[0]).toContain('matchId=match-1');
    // The credential is NOT in the URL - it travels in the subprotocol
    // header, so it never reaches an access or proxy log.
    expect(sockets.urls[0]).not.toContain('token=');
    expect(sockets.urls[0]).not.toContain('wire-token');
    expect(sockets.offered[0]).toEqual(credentialProtocols('wire-token'));
    sockets.lastSocket().fireOpen();

    const join = JSON.parse(sockets.lastSocket().sentRaw[0]) as {
      kind: string;
      matchId: string;
      playerId: string;
      role: string;
      roomCode: string;
      token: string;
    };
    expect(join).toMatchObject({
      kind: 'CampaignJoin',
      matchId: 'match-1',
      playerId: 'pid_guest',
      role: 'guest',
      roomCode: 'ABC234',
      token: 'wire-token',
    });
  });

  it('puts a campaign-session-scoped token on the credential subprotocol', async () => {
    const kp = await generateKeyPair();
    const identity: IVaultIdentity = {
      id: 'identity-id',
      displayName: 'Campaign Pilot',
      publicKey: Buffer.from(kp.publicKey).toString('base64'),
      privateKey: Buffer.from(kp.privateKey).toString('base64'),
      friendCode: 'AAAA-BBBB-CCCC-DDDD',
      createdAt: new Date().toISOString(),
    };
    const token = await issuePlayerToken(identity, {
      scope: { kind: 'campaign-session', id: 'match-1' },
    });
    const sockets = makeSocketFactory();
    connectCampaignSyncTransport({
      matchId: 'match-1',
      role: 'guest',
      playerId: token.playerId,
      wireToken: token,
      url: 'ws://example.test/api/multiplayer/socket',
      socketFactory: sockets.factory,
    });

    const offered = sockets.offered[0] ?? [];
    const credential = offered.find((entry) =>
      entry.startsWith(WS_CREDENTIAL_PREFIX),
    );
    expect(credential).toBeDefined();
    const wire = fromBase64Url(
      (credential ?? '').slice(WS_CREDENTIAL_PREFIX.length),
    );
    expect(decodeTokenFromWire(wire)?.scope).toEqual({
      kind: 'campaign-session',
      id: 'match-1',
    });
  });

  it('accepts the sequence -1 baseline snapshot frame', () => {
    const sockets = makeSocketFactory();
    const transport = connectCampaignSyncTransport({
      matchId: 'match-1',
      role: 'guest',
      playerId: 'pid_guest',
      wireToken: 'wire-token',
      url: 'ws://example.test/api/multiplayer/socket',
      socketFactory: sockets.factory,
    });
    const frames: unknown[] = [];
    transport.onFrame((message) => frames.push(message));

    sockets.lastSocket().inject({
      kind: 'CampaignSnapshot',
      matchId: 'match-1',
      ts: '2026-06-21T00:00:00.000Z',
      event: {
        type: 'CampaignSnapshotPublished',
        sequence: -1,
        campaignId: 'campaign-1',
        ts: '2026-06-21T00:00:00.000Z',
        authorPlayerId: 'pid_host',
        scope: 'campaign',
        payload: {
          state: {
            campaignId: 'campaign-1',
            day: 0,
            balance: 900_000,
            rosterUnits: {},
            pilots: {},
            contracts: {},
            factionStanding: {},
            salvagePool: 0,
          },
        },
      },
    });

    expect(frames).toHaveLength(1);
    const snapshot = campaignSnapshotFromMessage(frames[0] as never);
    expect(snapshot?.sequence).toBe(-1);
    expect(snapshot?.payload.state.balance).toBe(900_000);
  });

  it('sends guest proposals over the campaign frame contract', () => {
    const sockets = makeSocketFactory();
    const transport = connectCampaignSyncTransport({
      matchId: 'match-1',
      role: 'guest',
      playerId: 'pid_guest',
      wireToken: 'wire-token',
      url: 'ws://example.test/api/multiplayer/socket',
      socketFactory: sockets.factory,
    });

    transport.sendProposal({
      proposalId: 'proposal-1',
      campaignId: 'campaign-1',
      proposingPlayerId: 'pid_guest',
      ts: '2026-06-21T00:00:00.000Z',
      intent: {
        kind: 'SpendFunds',
        campaignId: 'campaign-1',
        intentId: 'intent-1',
        payload: { amount: 1000, reason: 'Ammo' },
      },
    });

    const proposal = JSON.parse(sockets.lastSocket().sentRaw[0]) as {
      kind: string;
      proposal: { proposalId: string };
    };
    expect(proposal).toMatchObject({
      kind: 'CampaignProposal',
      proposal: { proposalId: 'proposal-1' },
    });
  });

  it('sends host campaign intents over the authenticated campaign channel', () => {
    const sockets = makeSocketFactory();
    const transport = connectCampaignSyncTransport({
      matchId: 'match-1',
      role: 'host',
      playerId: 'pid_host',
      wireToken: 'wire-token',
      url: 'ws://example.test/api/multiplayer/socket',
      socketFactory: sockets.factory,
    });

    transport.sendHostIntent({
      kind: 'AdvanceDay',
      campaignId: 'campaign-1',
      intentId: 'intent-advance-day',
      payload: { days: 1 },
    });

    expect(JSON.parse(sockets.lastSocket().sentRaw[0])).toMatchObject({
      kind: 'CampaignHostIntent',
      matchId: 'match-1',
      playerId: 'pid_host',
      intent: {
        kind: 'AdvanceDay',
        campaignId: 'campaign-1',
        intentId: 'intent-advance-day',
        payload: { days: 1 },
      },
    });
  });

  it('legacy compatibility: observes a resync snapshot revision without proving application', () => {
    // A large-gap resync delivers a CampaignSnapshotPublished baseline
    // stamped sequence -1 and nothing else. Acking only sequence >= 0
    // frames left the rejoiner permanently behind the gate: the server
    // raised their delivered watermark to the snapshot's revision, but
    // no ack could ever arrive until an UNRELATED live event landed -
    // so AdvanceDay stayed refused with nothing anyone could do. After
    // applying a snapshot the client genuinely holds the state at
    // payload.revision, so acking that revision is honest.
    const sockets = makeSocketFactory();
    connectCampaignSyncTransport({
      matchId: 'match-1',
      role: 'guest',
      playerId: 'pid_guest',
      wireToken: 'wire-token',
      url: 'ws://example.test/api/multiplayer/socket',
      socketFactory: sockets.factory,
    });

    sockets.lastSocket().inject({
      kind: 'CampaignEvent',
      matchId: 'match-1',
      ts: '2026-06-21T00:00:00.000Z',
      event: {
        type: 'CampaignSnapshotPublished',
        sequence: -1,
        campaignId: 'campaign-1',
        ts: '2026-06-21T00:00:00.000Z',
        authorPlayerId: 'pid_host',
        scope: 'campaign',
        payload: { matchId: 'match-1', revision: 7 },
      },
    });

    expect(JSON.parse(sockets.lastSocket().sentRaw[0])).toMatchObject({
      kind: 'CampaignAck',
      revision: 7,
    });
  });

  it('legacy compatibility: observes a committed snapshot frame at its log sequence', () => {
    // The live host adopting a record save publishes the checkpoint as a
    // CampaignSnapshot frame at its log sequence (campaignEventWireFrame).
    // Acking only CampaignEvent frames left every guest behind the
    // convergence gate after a host save, so the host's next AdvanceDay was
    // refused (Nightly coop-campaign-two-browser-journey.spec.ts:260).
    const sockets = makeSocketFactory();
    connectCampaignSyncTransport({
      matchId: 'match-1',
      role: 'guest',
      playerId: 'pid_guest',
      wireToken: 'wire-token',
      url: 'ws://example.test/api/multiplayer/socket',
      socketFactory: sockets.factory,
    });
    const snapshot = (sequence: number) => ({
      kind: 'CampaignSnapshot',
      matchId: 'match-1',
      ts: '2026-06-21T00:00:00.000Z',
      event: {
        type: 'CampaignSnapshotPublished',
        sequence,
        campaignId: 'campaign-1',
        ts: '2026-06-21T00:00:00.000Z',
        authorPlayerId: 'system',
        scope: 'campaign',
        payload: {
          state: createEmptyCampaignState('campaign-1'),
          matchId: 'match-1',
          revision: 2,
        },
      },
    });

    sockets.lastSocket().inject(snapshot(-1));
    sockets.lastSocket().inject(snapshot(4));

    expect(sockets.lastSocket().sentRaw.map((raw) => JSON.parse(raw))).toEqual([
      expect.objectContaining({
        kind: 'CampaignAck',
        campaignId: 'campaign-1',
        revision: 4,
      }),
    ]);
  });

  it('legacy compatibility: observes each CampaignEvent sequence without proving application', () => {
    const sockets = makeSocketFactory();
    const transport = connectCampaignSyncTransport({
      matchId: 'match-1',
      role: 'guest',
      playerId: 'pid_guest',
      wireToken: 'wire-token',
      url: 'ws://example.test/api/multiplayer/socket',
      socketFactory: sockets.factory,
    });
    const applied: number[] = [];
    transport.onFrame((message) => {
      if (message.kind === 'CampaignEvent') {
        applied.push(message.event.sequence);
      }
    });

    sockets.lastSocket().inject({
      kind: 'CampaignEvent',
      matchId: 'match-1',
      ts: '2026-06-21T00:00:00.000Z',
      event: {
        type: 'FundsChanged',
        sequence: 4,
        campaignId: 'campaign-1',
        ts: '2026-06-21T00:00:00.000Z',
        authorPlayerId: 'pid_host',
        scope: 'campaign',
        payload: {},
      },
    });

    expect(applied).toEqual([4]);
    expect(JSON.parse(sockets.lastSocket().sentRaw[0])).toMatchObject({
      kind: 'CampaignAck',
      matchId: 'match-1',
      playerId: 'pid_guest',
      campaignId: 'campaign-1',
      revision: 4,
    });
  });
});

// =============================================================================
// G2-RESEAT-1 (P2CG1G2): registry invalidation and seat following
// =============================================================================

// The new seams are read lazily so this suite still compiles and its other
// rows still run against a product without them (RED).
interface ISeat {
  readonly matchId: string;
  readonly campaignId: string;
  readonly playerId: string;
  readonly role: 'host' | 'guest';
}
interface ISeatModule {
  boundCampaignSyncTransport(seat: ISeat): ICampaignSyncTransport | null;
  followCampaignSyncSeat(
    seat: ISeat,
    attach: (
      transport: ICampaignSyncTransport,
      replaced: boolean,
    ) => () => void,
  ): () => void;
  waitForSeatCampaignSnapshot(
    seat: ISeat,
    signal: AbortSignal,
    timeoutMs: number,
  ): Promise<ICampaignEvent<'CampaignSnapshotPublished'>>;
}
function seatModule(): ISeatModule {
  return jest.requireActual(
    '@/lib/campaign/coop/campaignSyncTransportSeat',
  ) as ISeatModule;
}
function subscribeActive(matchId: string, onChange: () => void): () => void {
  const subscribe = (transportModule as unknown as Record<string, unknown>)
    .subscribeActiveCampaignSyncTransport;
  if (typeof subscribe !== 'function') {
    throw new Error('subscribeActiveCampaignSyncTransport is not exported');
  }
  return (subscribe as (m: string, f: () => void) => () => void)(
    matchId,
    onChange,
  );
}

describe('a join the campaign has no seat for', () => {
  afterEach(() => _resetCampaignSyncTransportsForTest());

  it('says in plain words that the campaign is full', async () => {
    const sockets = makeSocketFactory();
    const seat = {
      matchId: 'full-room',
      campaignId: 'campaign-full',
      playerId: 'fourth',
      role: 'guest',
    } as const;
    connectCampaignSyncTransport({
      expectedCampaignId: seat.campaignId,
      matchId: seat.matchId,
      playerId: seat.playerId,
      role: seat.role,
      wireToken: 'token',
      socketFactory: sockets.factory,
    });
    const joined = seatModule().waitForSeatCampaignSnapshot(
      seat,
      new AbortController().signal,
      50,
    );
    sockets.lastSocket().inject({
      kind: 'Error',
      matchId: seat.matchId,
      ts: new Date().toISOString(),
      code: 'AUTH_REJECTED',
      reason: 'campaign-tactical-seats-full',
    });
    await expect(joined).rejects.toThrow(
      'This campaign is full: it already has its game master and two players.',
    );
  });

  it('says that the game master is away when that is why nothing comes', async () => {
    const sockets = makeSocketFactory();
    const seat = {
      matchId: 'paused-room',
      campaignId: 'campaign-paused',
      playerId: 'guest',
      role: 'guest',
    } as const;
    connectCampaignSyncTransport({
      expectedCampaignId: seat.campaignId,
      matchId: seat.matchId,
      playerId: seat.playerId,
      role: seat.role,
      wireToken: 'token',
      socketFactory: sockets.factory,
    });
    const joined = seatModule().waitForSeatCampaignSnapshot(
      seat,
      new AbortController().signal,
      50,
    );
    sockets.lastSocket().inject({
      kind: 'MatchPaused',
      matchId: seat.matchId,
      ts: new Date().toISOString(),
      reason: 'gm-absent',
      pendingSlots: [],
    });
    await expect(joined).rejects.toThrow('The game master is away.');
  });
});

describe('G2-RESEAT-1 registry invalidation and seat following', () => {
  const MATCH = 'match-seat-4';
  const CAMPAIGN = 'campaign-seat-9';
  const TS = '2026-10-18T00:00:00.000Z';
  const seat: ISeat = {
    matchId: MATCH,
    campaignId: CAMPAIGN,
    playerId: 'pid_guest',
    role: 'guest',
  };
  const sockets: IMockSocket[] = [];

  function connect(
    patch: Partial<ISeat> & { lastSeq?: number; bound?: boolean } = {},
  ): ICampaignSyncTransport {
    const factory = makeSocketFactory();
    const transport = connectCampaignSyncTransport({
      matchId: patch.matchId ?? MATCH,
      playerId: patch.playerId ?? seat.playerId,
      role: patch.role ?? seat.role,
      wireToken: 'token',
      expectedCampaignId:
        patch.bound === false ? undefined : (patch.campaignId ?? CAMPAIGN),
      lastSeq: patch.lastSeq,
      socketFactory: factory.factory,
    });
    sockets.push(factory.lastSocket());
    return transport;
  }

  function snapshotFrame(campaignId = CAMPAIGN, stateCampaignId = campaignId) {
    return {
      kind: 'CampaignSnapshot',
      matchId: MATCH,
      ts: TS,
      event: {
        type: 'CampaignSnapshotPublished',
        campaignId,
        sequence: -1,
        ts: TS,
        authorPlayerId: 'pid_host',
        scope: 'campaign',
        payload: {
          matchId: MATCH,
          revision: 0,
          state: createEmptyCampaignState(stateCampaignId),
        },
      },
    };
  }

  beforeEach(() => {
    sockets.length = 0;
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    _resetCampaignSyncTransportsForTest();
  });

  it('notifies after the registry write on connect, replacement and close, and a stale close drops nothing', () => {
    const seen: (ICampaignSyncTransport | null)[] = [];
    subscribeActive(MATCH, () =>
      seen.push(getActiveCampaignSyncTransport(MATCH)),
    );
    const a = connect();
    const b = connect();
    a.close();
    expect(getActiveCampaignSyncTransport(MATCH)).toBe(b);
    b.close();
    expect(seen).toEqual([a, b, null]);
  });

  it('guards a stale unregister and ignores same-object re-registration', () => {
    const fake = (id: string) =>
      ({
        ...connect({ matchId: `scratch-${id}` }),
        matchId: MATCH,
      }) as ICampaignSyncTransport;
    const a = fake('a');
    const b = fake('b');
    const seen: (ICampaignSyncTransport | null)[] = [];
    subscribeActive(MATCH, () =>
      seen.push(getActiveCampaignSyncTransport(MATCH)),
    );
    const releaseA = registerCampaignSyncTransport(a);
    registerCampaignSyncTransport(a);
    const releaseB = registerCampaignSyncTransport(b);
    releaseA();
    expect(getActiveCampaignSyncTransport(MATCH)).toBe(b);
    releaseB();
    expect(seen).toEqual([a, b, null]);
  });

  it('isolates a throwing observer and snapshots observers across reentrant changes', () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const calls: string[] = [];
    subscribeActive(MATCH, () => {
      calls.push('throws');
      throw new Error('observer failed');
    });
    const offSelf = subscribeActive(MATCH, () => {
      calls.push('reentrant');
      offSelf();
      subscribeActive(MATCH, () => calls.push('late'));
    });
    subscribeActive(MATCH, () => calls.push('steady'));
    connect();
    expect(calls).toEqual(['throws', 'reentrant', 'steady']);
    expect(warn).toHaveBeenCalledTimes(1);
    connect();
    expect(calls.slice(3)).toEqual(['throws', 'steady', 'late']);
  });

  it('follows a seat from A to B, detaching A first, and never attaches or closes a foreign transport', () => {
    const { followCampaignSyncSeat, boundCampaignSyncTransport } = seatModule();
    const log: [string, ICampaignSyncTransport, boolean?][] = [];
    const a = connect();
    const stop = followCampaignSyncSeat(seat, (transport, replaced) => {
      log.push(['attach', transport, replaced]);
      return () => log.push(['detach', transport]);
    });
    const b = connect();
    connect({ campaignId: 'campaign-other' });
    connect({ playerId: 'pid_other' });
    expect(boundCampaignSyncTransport(seat)).toBeNull();
    const c = connect();
    stop();
    expect(log).toEqual([
      ['attach', a, false],
      ['detach', a],
      ['attach', b, true],
      ['detach', b],
      ['attach', c, true],
      ['detach', c],
    ]);
    expect(sockets[2].readyState).toBe(1);
    expect(sockets[3].readyState).toBe(1);
  });

  it('waits for the snapshot on the transport currently bound to the seat', async () => {
    const { waitForSeatCampaignSnapshot } = seatModule();
    connect();
    const controller = new AbortController();
    const waiting = waitForSeatCampaignSnapshot(
      seat,
      controller.signal,
      10_000,
    );
    connect();
    sockets[0].inject(snapshotFrame());
    sockets[1].inject(snapshotFrame());
    await expect(waiting).resolves.toMatchObject({
      type: 'CampaignSnapshotPublished',
      campaignId: CAMPAIGN,
    });
  });

  it.each<[string, string, string]>([
    ['event', 'campaign-other', CAMPAIGN],
    ['state', CAMPAIGN, 'campaign-other'],
  ])(
    'rejects a snapshot whose %s names another campaign',
    async (_label, eventCampaign, stateCampaign) => {
      const { waitForSeatCampaignSnapshot } = seatModule();
      connect();
      const waiting = waitForSeatCampaignSnapshot(
        seat,
        new AbortController().signal,
        10_000,
      );
      sockets[0].inject(snapshotFrame(eventCampaign, stateCampaign));
      await expect(waiting).rejects.toThrow('another campaign');
    },
  );

  it('settles once on abort or the fixed timeout and stops listening', async () => {
    jest.useFakeTimers();
    const { waitForSeatCampaignSnapshot } = seatModule();
    connect();
    // The transport's own timers, which the waiters must add nothing to.
    const idle = jest.getTimerCount();
    const controller = new AbortController();
    const aborted = waitForSeatCampaignSnapshot(
      seat,
      controller.signal,
      10_000,
    );
    controller.abort();
    await expect(aborted).rejects.toThrow('cancelled');
    const timed = waitForSeatCampaignSnapshot(
      seat,
      new AbortController().signal,
      10_000,
    );
    jest.advanceTimersByTime(10_000);
    await expect(timed).rejects.toThrow('Timed out');
    expect(jest.getTimerCount()).toBe(idle);
  });

  it('keeps bound and unbound join and numeric ACK bytes identical before any offer', () => {
    jest.useFakeTimers().setSystemTime(new Date(TS));
    const legacy = {
      kind: 'CampaignEvent',
      matchId: MATCH,
      ts: TS,
      event: {
        type: 'FundsChanged',
        sequence: 8,
        campaignId: CAMPAIGN,
        ts: TS,
        authorPlayerId: 'pid_host',
        scope: 'campaign',
        payload: {},
      },
    };
    const run = (bound: boolean): string[] => {
      const transport = connect({ bound, lastSeq: 7 });
      const socket = sockets[sockets.length - 1];
      socket.fireOpen();
      socket.inject(legacy);
      transport.close();
      return socket.sentRaw.slice();
    };
    const unbound = run(false);
    const bound = run(true);
    expect(bound).toEqual(unbound);
    expect(JSON.parse(bound[0])).toMatchObject({
      kind: 'CampaignJoin',
      lastSeq: 7,
    });
    const ack = JSON.parse(bound[bound.length - 1]);
    expect(ack).toMatchObject({ kind: 'CampaignAck', revision: 8 });
    expect(ack.appliedView).toBeUndefined();
  });
});
