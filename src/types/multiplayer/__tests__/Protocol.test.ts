/**
 * Protocol envelope schema tests.
 *
 * Asserts that:
 *   - well-formed envelopes parse cleanly through the discriminated
 *     unions
 *   - representative malformed envelopes are rejected
 *   - shared `kind` / `matchId` / `ts` invariants hold across every
 *     variant
 */

import {
  assertKnownCampaignSyncFrameKind,
  CampaignDecisionSchema,
  CampaignHostIntentSchema,
  CampaignJoinSchema,
  CampaignParticipationSchema,
  CampaignProposalSchema,
  CampaignAppliedViewSchema,
  CampaignApplicationAckSchema,
  CampaignApplicationClientMessageSchema,
  CampaignApplicationServerMessageSchema,
  ClientMessageSchema,
  ErrorMessageSchema,
  IntentSchema,
  LobbyUpdatedSchema,
  intentHasForbiddenDiceField,
  ServerMessageSchema,
  SessionJoinSchema,
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  RECONNECT_MAX_MS,
  isCampaignClientMessage,
  nowIso,
} from '../Protocol';

describe('P2CD application receipt protocol', () => {
  const appliedView = {
    viewId: 'opaque-view',
    receiptId: 'opaque-receipt',
    previousReceiptId: null,
  };
  const ack = {
    kind: 'CampaignAck',
    matchId: 'm1',
    ts: '2026-10-16T00:00:00.000Z',
    playerId: 'p1',
    campaignId: 'c1',
    appliedView,
  };
  const event = {
    type: 'CampaignSnapshotPublished',
    campaignId: 'c1',
    sequence: -1,
    ts: ack.ts,
    authorPlayerId: 'p1',
    scope: 'campaign',
    payload: {},
  };
  const snapshot = {
    kind: 'CampaignSnapshot',
    matchId: 'm1',
    ts: ack.ts,
    event,
    appliedView,
    hydrationFacts: [],
  };

  it('round-trips opaque receipts in both campaign directions without widening legacy unions', () => {
    expect(CampaignAppliedViewSchema.parse(appliedView)).toEqual(appliedView);
    expect(CampaignApplicationAckSchema.parse(ack)).toEqual(ack);
    expect(CampaignApplicationClientMessageSchema.parse(ack)).toEqual(ack);
    expect(CampaignApplicationServerMessageSchema.parse(ack)).toEqual(ack);
    expect(ClientMessageSchema.safeParse(ack).success).toBe(false);
    expect(ServerMessageSchema.safeParse(ack).success).toBe(false);
  });

  it.each([
    null,
    {},
    { ...appliedView, receiptId: 1 },
    { ...appliedView, previousReceiptId: '' },
    { ...appliedView, journalRevision: 2 },
  ])('rejects malformed present metadata: %j', (value) => {
    expect(CampaignAppliedViewSchema.safeParse(value).success).toBe(false);
    expect(
      CampaignApplicationServerMessageSchema.safeParse({
        ...snapshot,
        appliedView: value,
      }).success,
    ).toBe(false);
    expect(
      ServerMessageSchema.safeParse({ ...snapshot, appliedView: value })
        .success,
    ).toBe(false);
  });

  it('requires explicit hydration, same-campaign ordered launch adjuncts and real discriminants', () => {
    const fact = { ...event, type: 'CampaignMissionLaunched', sequence: 2 };
    expect(CampaignApplicationServerMessageSchema.parse(snapshot)).toEqual(
      snapshot,
    );
    expect(
      CampaignApplicationServerMessageSchema.parse({
        ...snapshot,
        hydrationFacts: [fact],
      }),
    ).toEqual({ ...snapshot, hydrationFacts: [fact] });
    for (const frame of [
      { ...snapshot, hydrationFacts: undefined },
      { ...snapshot, event: { ...event, type: 'CampaignDayAdvanced' } },
      { ...snapshot, hydrationFacts: [{ ...fact, campaignId: 'foreign' }] },
      { ...snapshot, hydrationFacts: [fact, fact] },
      { ...snapshot, hydrationFacts: [event] },
      { ...snapshot, kind: 'CampaignEvent' },
    ])
      expect(
        CampaignApplicationServerMessageSchema.safeParse(frame).success,
      ).toBe(false);
    const { appliedView: _view, hydrationFacts: _facts, ...legacy } = snapshot;
    expect(ServerMessageSchema.parse(legacy)).toEqual(legacy);
  });

  it('refuses mixed receipt/revision ACKs instead of downgrading them', () => {
    for (const schema of [
      CampaignApplicationAckSchema,
      CampaignApplicationClientMessageSchema,
      CampaignApplicationServerMessageSchema,
      ClientMessageSchema,
    ]) {
      expect(schema.safeParse({ ...ack, revision: 5 }).success).toBe(false);
    }
    expect(
      ClientMessageSchema.parse({
        kind: 'CampaignAck',
        matchId: 'm1',
        ts: ack.ts,
        playerId: 'p1',
        campaignId: 'c1',
        revision: 5,
      }),
    ).toHaveProperty('revision', 5);
  });

  it('preserves legacy unknown-field stripping without stripping receipt intent', () => {
    const legacy = {
      kind: 'CampaignAck',
      matchId: 'm1',
      ts: ack.ts,
      playerId: 'p1',
      campaignId: 'c1',
      revision: 5,
    };
    expect(
      ClientMessageSchema.parse({ ...legacy, oldExtension: true }),
    ).toEqual(legacy);
    expect(
      ClientMessageSchema.safeParse({ ...legacy, appliedView: null }).success,
    ).toBe(false);
  });
});

