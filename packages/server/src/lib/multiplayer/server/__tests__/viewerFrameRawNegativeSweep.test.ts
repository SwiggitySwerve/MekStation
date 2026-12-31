/**
 * Raw-wire negative sweep: the JSON sent to a player is searched for what
 * only the server may know.
 */

import type { IGameEvent } from '@/types/gameplay';
import type {
  IEventMessage,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import {
  AuthorizedViewerResolver,
  mintVerifiedPrincipal,
  type IAuthorizedViewer,
  type IMembershipRecord,
  type IMembershipSource,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { MATCH_WIRE_PUBLICATION_BOUNDARY } from '@/lib/multiplayer/server/projection/ViewerPublicationBoundary';
import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
} from '@/types/gameplay';
import { recordedHouseRulesSchema } from '@/types/gameplay/HouseRules';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { nowIso, type IIntent } from '@/types/multiplayer/Protocol';

import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';
import { commitThenPublish } from '../ServerMatchHostPublication';
import { recordOnHost } from './viewerHead.test-helpers';
import { makeViewerHost } from './viewerHost.test-helpers';

const SEQUENCE_KEY = /"sequence"\s*:/;
const PRIVATE_REASON_SENTINEL = 'GM-PRIVATE-REASON-SENTINEL-11-4';
const CONCEALED_EVENT_ID = 'evt-concealed-sentinel-11-4';
const PRIVATE_RECORD_REF_SENTINEL = 'f'.repeat(32);

/**
 * Id-shaped keys the match-wire protocol actually declares on a
 * player-visible Event / ReplayChunk. Anything id-shaped that is not
 * in this set is a leak of an internal identifier. Documented here so
 * the row cannot quietly grow an allowlist around a new authority key.
 */
const PUBLIC_ID_SHAPED_KEYS: ReadonlySet<string> = new Set([
  'matchId',
  'id',
  'gameId',
  'actorId',
  'unitId',
  'attackerId',
  'targetId',
  'weaponId',
  'ammoBinId',
  'binId',
  'defenderId',
  'incomingWeaponId',
  'amsWeaponId',
  'blockerUnitId',
  'objectId',
  'objectiveId',
  'encounterId',
  'intentId',
  'playerId',
  'pilotId',
  'spotterId',
  'campaignId',
  'contractId',
  'scenarioId',
  'fromSeq',
  'toSeq',
  'deliverySequence',
  'deliverySequences',
  'toDeliverySequence',
  'fromDeliverySequence',
  // The view names whose turn it is, or null (`IFogViewState`).
  'activeUnitId',
]);

/**
 * Position-like keys a player frame may carry: delivery numbering and replay
 * envelope bounds. Their numbers may equal a hidden authority sequence.
 */
const COINCIDENTAL_NUMERIC_KEYS: ReadonlySet<string> = new Set([
  'deliverySequence',
  'deliverySequences',
  'toDeliverySequence',
  'fromDeliverySequence',
  'fromSeq',
  'toSeq',
]);

const FORBIDDEN_METADATA_KEYS: ReadonlySet<string> = new Set([
  'visibility',
  'sequence',
  'rowid',
  'rowId',
  '_id',
  'authorityId',
  'authoritySeq',
  'authoritySequence',
  'eventSeq',
  'logIndex',
  'commitPosition',
  'streamRevision',
  'commandId',
  'eventDigest',
  'previousStreamEventDigest',
  'canonicalizerVersion',
  'privateReason',
  'privateMetadata',
  'privateRecordRef',
  'hiddenNotes',
  'gmReason',
  'sequenceHint',
]);

interface IRawSocket extends IMatchSocket {
  readonly sent: string[];
}

function makeRawSocket(): IRawSocket {
  const sent: string[] = [];
  return {
    send(data: string) {
      sent.push(data);
    },
    close() {},
    readyState: 1,
    sent,
  } as IRawSocket;
}

function parseKind(raw: string): string {
  return (JSON.parse(raw) as IServerMessage).kind;
}

/** Event / ReplayChunk frames only — control envelopes are not projections. */
function projectionFrames(socket: IRawSocket): string[] {
  return socket.sent.filter((raw) =>
    ['Event', 'ReplayChunk'].includes(parseKind(raw)),
  );
}

function allFrames(socket: IRawSocket): string[] {
  return [...socket.sent];
}

function deliveredEventIds(rawFrames: readonly string[]): string[] {
  const ids: string[] = [];
  for (const raw of rawFrames) {
    const parsed = JSON.parse(raw) as IServerMessage;
    if (parsed.kind === 'Event') {
      const id = (parsed.event as { id?: unknown } | undefined)?.id;
      if (typeof id === 'string') ids.push(id);
    }
    if (parsed.kind === 'ReplayChunk') {
      for (const event of parsed.events) {
        const id = (event as { id?: unknown }).id;
        if (typeof id === 'string') ids.push(id);
      }
    }
  }
  return ids;
}

function eventObjects(rawFrames: readonly string[]): unknown[] {
  const events: unknown[] = [];
  for (const raw of rawFrames) {
    const parsed = JSON.parse(raw) as IServerMessage;
    if (parsed.kind === 'Event') events.push(parsed.event);
    if (parsed.kind === 'ReplayChunk') {
      for (const event of parsed.events) events.push(event);
    }
  }
  return events;
}

interface IShown {
  readonly id: string;
  readonly sequence: number;
}

/** The events shown inside the frames, in delivery order. */
function shownEvents(rawFrames: readonly string[]): IShown[] {
  return eventObjects(rawFrames).flatMap(
    (frame) => (frame as { payload: { events: IShown[] } }).payload.events,
  );
}

/**
 * Shown events are numbered by what this audience was shown, one after the
 * other, so neither number nor id can count what it was not told.
 */
function expectOwnCount(rawFrames: readonly string[], matchId: string): void {
  const shown = shownEvents(rawFrames);
  expect(shown.length).toBeGreaterThan(0);
  const first = shown[0].sequence;
  expect(shown.map(({ sequence, id }) => [sequence, id])).toEqual(
    shown.map((_, index) => [
      first + index,
      `${matchId}:shown:${first + index}`,
    ]),
  );
}

/** The message without the shown events' own numbers, checked separately. */
function withoutShownSequence(raw: string): unknown {
  const message = JSON.parse(raw) as { event?: unknown; events?: unknown[] };
  for (const frame of message.events ?? [message.event]) {
    const { payload } = (frame ?? {}) as {
      payload?: { events?: { sequence?: number }[] };
    };
    for (const shown of payload?.events ?? []) delete shown.sequence;
  }
  return message;
}

function walkKeys(
  value: unknown,
  visit: (key: string, nested: unknown, parent: object) => void,
): void {
  if (Array.isArray(value)) {
    for (const item of value) walkKeys(item, visit);
    return;
  }
  if (typeof value !== 'object' || value === null) return;
  for (const [key, nested] of Object.entries(value)) {
    visit(key, nested, value);
    walkKeys(nested, visit);
  }
}

function isIdShaped(key: string): boolean {
  return /id$/i.test(key) || /seq/i.test(key) || key.startsWith('_');
}

function unexpectedFrameKeys(frame: IServerMessage): string[] {
  const events =
    frame.kind === 'Event'
      ? [frame.event]
      : frame.kind === 'ReplayChunk'
        ? frame.events
        : [];
  const publicRules = new Set<unknown>();
  const changedKeys: string[] = [];
  const admit = (config: unknown): void => {
    const rules = (config as { houseRules?: unknown } | undefined)?.houseRules;
    if (recordedHouseRulesSchema.safeParse(rules).success)
      publicRules.add(rules);
  };
  for (const entry of events) {
    const event = entry as {
      type?: unknown;
      payload?: {
        config?: unknown;
        changes?: { at: string[]; to?: unknown }[];
      };
    };
    if (event?.type === GameEventType.GameCreated) admit(event.payload?.config);
    for (const { at, to } of event?.payload?.changes ?? []) {
      changedKeys.push(...at);
      if (at.join('.') === 'config') admit(to);
    }
  }
  const unexpected: string[] = [];
  const check = (key: string): void => {
    if (
      FORBIDDEN_METADATA_KEYS.has(key) ||
      (isIdShaped(key) && !PUBLIC_ID_SHAPED_KEYS.has(key))
    ) {
      unexpected.push(key);
    }
  };
  changedKeys.forEach(check);
  walkKeys(frame, (key, _value, parent) => {
    if (key === 'baseId' && publicRules.has(parent)) return;
    check(key);
  });
  return unexpected;
}

/** Keys that would name an authority position rather than a game fact. */
function isPositionLikeKey(key: string): boolean {
  if (COINCIDENTAL_NUMERIC_KEYS.has(key)) return false;
  return (
    /seq/i.test(key) ||
    /authority/i.test(key) ||
    /rowid/i.test(key) ||
    /logIndex/i.test(key) ||
    key === 'index' ||
    /cursor/i.test(key)
  );
}

function collectNumbers(
  value: unknown,
): Array<{ readonly key: string; readonly n: number }> {
  const found: Array<{ key: string; n: number }> = [];
  walkKeys(value, (key, nested) => {
    if (typeof nested === 'number' && Number.isFinite(nested)) {
      found.push({ key, n: nested });
    }
    if (Array.isArray(nested)) {
      for (const item of nested) {
        if (typeof item === 'number' && Number.isFinite(item)) {
          found.push({ key, n: item });
        }
      }
    }
  });
  return found;
}

const PLAYER_ROW: IMembershipRecord = {
  principalId: 'user-player',
  principalKind: 'human',
  campaignId: 'campaign-alpha',
  campaignSessionId: 'session-raw-sweep',
  matchId: 'match-raw-sweep',
  participantId: 'participant-player',
  role: 'player',
  ownedForceIds: ['force-1'],
  membershipRevision: 1,
  active: true,
};

const GM_ROW: IMembershipRecord = {
  ...PLAYER_ROW,
  principalId: 'user-gm',
  participantId: 'participant-gm',
  role: 'gm',
  ownedForceIds: ['force-gm'],
};

class FakeMembershipSource implements IMembershipSource {
  public constructor(private readonly row: IMembershipRecord) {}

  public async lookupMembership(
    principalId: string,
    campaignSessionId: string,
  ): Promise<IMembershipRecord | null> {
    if (
      principalId !== this.row.principalId ||
      campaignSessionId !== this.row.campaignSessionId
    ) {
      return null;
    }
    return this.row;
  }
}

async function brandedViewer(
  row: IMembershipRecord,
): Promise<IAuthorizedViewer> {
  const resolver = new AuthorizedViewerResolver(new FakeMembershipSource(row));
  return resolver.resolve(
    mintVerifiedPrincipal(row.principalId),
    row.campaignSessionId,
  );
}

async function advance(host: ServerMatchHost, matchId: string): Promise<void> {
  for (const intentId of ['i1', 'i2', 'i3', 'i4']) {
    await host.handleIntent({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'pid_host',
      intentId,
      intent: { kind: 'AdvancePhase' },
    } as unknown as IIntent);
  }
}

function concealedActorOnlyEvent(
  matchId: string,
  sequence: number,
): IGameEvent {
  return {
    id: CONCEALED_EVENT_ID,
    gameId: matchId,
    sequence,
    timestamp: '2026-06-30T12:00:00.000Z',
    type: GameEventType.MovementDeclared,
    turn: 1,
    phase: GamePhase.Movement,
    actorId: 'u2',
    visibility: 'actor-only',
    payload: {
      unitId: 'u2',
      from: { q: -2, r: 5 },
      to: { q: -1, r: 5 },
      facing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 1,
      heatGenerated: 0,
      privateReason: PRIVATE_REASON_SENTINEL,
    },
  } as unknown as IGameEvent;
}

async function broadcast(
  host: ServerMatchHost,
  matchId: string,
  event: IGameEvent,
): Promise<void> {
  const fn = (
    host as unknown as {
      broadcastEvent(message: IEventMessage): Promise<void>;
    }
  ).broadcastEvent.bind(host);
  await fn({
    kind: 'Event',
    matchId,
    ts: nowIso(),
    event,
  });
}

async function driveFogMatch(matchId: string) {
  const { host, store } = await makeViewerHost(matchId, true);
  const player = makeRawSocket();
  const opponent = makeRawSocket();
  host.attachSocket(player, 'pid_host');
  host.attachSocket(opponent, 'pid_opp');
  await advance(host, matchId);
  const stored = await host.getEventsFromSeq(0);
  return { host, store, matchId, player, opponent, stored };
}

/** A fresh socket that joins the running match and is replayed. */
async function rejoin(
  host: ServerMatchHost,
  playerId: string,
): Promise<IRawSocket> {
  const socket = makeRawSocket();
  host.attachSocket(socket, playerId);
  await host.handleSessionJoin(
    socket,
    playerId,
    undefined,
    undefined,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
  return socket;
}

describe('viewer frame raw-wire negative sweep', () => {
  describe('(a) authority sequence', () => {
    it('numbers player frames by what that player was shown, never by the record', async () => {
      const { host, matchId, player, opponent } =
        await driveFogMatch('m-raw-seq-live');

      const joiner = makeRawSocket();
      host.attachSocket(joiner, 'pid_opp');
      await host.sendReplay(joiner, 0, 'pid_opp');
      expect(
        projectionFrames(joiner).some(
          (raw) => parseKind(raw) === 'ReplayChunk',
        ),
      ).toBe(true);
      const resync = await rejoin(host, 'pid_host');

      for (const socket of [player, opponent, joiner, resync]) {
        const frames = projectionFrames(socket);
        expect(frames.length).toBeGreaterThan(0);
        expectOwnCount(frames, matchId);
        for (const raw of frames) {
          expect(JSON.stringify(withoutShownSequence(raw))).not.toMatch(
            SEQUENCE_KEY,
          );
        }
      }
      // A replay starts at the beginning, so its count starts at zero.
      expect(shownEvents(projectionFrames(resync))[0].sequence).toBe(0);
    });

    it('keeps "sequence": on a GM projection of a real host event', async () => {
      const { stored } = await driveFogMatch('m-raw-seq-gm');
      const authority = stored.find(
        (event) => typeof event.sequence === 'number',
      );
      expect(authority).toBeDefined();

      const envelope: IEventMessage = {
        kind: 'Event',
        matchId: 'm-raw-seq-gm',
        ts: nowIso(),
        event: authority,
      };
      const gm = await brandedViewer(GM_ROW);
      const playerViewer = await brandedViewer(PLAYER_ROW);
      const gmGuarded = MATCH_WIRE_PUBLICATION_BOUNDARY.guardLiveEvent(
        gm,
        envelope,
      );
      const playerGuarded = MATCH_WIRE_PUBLICATION_BOUNDARY.guardLiveEvent(
        playerViewer,
        envelope,
      );
      expect(gmGuarded.kind).toBe('send');
      expect(playerGuarded.kind).toBe('send');
      if (gmGuarded.kind !== 'send' || playerGuarded.kind !== 'send') return;

      const gmRaw = JSON.stringify(gmGuarded.value);
      const playerRaw = JSON.stringify(playerGuarded.value);
      expect(gmRaw).toMatch(SEQUENCE_KEY);
      expect(playerRaw).not.toMatch(SEQUENCE_KEY);
    });
  });

  describe('(b) private ids', () => {
    it('carries only protocol-declared id-shaped keys on player frames', async () => {
      const { player, opponent, host } = await driveFogMatch('m-raw-ids');
      const joiner = makeRawSocket();
      host.attachSocket(joiner, 'pid_opp');
      await host.sendReplay(joiner, 0, 'pid_opp');

      const rawFrames = [
        ...projectionFrames(player),
        ...projectionFrames(opponent),
        ...projectionFrames(joiner),
      ];
      expect(rawFrames.length).toBeGreaterThan(0);

      const unexpected = new Set<string>();
      for (const raw of rawFrames) {
        for (const key of unexpectedFrameKeys(
          withoutShownSequence(raw) as IServerMessage,
        ))
          unexpected.add(key);
      }
      expect(Array.from(unexpected).sort()).toEqual([]);
    });

    it('rejects a private baseId outside the validated opening rules', () => {
      const event = {
        type: GameEventType.GameCreated,
        payload: {
          config: { houseRules: { baseId: PRIVATE_RECORD_REF_SENTINEL } },
        },
      };
      const envelope = {
        kind: 'Event',
        matchId: 'm-raw-ids',
        ts: nowIso(),
        event,
      } as const;
      expect(unexpectedFrameKeys(envelope)).toEqual(['baseId']);
      expect(
        unexpectedFrameKeys({
          ...envelope,
          event: { payload: { baseId: 'mekstation' } },
        }),
      ).toEqual(['baseId']);
    });

    it('removes a planted private-record opaque ref from a player-safe fact while retaining it for the GM', async () => {
      const { stored } = await driveFogMatch('m-raw-private-record-ref');
      const authority = stored.find(
        (event) => typeof event.sequence === 'number',
      );
      expect(authority).toBeDefined();
      if (authority === undefined) return;

      const envelope: IEventMessage = {
        kind: 'Event',
        matchId: 'm-raw-private-record-ref',
        ts: nowIso(),
        event: {
          ...authority,
          privateRecordRef: PRIVATE_RECORD_REF_SENTINEL,
          payload: {
            ...authority.payload,
            privateRecordRef: PRIVATE_RECORD_REF_SENTINEL,
          },
        },
      };
      const gm = await brandedViewer(GM_ROW);
      const player = await brandedViewer(PLAYER_ROW);
      const gmGuarded = MATCH_WIRE_PUBLICATION_BOUNDARY.guardLiveEvent(
        gm,
        envelope,
      );
      const playerGuarded = MATCH_WIRE_PUBLICATION_BOUNDARY.guardLiveEvent(
        player,
        envelope,
      );

      expect(gmGuarded.kind).toBe('send');
      expect(playerGuarded.kind).toBe('send');
      if (gmGuarded.kind !== 'send' || playerGuarded.kind !== 'send') return;

      const gmRaw = JSON.stringify(gmGuarded.value);
      const playerRaw = JSON.stringify(playerGuarded.value);
      expect(gmRaw).toContain(PRIVATE_RECORD_REF_SENTINEL);
      expect(playerRaw).not.toContain(PRIVATE_RECORD_REF_SENTINEL);
      expect(playerRaw).not.toContain('privateRecordRef');
    });
  });

  describe('(c) hidden metadata / GM-private reasons', () => {
    it('sends the other side nothing for a sealed order, and nobody its private reason', async () => {
      const { host, store, matchId, player, opponent } =
        await driveFogMatch('m-raw-hidden');
      const playerBefore = allFrames(player);
      const opponentBefore = allFrames(opponent).length;
      const replayBefore = shownEvents(
        projectionFrames(await rejoin(host, 'pid_host')),
      );

      // Frames are folded from the store, so the private fields are planted
      // there. The publisher refuses an unknown payload key, so it is handed
      // the same order without the reason.
      const order = concealedActorOnlyEvent(matchId, host.highestSeq() + 1);
      const { privateReason: _reason, ...publicPayload } =
        order.payload as unknown as Record<string, unknown>;
      const event = {
        ...order,
        privateRecordRef: PRIVATE_RECORD_REF_SENTINEL,
      };
      await store.appendEvent(matchId, event);
      recordOnHost(host, event);
      await broadcast(host, matchId, {
        ...order,
        payload: publicPayload as unknown as IGameEvent['payload'],
      });

      // The owner is told of the order, so it did reach the publisher.
      const owners = allFrames(opponent).slice(opponentBefore).join('\n');
      expect(owners).toContain(order.type);
      expect(allFrames(player)).toEqual(playerBefore);

      const resync = await rejoin(host, 'pid_host');
      expect(shownEvents(projectionFrames(resync))).toEqual(replayBefore);
      const wire = [player, opponent, resync].flatMap(allFrames).join('\n');
      for (const secret of [
        PRIVATE_REASON_SENTINEL,
        'privateReason',
        PRIVATE_RECORD_REF_SENTINEL,
        'privateRecordRef',
        CONCEALED_EVENT_ID,
      ]) {
        expect(wire).not.toContain(secret);
      }
      // No recorded id reaches a player: frames and shown events have their own.
      for (const recorded of await host.getEventsFromSeq(0)) {
        expect(wire).not.toContain(recorded.id);
      }
    });
  });

  describe('host schema preflight for concealed raw metadata', () => {
    it('refuses an unknown payload key privately without any event frames', async () => {
      const { host, matchId, player, opponent } = await driveFogMatch(
        'm-raw-invalid-publication',
      );
      const storedBefore = await host.getEventsFromSeq(0);
      const playerBefore = allFrames(player);
      const opponentBefore = allFrames(opponent);
      const appendEvent = jest.fn(async (_event: IGameEvent) => undefined);
      const broadcastEvent = jest.fn(async (message: IEventMessage) =>
        broadcast(host, matchId, message.event as IGameEvent),
      );
      const closeMatch = jest.fn(async () => undefined);
      const sendRefusal = jest.fn((message: IServerMessage) =>
        player.send(JSON.stringify(message), { compress: false }),
      );
      const result = await commitThenPublish({
        matchId,
        intentId: 'unknown-private-reason',
        events: [concealedActorOnlyEvent(matchId, host.highestSeq() + 1)],
        appendEvent,
        broadcastEvent,
        closeMatch,
        sendRefusal,
      });

      expect(result).toMatchObject({
        committed: false,
        messages: [{ kind: 'Error', code: 'INTERNAL_ERROR' }],
      });
      expect(sendRefusal).toHaveBeenCalledTimes(1);
      expect(allFrames(player).slice(playerBefore.length)).toEqual(
        result.messages.map((message) => JSON.stringify(message)),
      );
      expect(allFrames(opponent)).toEqual(opponentBefore);
      expect(appendEvent).not.toHaveBeenCalled();
      expect(broadcastEvent).not.toHaveBeenCalled();
      expect(closeMatch).not.toHaveBeenCalled();
      expect(await host.getEventsFromSeq(0)).toEqual(storedBefore);
      expect(JSON.stringify(result.messages)).not.toContain(
        PRIVATE_REASON_SENTINEL,
      );
    });
  });

  describe('(d) inferable concealment', () => {
    it('does not reconstruct a hidden authority position from any numeric field', async () => {
      const { player, host, matchId } = await driveFogMatch('m-raw-infer');
      const resync = await rejoin(host, 'pid_host');

      // The frame ids count this audience's own frames, one after the other.
      for (const socket of [player, resync]) {
        const ids = deliveredEventIds(projectionFrames(socket));
        expect(ids.length).toBeGreaterThan(0);
        const first = Number(ids[0].split(':').at(-1));
        expect(ids).toEqual(
          ids.map((_, index) => `${matchId}:view:${first + index}`),
        );
      }

      // With the shown events' own count set aside, nothing names a position.
      const positions: string[] = [];
      for (const raw of [...allFrames(player), ...allFrames(resync)]) {
        for (const { key, n } of collectNumbers(withoutShownSequence(raw))) {
          if (isPositionLikeKey(key)) positions.push(`${key}=${n}`);
        }
      }
      expect(positions).toEqual([]);

      const bounds = allFrames(resync)
        .map(
          (raw) =>
            JSON.parse(raw) as {
              kind?: string;
              fromSeq?: number;
              toSeq?: number;
              fromDeliverySequence?: number;
              toDeliverySequence?: number;
              totalEvents?: number;
            },
        )
        .filter(({ kind }) => kind === 'ReplayStart' || kind === 'ReplayEnd');
      expect(bounds.map(({ kind }) => kind)).toEqual([
        'ReplayStart',
        'ReplayEnd',
      ]);
      expect(bounds[0].fromSeq).toBeUndefined();
      expect(bounds[1].toSeq).toBeUndefined();
      expect(typeof bounds[0].totalEvents).toBe('number');
      // Delivery numbers span exactly the events counted.
      expect(bounds[1].toDeliverySequence).toBe(
        bounds[0].fromDeliverySequence! + bounds[0].totalEvents! - 1,
      );
    });

    it('keeps ReplayStart.fromSeq and ReplayEnd.toSeq on a GM projection', async () => {
      const { stored, matchId } = await driveFogMatch('m-raw-env-gm');
      const authority = stored.filter(
        (event) => typeof event.sequence === 'number',
      );
      expect(authority.length).toBeGreaterThan(1);
      const lastSequence = authority[authority.length - 1].sequence;
      const frames = {
        start: {
          kind: 'ReplayStart' as const,
          matchId,
          ts: nowIso(),
          fromSeq: 0,
          totalEvents: authority.length,
        },
        chunks: [
          {
            kind: 'ReplayChunk' as const,
            matchId,
            ts: nowIso(),
            events: authority as unknown[],
          },
        ],
        end: {
          kind: 'ReplayEnd' as const,
          matchId,
          ts: nowIso(),
          toSeq: lastSequence,
        },
      };
      const gm = await brandedViewer(GM_ROW);
      const playerViewer = await brandedViewer(PLAYER_ROW);
      const gmGuarded = MATCH_WIRE_PUBLICATION_BOUNDARY.guardReplayFrames(
        gm,
        frames,
      );
      const playerGuarded = MATCH_WIRE_PUBLICATION_BOUNDARY.guardReplayFrames(
        playerViewer,
        frames,
      );
      expect(gmGuarded.kind).toBe('send');
      expect(playerGuarded.kind).toBe('send');
      if (gmGuarded.kind !== 'send' || playerGuarded.kind !== 'send') return;

      expect(gmGuarded.frames.start).toMatchObject({
        kind: 'ReplayStart',
        fromSeq: 0,
      });
      expect(gmGuarded.frames.end).toMatchObject({
        kind: 'ReplayEnd',
        toSeq: lastSequence,
      });
      expect(playerGuarded.frames.start).toMatchObject({ kind: 'ReplayStart' });
      expect(playerGuarded.frames.end).toMatchObject({ kind: 'ReplayEnd' });
      expect(playerGuarded.frames.start).not.toHaveProperty('fromSeq');
      expect(playerGuarded.frames.end).not.toHaveProperty('toSeq');
    });
  });
});
