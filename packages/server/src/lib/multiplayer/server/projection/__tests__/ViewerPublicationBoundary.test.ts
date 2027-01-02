import type { IGameEvent, IGameState } from '@/types/gameplay';
import type { IEventMessage, IIntent } from '@/types/multiplayer/Protocol';

import { MATCH_WIRE_SEALED_DECLARATION_TYPES } from '@/lib/battle-session/sealedChoices';
import {
  AuthorizedViewerResolver,
  mintVerifiedPrincipal,
  type IAuthorizedViewer,
  type IMembershipRecord,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { MatchSeatMembershipSource } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import { InMemoryMatchStore } from '@/lib/multiplayer/server/InMemoryMatchStore';
import {
  MATCH_WIRE_PROJECTOR_VERSION,
  MATCH_WIRE_V2_DECISIONS,
  listedMatchWireEventTypes,
} from '@/lib/multiplayer/server/projection/MatchWireAudienceCatalog';
import { createMatchWireSealedChoiceAudienceContext } from '@/lib/multiplayer/server/projection/MatchWireSealedChoices';
import { ViewerAudienceProjector } from '@/lib/multiplayer/server/projection/ViewerAudienceProjector';
import {
  VIEWER_PROJECTION_MESSAGES,
  ViewerProjectionError,
  type JsonValue,
} from '@/lib/multiplayer/server/projection/ViewerProjectionTypes';
import {
  MATCH_WIRE_PUBLICATION_BOUNDARY,
  ViewerPublicationBoundary,
} from '@/lib/multiplayer/server/projection/ViewerPublicationBoundary';
import { streamReplay } from '@/lib/multiplayer/server/reconnection/replayStream';
import { GameEventType, GamePhase } from '@/types/gameplay';
import { nowIso } from '@/types/multiplayer/Protocol';

import {
  framesOf,
  MockWireSocket,
} from '../../__tests__/campaignGrantChannel.test-helpers';
import { FakeMembershipSource } from '../../__tests__/fakeMembershipSource.test-helpers';
import { makeSeatedHost } from './seatedDuel.test-helpers';

const HIDDEN_MARKER = 'HIDDEN-PAYLOAD-MARKER';
const SECRET_FRAGMENT = 'SECRET-FRAGMENT';
const SESSION_ID = 'session-pub';
const MATCH_ID = 'match-pub';

const PLAYER_ROW: IMembershipRecord = {
  principalId: 'user-player',
  principalKind: 'human',
  campaignId: 'campaign-alpha',
  campaignSessionId: SESSION_ID,
  matchId: MATCH_ID,
  participantId: 'participant-player',
  role: 'player',
  ownedForceIds: ['force-1'],
  membershipRevision: 3,
  active: true,
};

const GM_ROW: IMembershipRecord = {
  ...PLAYER_ROW,
  principalId: 'user-gm',
  participantId: 'participant-gm',
  role: 'gm',
  ownedForceIds: ['force-gm'],
};

/** Mints a branded viewer from a membership row. */
async function resolveViewer(
  row: IMembershipRecord,
): Promise<IAuthorizedViewer> {
  const source = new FakeMembershipSource();
  source.set(row);
  const resolver = new AuthorizedViewerResolver(source);
  return resolver.resolve(
    mintVerifiedPrincipal(row.principalId),
    row.campaignSessionId,
  );
}

/** Identity project used by synthetic catalogs. */
function projectIdentity(payload: unknown): JsonValue {
  return payload as JsonValue;
}

const SEATED_DUEL = {
  matchId: 'match-publication',
  status: 'active',
  roomCode: 'PUBLISH',
  seed: 11,
} as const;

/** Engine-mutating AdvancePhase envelope. */
function advanceIntent(matchId: string, playerId: string): IIntent {
  return {
    kind: 'Intent',
    matchId,
    ts: nowIso(),
    playerId,
    intentId: `intent-${playerId}-pub`,
    intent: { kind: 'AdvancePhase' },
  };
}

/** Builds a live Event envelope around a synthetic typed payload. */
function liveEvent(type: string, payload: unknown): IEventMessage {
  return {
    kind: 'Event',
    matchId: MATCH_ID,
    ts: '2026-08-21T23:00:00.000Z',
    event: { type, payload },
  };
}

/** Authoritative rows shaped like the emitter's, stamp included. */
function paginationEvents(count: number): readonly IGameEvent[] {
  return Array.from({ length: count }, (_unused, index) => ({
    id: `evt-page-${index}`,
    gameId: MATCH_ID,
    sequence: index,
    timestamp: '2026-08-21T23:00:00.000Z',
    type: 'phase_changed',
    turn: 1,
    phase: 'movement',
    visibility: 'public',
    payload: { fromPhase: 'initiative', toPhase: 'movement' },
  })) as unknown as readonly IGameEvent[];
}

/** The same row as a player viewer holds it, stamps removed. */
function asPlayerHoldsIt({
  visibility: _visibility,
  sequence: _sequence,
  ...kept
}: IGameEvent): Record<string, unknown> {
  return kept;
}

/** Test-only catalog: public, hidden, gm-only. Not the production v1 map. */
function hiddenGapBoundary(): ViewerPublicationBoundary {
  return new ViewerPublicationBoundary(
    new ViewerAudienceProjector({
      projectorVersion: 1,
      streamType: 'hidden-gap-proof',
      decisions: [
        {
          eventType: 'public_alpha',
          decision: { kind: 'public', project: projectIdentity },
        },
        { eventType: 'hidden_gap', decision: { kind: 'hidden' } },
        {
          eventType: 'public_beta',
          decision: { kind: 'public', project: projectIdentity },
        },
        {
          eventType: 'gm_briefing',
          decision: { kind: 'gm-only', project: projectIdentity },
        },
      ],
    }),
  );
}

/** Test-only catalog whose project throws for one type. */
function throwingBoundary(): ViewerPublicationBoundary {
  return new ViewerPublicationBoundary(
    new ViewerAudienceProjector({
      projectorVersion: 1,
      streamType: 'throw-proof',
      decisions: [
        {
          eventType: 'boom_type',
          decision: {
            kind: 'public',
            project: (): JsonValue => {
              throw new Error(`${SECRET_FRAGMENT} leaked`);
            },
          },
        },
      ],
    }),
  );
}

describe('viewer publication boundary', () => {
  describe('live parity on a real host', () => {
    it('projected Event frames equal raw socket frames, stamps included', async () => {
      const { host, store, matchId } = await makeSeatedHost(SEATED_DUEL);
      const hostSock = new MockWireSocket();
      const guestSock = new MockWireSocket();
      expect(await host.admitSocket(hostSock, 'pid_host')).not.toBeNull();
      expect(await host.admitSocket(guestSock, 'pid_guest')).not.toBeNull();
      hostSock.sent.length = 0;
      guestSock.sent.length = 0;

      await host.handleIntent(
        advanceIntent(matchId, 'pid_host'),
        'conn-host',
        'pid_host',
      );

      const hostEvents = framesOf(hostSock, 'Event');
      const guestEvents = framesOf(guestSock, 'Event');
      expect(hostEvents.length).toBeGreaterThan(0);
      // As strings, so that the order of keys is compared too.
      expect(JSON.stringify(guestEvents)).toBe(JSON.stringify(hostEvents));

      const resolver = new AuthorizedViewerResolver(
        new MatchSeatMembershipSource(store),
      );
      const hostViewer = await resolver.resolve(
        mintVerifiedPrincipal('pid_host'),
        matchId,
      );
      const guestViewer = await resolver.resolve(
        mintVerifiedPrincipal('pid_guest'),
        matchId,
      );
      for (const raw of hostEvents) {
        const hostGuarded = MATCH_WIRE_PUBLICATION_BOUNDARY.guardLiveEvent(
          hostViewer,
          raw,
        );
        const guestGuarded = MATCH_WIRE_PUBLICATION_BOUNDARY.guardLiveEvent(
          guestViewer,
          raw,
        );
        expect(hostGuarded).toEqual({ kind: 'send', value: raw });
        expect(guestGuarded).toEqual({ kind: 'send', value: raw });
        if (hostGuarded.kind === 'send') {
          expect(hostGuarded.value).toBe(raw);
        }
        const event = raw.event as { payload?: { intentId?: string } };
        if (event.payload?.intentId !== undefined) {
          expect(event.payload.intentId).toBe('intent-pid_host-pub');
        }
      }
    });
  });

  describe('hidden gap', () => {
    it('omits the hidden frame with no marker and delivers gm-only only to gm', async () => {
      const boundary = hiddenGapBoundary();
      const player = await resolveViewer(PLAYER_ROW);
      const gm = await resolveViewer(GM_ROW);
      const alpha = liveEvent('public_alpha', { headline: 'A' });
      const hidden = liveEvent('hidden_gap', { secret: HIDDEN_MARKER });
      const beta = liveEvent('public_beta', { headline: 'B' });
      const briefing = liveEvent('gm_briefing', { briefing: 'GM-ONLY' });

      const playerSequence = [
        boundary.guardLiveEvent(player, alpha),
        boundary.guardLiveEvent(player, hidden),
        boundary.guardLiveEvent(player, beta),
      ];
      expect(playerSequence.map((row) => row.kind)).toEqual([
        'send',
        'omit',
        'send',
      ]);
      const serialized = JSON.stringify(
        playerSequence.filter((row) => row.kind === 'send'),
      );
      expect(serialized).not.toContain(HIDDEN_MARKER);
      expect(serialized).toContain('A');
      expect(serialized).toContain('B');

      const playerBriefing = boundary.guardLiveEvent(player, briefing);
      const gmBriefing = boundary.guardLiveEvent(gm, briefing);
      expect(playerBriefing.kind).toBe('omit');
      expect(gmBriefing).toEqual({ kind: 'send', value: briefing });

      const mixedFrames = {
        start: {
          kind: 'ReplayStart' as const,
          matchId: MATCH_ID,
          ts: '2026-08-21T23:00:00.000Z',
          fromSeq: 0,
          totalEvents: 3,
        },
        chunks: [
          {
            kind: 'ReplayChunk' as const,
            matchId: MATCH_ID,
            ts: '2026-08-21T23:00:00.000Z',
            events: [
              { type: 'public_alpha', payload: { headline: 'A' }, sequence: 1 },
              {
                type: 'hidden_gap',
                payload: { secret: HIDDEN_MARKER },
                sequence: 2,
              },
              { type: 'public_beta', payload: { headline: 'B' }, sequence: 3 },
            ],
          },
        ],
        end: {
          kind: 'ReplayEnd' as const,
          matchId: MATCH_ID,
          ts: '2026-08-21T23:00:00.000Z',
          toSeq: 3,
        },
      };
      const guardedReplay = boundary.guardReplayFrames(player, mixedFrames);
      expect(guardedReplay.kind).toBe('send');
      if (guardedReplay.kind !== 'send') return;
      const replayJson = JSON.stringify(guardedReplay.frames);
      expect(replayJson).not.toContain(HIDDEN_MARKER);
      expect(guardedReplay.frames.chunks[0]?.kind).toBe('ReplayChunk');
      if (guardedReplay.frames.chunks[0]?.kind !== 'ReplayChunk') return;
      expect(guardedReplay.frames.chunks[0].events).toEqual([
        { type: 'public_alpha', payload: { headline: 'A' } },
        { type: 'public_beta', payload: { headline: 'B' } },
      ]);
      if (guardedReplay.frames.start.kind === 'ReplayStart') {
        expect(guardedReplay.frames.start.totalEvents).toBe(2);
      }
    });
  });

  describe('replay pagination', () => {
    it("keeps the caller's chunk boundaries when every event is rewritten", async () => {
      const player = await resolveViewer(PLAYER_ROW);
      const events = paginationEvents(5);
      const frames = streamReplay(MATCH_ID, events, 0, 2);
      expect(frames.chunks).toHaveLength(3);

      const guarded = MATCH_WIRE_PUBLICATION_BOUNDARY.guardReplayFrames(
        player,
        frames,
      );
      expect(guarded.kind).toBe('send');
      if (guarded.kind !== 'send') return;

      // The authority stamps `visibility` on everything it emits, so the
      // removal touches EVERY event and the bundle is always rebuilt.
      // The rebuild must not re-chunk: `streamReplay` paginates so a
      // long match does not push one megabyte payload, and concatenating
      // the pages would undo that for every replay in production.
      expect(guarded.frames.chunks).toHaveLength(frames.chunks.length);
      expect(
        guarded.frames.chunks.map((chunk) =>
          chunk.kind === 'ReplayChunk' ? chunk.events.length : -1,
        ),
      ).toEqual([2, 2, 1]);

      // CONTROL: the pages still carry every event, minus the field.
      const delivered = guarded.frames.chunks.flatMap((chunk) =>
        chunk.kind === 'ReplayChunk' ? chunk.events : [],
      );
      expect(delivered).toEqual(events.map(asPlayerHoldsIt));
      if (guarded.frames.start.kind === 'ReplayStart') {
        expect(guarded.frames.start.totalEvents).toBe(5);
        expect(guarded.frames.start.fromSeq).toBeUndefined();
      }
      if (guarded.frames.end.kind === 'ReplayEnd') {
        expect(guarded.frames.end.toSeq).toBeUndefined();
      }
    });

    it('returns the identical bundle for a GM when nothing needs removing', async () => {
      const gm = await resolveViewer(GM_ROW);
      const events = paginationEvents(5).map(
        ({ visibility: _visibility, ...kept }) => kept,
      );
      const frames = streamReplay(
        MATCH_ID,
        events as unknown as readonly IGameEvent[],
        0,
        2,
      );

      const guarded = MATCH_WIRE_PUBLICATION_BOUNDARY.guardReplayFrames(
        gm,
        frames,
      );
      expect(guarded.kind).toBe('send');
      if (guarded.kind !== 'send') return;
      expect(guarded.frames).toBe(frames);
    });

    it('rewrites player envelopes while keeping already-projected chunks by identity', async () => {
      const player = await resolveViewer(PLAYER_ROW);
      const events = paginationEvents(5).map(asPlayerHoldsIt);
      const frames = streamReplay(
        MATCH_ID,
        events as unknown as readonly IGameEvent[],
        0,
        2,
      );

      const guarded = MATCH_WIRE_PUBLICATION_BOUNDARY.guardReplayFrames(
        player,
        frames,
      );
      expect(guarded.kind).toBe('send');
      if (guarded.kind !== 'send') return;
      expect(guarded.frames).not.toBe(frames);
      expect(guarded.frames.chunks).toBe(frames.chunks);
      if (guarded.frames.start.kind === 'ReplayStart') {
        expect(guarded.frames.start.fromSeq).toBeUndefined();
        expect(guarded.frames.start.totalEvents).toBe(5);
      }
      if (guarded.frames.end.kind === 'ReplayEnd') {
        expect(guarded.frames.end.toSeq).toBeUndefined();
      }
    });
  });

  describe('sealed tactical declarations', () => {
    it('omits an opponent attack declaration while retaining immediate public phase publication', async () => {
      const opponent = await resolveViewer({
        ...PLAYER_ROW,
        principalId: 'user-opponent',
        participantId: 'participant-opponent',
      });
      const declaration = liveEvent('attack_declared', {
        attackerId: 'unit-alpha',
        targetId: 'unit-bravo',
        weapons: ['medium-laser'],
        toHitNumber: 7,
      });
      const publicPhase = liveEvent('phase_changed', {
        fromPhase: 'movement',
        toPhase: 'weapon_attack',
      });

      expect(
        MATCH_WIRE_PUBLICATION_BOUNDARY.guardLiveEvent(opponent, declaration),
      ).toEqual({ kind: 'omit' });
      expect(
        MATCH_WIRE_PUBLICATION_BOUNDARY.guardLiveEvent(opponent, publicPhase),
      ).toEqual({ kind: 'send', value: publicPhase });
    });

    it('releases an attack declaration to the opponent only after its committed attacks reveal', async () => {
      const opponent = await resolveViewer({
        ...PLAYER_ROW,
        principalId: 'user-opponent',
        participantId: 'participant-opponent',
      });
      const attack = {
        id: 'attack-sealed',
        gameId: MATCH_ID,
        sequence: 11,
        timestamp: '2026-08-30T00:00:00.000Z',
        type: GameEventType.AttackDeclared,
        turn: 3,
        phase: GamePhase.WeaponAttack,
        actorId: 'unit-alpha',
        payload: {
          attackerId: 'unit-alpha',
          targetId: 'unit-bravo',
          weapons: ['medium-laser'],
          toHitNumber: 7,
        },
      } as IGameEvent;
      const reveal = {
        id: 'attacks-revealed',
        gameId: MATCH_ID,
        sequence: 12,
        timestamp: '2026-08-30T00:00:00.000Z',
        type: GameEventType.AttacksRevealed,
        turn: 3,
        phase: GamePhase.WeaponAttack,
        payload: { unitIds: ['unit-alpha'], attackCount: 1 },
      } as IGameEvent;
      const context = createMatchWireSealedChoiceAudienceContext(
        [attack, reveal],
        { units: {} } as IGameState,
        reveal.sequence,
      );
      const message: IEventMessage = {
        kind: 'Event',
        matchId: MATCH_ID,
        ts: reveal.timestamp,
        event: attack,
      };

      const released = MATCH_WIRE_PUBLICATION_BOUNDARY.guardLiveEvent(
        opponent,
        message,
        context,
      );
      expect(released).toMatchObject({
        kind: 'send',
        value: { event: { id: attack.id, payload: attack.payload } },
      });
      expect(released).not.toHaveProperty('value.event.sequence');
    });
  });

  describe('projection failure', () => {
    it('returns a typed failure with no raw fallback or payload fragment', async () => {
      const boundary = throwingBoundary();
      const player = await resolveViewer(PLAYER_ROW);
      const message = liveEvent('boom_type', { leak: SECRET_FRAGMENT });
      const result = boundary.guardLiveEvent(player, message);
      expect(result.kind).toBe('failure');
      if (result.kind !== 'failure') return;
      expect(result.error).toBeInstanceOf(ViewerProjectionError);
      expect(result.error.code).toBe('projection-failed');
      expect(result.error.message).toBe(
        VIEWER_PROJECTION_MESSAGES.projectionFailed,
      );
      const encoded = JSON.stringify(result.error);
      expect(encoded).not.toContain(SECRET_FRAGMENT);
      expect(encoded).not.toContain('boom_type');
      expect(encoded).not.toContain('leak');
    });
  });

  describe('wire-format pin', () => {
    it('seals only tactical declarations at projectorVersion 2', () => {
      const types = listedMatchWireEventTypes();
      expect(types.length).toBe(Object.keys(MATCH_WIRE_V2_DECISIONS).length);
      expect(MATCH_WIRE_PROJECTOR_VERSION).toBe(2);
      for (const eventType of types) {
        expect(MATCH_WIRE_V2_DECISIONS[eventType].kind).toBe(
          MATCH_WIRE_SEALED_DECLARATION_TYPES.has(eventType) ||
            // Some unit orders are secret; the reveal lets the others through.
            eventType === GameEventType.UnitOrderGiven ||
            // What the rules refuse tells what the unit meant to do.
            eventType === GameEventType.MovementInvalid ||
            eventType === GameEventType.AttackInvalid ||
            // Where a reinforcement arrives is its side's secret until then.
            eventType === GameEventType.ArrivalHexChosen ||
            // So is where a unit in a tunnel comes up.
            eventType === GameEventType.TunnelExitChosen
            ? 'sealed-to-actor-until-revealed'
            : 'public',
        );
      }
    });
  });
});