describe('Protocol envelope schemas', () => {
  it('U4 preserves optional lobby correlation and accepts legacy frames', () => {
    const legacy = {
      kind: 'LobbyUpdated',
      matchId: 'm1',
      ts: nowIso(),
      seats: [],
      status: 'lobby',
      hostPlayerId: 'p1',
    };
    const correlated = { ...legacy, intentId: 'ready-origin' };
    expect(ServerMessageSchema.parse(correlated)).toEqual(correlated);
    expect(ServerMessageSchema.parse(legacy)).toEqual(legacy);
    expect(
      LobbyUpdatedSchema.omit({ intentId: true }).parse(correlated),
    ).toEqual(legacy);
    expect(
      LobbyUpdatedSchema.safeParse({ ...legacy, intentId: '' }).success,
    ).toBe(false);
  });

  describe('SessionJoin', () => {
    it('accepts a minimal valid envelope', () => {
      const env = {
        kind: 'SessionJoin' as const,
        matchId: 'match-1',
        ts: nowIso(),
        playerId: 'p1',
        token: 'tok',
      };
      expect(SessionJoinSchema.safeParse(env).success).toBe(true);
      expect(ClientMessageSchema.safeParse(env).success).toBe(true);
    });

    it('accepts an envelope with optional lastSeq for reconnect', () => {
      const env = {
        kind: 'SessionJoin' as const,
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        token: 't',
        lastSeq: 12,
      };
      expect(SessionJoinSchema.safeParse(env).success).toBe(true);
    });

    it('rejects empty matchId', () => {
      const env = {
        kind: 'SessionJoin',
        matchId: '',
        ts: nowIso(),
        playerId: 'p',
        token: 't',
      };
      expect(SessionJoinSchema.safeParse(env).success).toBe(false);
    });

    it('rejects negative lastSeq', () => {
      const env = {
        kind: 'SessionJoin',
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        token: 't',
        lastSeq: -1,
      };
      expect(SessionJoinSchema.safeParse(env).success).toBe(false);
    });
  });

  describe('Intent', () => {
    it('parses a Move intent', () => {
      const env = {
        kind: 'Intent' as const,
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: {
          kind: 'Move' as const,
          unitId: 'u1',
          to: { q: 1, r: -1 },
          facing: 0,
          movementType: 'walk',
        },
      };
      const parsed = IntentSchema.parse(env);
      expect(parsed.intent).toEqual(env.intent);
      expect('hullDownEntryAttempt' in parsed.intent).toBe(false);
    });

    it('parses a Move intent with optional boolean hullDownEntryAttempt and strips forged state keys', () => {
      for (const hullDownEntryAttempt of [true, false] as const) {
        const env = {
          kind: 'Intent' as const,
          matchId: 'm',
          ts: nowIso(),
          playerId: 'p',
          intent: {
            kind: 'Move' as const,
            unitId: 'u1',
            to: { q: 2, r: 0 },
            facing: 4,
            movementType: 'walk',
            hullDownEntryAttempt,
            hullDown: true,
            mpCost: 0,
          },
        };
        const parsed = ClientMessageSchema.parse(env);
        expect(parsed.kind).toBe('Intent');
        if (parsed.kind !== 'Intent') throw new Error('Expected Intent');
        expect(parsed.intent).toEqual({
          kind: 'Move',
          unitId: 'u1',
          to: { q: 2, r: 0 },
          facing: 4,
          movementType: 'walk',
          hullDownEntryAttempt,
        });
        expect('hullDown' in parsed.intent).toBe(false);
        expect('mpCost' in parsed.intent).toBe(false);
      }
    });

    it.each(['true', 'false', 1, 0, null, {}, []])(
      'rejects Move with non-boolean hullDownEntryAttempt: %j',
      (invalidFlag) => {
        const env = {
          kind: 'Intent',
          matchId: 'm',
          ts: nowIso(),
          playerId: 'p',
          intent: {
            kind: 'Move',
            unitId: 'u1',
            to: { q: 2, r: 0 },
            facing: 4,
            movementType: 'walk',
            hullDownEntryAttempt: invalidFlag,
          },
        };
        expect(IntentSchema.safeParse(env).success).toBe(false);
        expect(ClientMessageSchema.safeParse(env).success).toBe(false);
      },
    );

    it('parses an Attack intent', () => {
      const env = {
        kind: 'Intent' as const,
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: {
          kind: 'Attack' as const,
          attackerId: 'u1',
          targetId: 'u2',
          weaponIds: ['w1', 'w2'],
        },
      };
      expect(IntentSchema.safeParse(env).success).toBe(true);
    });

    it('parses a Stand intent', () => {
      const env = {
        kind: 'Intent' as const,
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: { kind: 'Stand' as const, unitId: 'u1' },
      };
      expect(IntentSchema.safeParse(env).success).toBe(true);
    });

    it('parses a GoProne intent', () => {
      const env = {
        kind: 'Intent' as const,
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: { kind: 'GoProne' as const, unitId: 'u1' },
      };
      expect(IntentSchema.safeParse(env).success).toBe(true);
    });

    it('parses an ActivateMovementEnhancement intent', () => {
      const env = {
        kind: 'Intent' as const,
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: {
          kind: 'ActivateMovementEnhancement' as const,
          unitId: 'u1',
          enhancement: 'MASC' as const,
        },
      };
      expect(IntentSchema.safeParse(env).success).toBe(true);
    });

    it('parses a TorsoTwist intent', () => {
      const env = {
        kind: 'Intent' as const,
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: {
          kind: 'TorsoTwist' as const,
          unitId: 'u1',
          secondaryFacing: 1,
        },
      };
      expect(IntentSchema.safeParse(env).success).toBe(true);
    });

    it('parses a Physical intent', () => {
      const env = {
        kind: 'Intent' as const,
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: {
          kind: 'Physical' as const,
          attackerId: 'u1',
          targetId: 'u2',
          attackType: 'lance',
        },
      };
      expect(IntentSchema.safeParse(env).success).toBe(true);
    });

    it('parses source-backed runtime Physical intents', () => {
      for (const attackType of [
        'break-grapple',
        'brush-off',
        'flail',
        'grapple',
        'thrash',
        'wrecking-ball',
      ]) {
        const env = {
          kind: 'Intent' as const,
          matchId: 'm',
          ts: nowIso(),
          playerId: 'p',
          intent: {
            kind: 'Physical' as const,
            attackerId: 'u1',
            targetId: 'u2',
            attackType,
          },
        };
        expect(IntentSchema.safeParse(env).success).toBe(true);
      }
    });

    it('parses an AdvancePhase intent', () => {
      const env = {
        kind: 'Intent' as const,
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: { kind: 'AdvancePhase' as const },
      };
      expect(IntentSchema.safeParse(env).success).toBe(true);
    });

    it('strips a smuggled roll key so the schema cannot see it', () => {
      // Documents why the socket door must read the raw envelope.
      const envelope = {
        kind: 'Intent' as const,
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: { kind: 'AdvancePhase' as const, roll: 6 },
      };
      const parsed = IntentSchema.parse(envelope);
      expect('roll' in parsed.intent).toBe(false);
      expect(
        intentHasForbiddenDiceField({ kind: 'AdvancePhase', roll: 6 }),
      ).toBe(true);
      expect(intentHasForbiddenDiceField({ kind: 'AdvancePhase' })).toBe(false);
    });

    it('parses a Concede intent', () => {
      const env = {
        kind: 'Intent' as const,
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: { kind: 'Concede' as const, side: 'player' },
      };
      expect(IntentSchema.safeParse(env).success).toBe(true);
    });

    it('parses an Eject intent', () => {
      const env = {
        kind: 'Intent' as const,
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: { kind: 'Eject' as const, unitId: 'u1' },
      };
      expect(IntentSchema.safeParse(env).success).toBe(true);
    });

    it('rejects Attack with empty weaponIds', () => {
      const env = {
        kind: 'Intent',
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: {
          kind: 'Attack',
          attackerId: 'u1',
          targetId: 'u2',
          weaponIds: [],
        },
      };
      expect(IntentSchema.safeParse(env).success).toBe(false);
    });

    it('rejects Physical with an unsupported attack type', () => {
      const env = {
        kind: 'Intent',
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: {
          kind: 'Physical',
          attackerId: 'u1',
          targetId: 'u2',
          attackType: 'talons',
        },
      };
      expect(IntentSchema.safeParse(env).success).toBe(false);
    });

    it('rejects Eject with empty unitId', () => {
      const env = {
        kind: 'Intent',
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: { kind: 'Eject', unitId: '' },
      };
      expect(IntentSchema.safeParse(env).success).toBe(false);
    });

    it('rejects Stand with empty unitId', () => {
      const env = {
        kind: 'Intent',
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: { kind: 'Stand', unitId: '' },
      };
      expect(IntentSchema.safeParse(env).success).toBe(false);
    });

    it('rejects GoProne with empty unitId', () => {
      const env = {
        kind: 'Intent',
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: { kind: 'GoProne', unitId: '' },
      };
      expect(IntentSchema.safeParse(env).success).toBe(false);
    });

    it('rejects ActivateMovementEnhancement with an unsupported enhancement', () => {
      const env = {
        kind: 'Intent',
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: {
          kind: 'ActivateMovementEnhancement',
          unitId: 'u1',
          enhancement: 'TSM',
        },
      };
      expect(IntentSchema.safeParse(env).success).toBe(false);
    });

    it('rejects TorsoTwist with out-of-range secondary facing', () => {
      const env = {
        kind: 'Intent',
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: {
          kind: 'TorsoTwist',
          unitId: 'u1',
          secondaryFacing: 6,
        },
      };
      expect(IntentSchema.safeParse(env).success).toBe(false);
    });

    it('rejects Move with out-of-range facing', () => {
      const env = {
        kind: 'Intent',
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: {
          kind: 'Move',
          unitId: 'u1',
          to: { q: 0, r: 0 },
          facing: 9,
          movementType: 'walk',
        },
      };
      expect(IntentSchema.safeParse(env).success).toBe(false);
    });

    it('rejects unknown intent kind', () => {
      const env = {
        kind: 'Intent',
        matchId: 'm',
        ts: nowIso(),
        playerId: 'p',
        intent: { kind: 'TimeTravel' },
      };
      expect(IntentSchema.safeParse(env).success).toBe(false);
    });
  });

  describe('Campaign sync frames', () => {
    // 2.3.61: the baseline stamps the revision the saved row includes. The
    // envelope leaves the payload to its readers, so a baseline parses with
    // the field and without it (an older server, a stored checkpoint).
    it.each([{ savedThrough: 2 }, {}])(
      'parses a baseline snapshot frame with payload %j',
      (stamp) => {
        const frame = {
          kind: 'CampaignSnapshot' as const,
          matchId: 'match-campaign',
          ts: nowIso(),
          event: {
            type: 'CampaignSnapshotPublished',
            campaignId: 'campaign-1',
            sequence: -1,
            ts: nowIso(),
            authorPlayerId: 'pid_host',
            scope: 'campaign',
            payload: {
              state: {},
              matchId: 'match-campaign',
              revision: 3,
              ...stamp,
            },
          },
        };
        expect(ServerMessageSchema.parse(frame)).toEqual(frame);
      },
    );

    it('parses client campaign-sync frames through the shared envelope', () => {
      const frames = [
        {
          kind: 'CampaignJoin' as const,
          matchId: 'match-campaign',
          ts: nowIso(),
          playerId: 'pid_guest',
          role: 'guest' as const,
          roomCode: 'ABC234',
          lastSeq: 0,
        },
        {
          kind: 'CampaignProposal' as const,
          matchId: 'match-campaign',
          ts: nowIso(),
          playerId: 'pid_guest',
          proposal: { proposalId: 'proposal-1' },
        },
        {
          kind: 'CampaignDecision' as const,
          matchId: 'match-campaign',
          ts: nowIso(),
          playerId: 'pid_host',
          proposalId: 'proposal-1',
          decision: 'approve' as const,
        },
        {
          kind: 'CampaignHostIntent' as const,
          matchId: 'match-campaign',
          ts: nowIso(),
          playerId: 'pid_host',
          intent: {
            kind: 'AdvanceDay' as const,
            campaignId: 'campaign-1',
            intentId: 'intent-advance-day-1',
            payload: { days: 1 },
          },
        },
        {
          kind: 'CampaignParticipation' as const,
          matchId: 'match-campaign',
          ts: nowIso(),
          playerId: 'pid_guest',
          participation: {
            missionId: 'mission-1',
            forceId: 'force-guest',
            choice: 'deploy' as const,
          },
        },
      ];

      expect(CampaignJoinSchema.safeParse(frames[0]).success).toBe(true);
      expect(CampaignProposalSchema.safeParse(frames[1]).success).toBe(true);
      expect(CampaignDecisionSchema.safeParse(frames[2]).success).toBe(true);
      expect(CampaignHostIntentSchema.safeParse(frames[3]).success).toBe(true);
      expect(CampaignParticipationSchema.safeParse(frames[4]).success).toBe(
        true,
      );
      expect(
        CampaignParticipationSchema.safeParse({
          kind: 'CampaignParticipation' as const,
          matchId: 'match-campaign',
          ts: nowIso(),
          playerId: 'pid_guest',
          participation: {
            missionId: 'mission-1',
            forceId: 'force-guest',
            choice: 'deploy' as const,
            playerId: 'forged',
            role: 'host',
            force: { id: 'force-guest' },
          },
        }).success,
      ).toBe(false);
      for (const frame of frames) {
        expect(ClientMessageSchema.safeParse(frame).success).toBe(true);
      }
    });

    it('parses CampaignGrantJoin beside the room-code CampaignJoin frame', () => {
      const env = {
        kind: 'CampaignGrantJoin' as const,
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId: 'pid_replica',
        campaignId: 'campaign-1',
        grantId: 'a'.repeat(32),
        token: { opaque: true },
        cursor: null,
      };
      expect(ClientMessageSchema.safeParse(env).success).toBe(true);
    });

    it('routes a protocol heartbeat through the campaign channel', () => {
      const parsed = ClientMessageSchema.parse({
        kind: 'Heartbeat',
        matchId: 'match-campaign',
        ts: nowIso(),
      });

      expect(isCampaignClientMessage(parsed)).toBe(true);
    });

    it('throws loudly for an unknown campaign-sync frame kind', () => {
      expect(() =>
        assertKnownCampaignSyncFrameKind('CampaignTimeTravel'),
      ).toThrow(/Unknown campaign-sync frame kind/);
    });
  });

  describe('Server-side messages', () => {
    it('parses ReplayStart, Chunk, End, Event, Heartbeat, Error, Close', () => {
      const variants = [
        {
          kind: 'ReplayStart' as const,
          matchId: 'm',
          ts: nowIso(),
          fromSeq: 0,
          totalEvents: 3,
        },
        {
          kind: 'ReplayStart' as const,
          matchId: 'm',
          ts: nowIso(),
          fromDeliverySequence: 0,
          totalEvents: 3,
        },
        {
          kind: 'ReplayChunk' as const,
          matchId: 'm',
          ts: nowIso(),
          events: [{}],
        },
        {
          kind: 'ReplayEnd' as const,
          matchId: 'm',
          ts: nowIso(),
          toSeq: 3,
        },
        {
          kind: 'ReplayEnd' as const,
          matchId: 'm',
          ts: nowIso(),
          toDeliverySequence: 3,
        },
        {
          kind: 'Event' as const,
          matchId: 'm',
          ts: nowIso(),
          event: { foo: 'bar' },
        },
        { kind: 'Heartbeat' as const, matchId: 'm', ts: nowIso() },
        {
          kind: 'Error' as const,
          matchId: 'm',
          ts: nowIso(),
          code: 'INVALID_INTENT' as const,
          reason: 'no',
        },
        {
          kind: 'Close' as const,
          matchId: 'm',
          ts: nowIso(),
          code: 'STORE_FAILURE' as const,
          reason: 'oops',
        },
        {
          kind: 'CampaignSnapshot' as const,
          matchId: 'm',
          ts: nowIso(),
          event: {
            type: 'CampaignSnapshotPublished',
            sequence: -1,
            campaignId: 'c',
            ts: nowIso(),
            authorPlayerId: 'host',
            scope: 'campaign',
            payload: {},
          },
        },
        {
          kind: 'CampaignEvent' as const,
          matchId: 'm',
          ts: nowIso(),
          event: {
            type: 'FundsChanged',
            sequence: 0,
            campaignId: 'c',
            ts: nowIso(),
            authorPlayerId: 'host',
            scope: 'campaign',
            payload: {},
          },
        },
        {
          kind: 'CampaignProposal' as const,
          matchId: 'm',
          ts: nowIso(),
          proposal: { proposalId: 'proposal-1' },
        },
        {
          kind: 'CampaignDecision' as const,
          matchId: 'm',
          ts: nowIso(),
          proposalId: 'proposal-1',
          result: { status: 'committed' },
        },
        {
          kind: 'CampaignParticipation' as const,
          matchId: 'm',
          ts: nowIso(),
          playerId: 'pid_guest',
          role: 'guest' as const,
          participation: {
            missionId: 'mission-1',
            forceId: 'force-guest',
            choice: 'deploy' as const,
          },
        },
      ];
      for (const v of variants) {
        const r = ServerMessageSchema.safeParse(v);
        expect(r.success).toBe(true);
      }
    });

    it('ReplayStart carries the replace-stream marker and refuses any other value', () => {
      const start = {
        kind: 'ReplayStart' as const,
        matchId: 'm',
        ts: nowIso(),
        fromDeliverySequence: 0,
        totalEvents: 2,
      };
      const marked = ServerMessageSchema.safeParse({
        ...start,
        replacesStream: true,
      });
      expect(marked.success).toBe(true);
      expect(marked.success && marked.data).toMatchObject({
        replacesStream: true,
      });
      expect(
        ServerMessageSchema.safeParse({ ...start, replacesStream: false })
          .success,
      ).toBe(false);
    });

    it.each(['peer-pending', 'gm-absent', 'opponent-fault'] as const)(
      'MatchPaused carries the %s reason',
      (reason) => {
        const parsed = ServerMessageSchema.safeParse({
          kind: 'MatchPaused',
          matchId: 'm',
          ts: nowIso(),
          reason,
          pendingSlots: [],
        });
        expect(parsed.success && parsed.data).toMatchObject({ reason });
      },
    );

    it('MatchPaused refuses an unknown or missing reason', () => {
      const paused = {
        kind: 'MatchPaused' as const,
        matchId: 'm',
        ts: nowIso(),
        pendingSlots: ['bravo-1'],
      };
      expect(ServerMessageSchema.safeParse(paused).success).toBe(false);
      expect(
        ServerMessageSchema.safeParse({ ...paused, reason: 'gm-away' }).success,
      ).toBe(false);
    });

    it('rejects Error with unknown code', () => {
      const env = {
        kind: 'Error',
        matchId: 'm',
        ts: nowIso(),
        code: 'NOPE',
      };
      expect(ErrorMessageSchema.safeParse(env).success).toBe(false);
    });
  });

  describe('Constants', () => {
    it('exposes heartbeat + reconnect tunables', () => {
      expect(HEARTBEAT_INTERVAL_MS).toBe(20_000);
      expect(HEARTBEAT_TIMEOUT_MS).toBe(60_000);
      expect(RECONNECT_MAX_MS).toBe(30_000);
    });
  });
});
