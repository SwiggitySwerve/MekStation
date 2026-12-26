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
  ClientMessageSchema,
  ErrorMessageSchema,
  IntentSchema,
  LobbyUpdatedSchema,
  intentHasForbiddenDiceField,
  ServerMessageSchema,
  SessionJoinSchema,
  isCampaignClientMessage,
  nowIso,
} from '../Protocol';

describe('campaign revision ACK', () => {
  const legacy = {
    kind: 'CampaignAck',
    matchId: 'm1',
    ts: '2026-10-16T00:00:00.000Z',
    playerId: 'p1',
    campaignId: 'c1',
    revision: 5,
  };

  it('strips unknown fields but refuses an ACK naming an applied view', () => {
    expect(
      ClientMessageSchema.parse({ ...legacy, oldExtension: true }),
    ).toEqual(legacy);
    const { revision: _revision, ...unnumbered } = legacy;
    const appliedView = {
      viewId: 'v',
      receiptId: 'r',
      previousReceiptId: null,
    };
    for (const frame of [
      { ...unnumbered, appliedView },
      { ...legacy, appliedView },
      { ...legacy, appliedView: null },
    ]) {
      expect(ClientMessageSchema.safeParse(frame).success).toBe(false);
    }
  });

  it('is not a server frame', () => {
    expect(ServerMessageSchema.safeParse(legacy).success).toBe(false);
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
      // A heartbeat runs on the campaign channel but is no campaign frame.
      expect(() => assertKnownCampaignSyncFrameKind('Heartbeat')).toThrow(
        /Unknown campaign-sync frame kind/,
      );
    });

    it('keeps a battle message off the campaign channel', () => {
      const parsed = ClientMessageSchema.parse({
        kind: 'SessionJoin',
        matchId: 'match-campaign',
        ts: nowIso(),
        playerId: 'pid_guest',
        token: 'opaque',
      });

      expect(isCampaignClientMessage(parsed)).toBe(false);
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
});
