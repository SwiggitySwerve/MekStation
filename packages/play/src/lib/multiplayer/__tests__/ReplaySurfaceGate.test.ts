/**
 * Replay surface gate contract (replay-safety PR 19A).
 *
 * Pins: cold recovery's object-backed gate and the Replay Library's
 * byte-backed pipeline report the SAME identity septet for the same
 * history - stream, fixed root branch, range, schema-pipeline
 * fingerprint, projector id/version, state digest, audience-safe
 * digest (only the surface/source-format identities differ); an
 * unsupported stored event blocks the WHOLE history with typed
 * per-event evidence and yields no accepted events; and cold recovery
 * through `hydrateRecoverableSessionWithReport` throws the typed
 * corrupt error on a blocked gate (no partial baseline) while a
 * healthy CONTROL match in the same storage keeps recovering.
 */

import type { IGameEvent } from '@/types/gameplay';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import {
  hydrateRecoverableSessionWithReport,
  InteractiveSessionRecoveryCorruptError,
} from '@/engine/InteractiveSession.persistence';
import { digestReplayCheckpointState } from '@/lib/events/replay/ReplayCheckpointCompatibility';
import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import {
  gateReplaySurfaceHistory,
  type CheckedRecords,
} from '@/lib/events/replay/ReplaySurfaceGate';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';

const STREAM_ID = 'match-gate-probe';

const envelope = (
  sequence: number,
  type: string,
  payload: unknown,
  extra: Record<string, unknown> = {},
): IGameEvent =>
  ({
    id: `evt-${sequence}`,
    gameId: STREAM_ID,
    sequence,
    timestamp: '2026-08-21T00:00:00.000Z',
    type,
    turn: 1,
    phase: 'initiative',
    payload,
    ...extra,
  }) as unknown as IGameEvent;

const HISTORY: readonly IGameEvent[] = [
  envelope(0, 'game_started', { firstSide: 'player' }),
  envelope(1, 'turn_started', {}),
  envelope(2, 'trooper_killed', {
    unitId: 'elemental-squad',
    trooperIndex: 2,
    survivingTroopers: 4,
  }),
];

describe('replay surface gate', () => {
  it.each([
    [REPLAY_FIDELITY_READER_MAX_VERSION + 1, 'reload-required'],
    [4, 'invalid-payload'],
    [3, 'invalid-payload'],
    [0, 'invalid-payload'],
  ] as const)(
    'distinguishes unsupported from malformed GameCreated version %s across gate, library and recovery',
    async (version, reason) => {
      const created = envelope(0, 'game_created', {
        config: {
          mapRadius: 3,
          turnLimit: 1,
          victoryConditions: [],
          optionalRules: [],
        },
        units: [],
        replayFidelityVersion: version,
      });
      expect(buildMirrorSessionGated([created])).toMatchObject({
        kind: 'blocked',
        blockedEvents: [expect.objectContaining({ reason })],
      });
      const gated = gateReplaySurfaceHistory([created], {
        surfaceId: 'cold-recovery',
        streamId: STREAM_ID,
        formatId: 'match-log-idb',
        formatVersion: 2,
      });
      expect(gated).toMatchObject({
        kind: 'blocked',
        blockedEvents: [expect.objectContaining({ reason })],
      });
      const library = loadReplayLibraryNdjson(
        JSON.stringify(created),
        STREAM_ID,
      );
      expect(library).toMatchObject({
        kind: 'blocked',
        blockedLines: [expect.objectContaining({ reason })],
      });
      const recovered = hydrateRecoverableSessionWithReport(STREAM_ID, {
        getEventsForMatch: async () => [created],
      });
      if (reason === 'reload-required')
        await expect(recovered).rejects.toMatchObject({
          name: 'ReplayFidelityVersionError',
          code: 'reload-required',
        });
      else
        await expect(recovered).rejects.toBeInstanceOf(
          InteractiveSessionRecoveryCorruptError,
        );
    },
  );

  it('cold recovery and Replay Library report the same identity septet', () => {
    const gated = gateReplaySurfaceHistory(HISTORY, {
      surfaceId: 'cold-recovery',
      streamId: STREAM_ID,
      formatId: 'match-log-idb',
      formatVersion: 2,
    });
    expect(gated.kind).toBe('accepted');

    const ndjson = HISTORY.map((event) => JSON.stringify(event)).join('\n');
    const library = loadReplayLibraryNdjson(ndjson, STREAM_ID);
    expect(library.kind).toBe('loaded');

    if (gated.kind === 'accepted' && library.kind === 'loaded') {
      const shared = (report: typeof gated.report) => ({
        streamId: report.streamId,
        branchId: report.branchId,
        range: report.range,
        schemaPipelineFingerprint: report.schemaPipelineFingerprint,
        projectorId: report.projectorId,
        projectorVersion: report.projectorVersion,
        stateDigest: report.stateDigest,
        audienceSafeDigest: report.audienceSafeDigest,
      });
      expect(shared(gated.report)).toEqual(shared(library.report));
      // The surfaces still identify themselves and their source formats.
      expect(gated.report.surfaceId).toBe('cold-recovery');
      expect(gated.report.formatId).toBe('match-log-idb');
      expect(library.report.surfaceId).toBe('replay-library');
      expect(library.report.formatId).toBe('simulation-report-jsonl');
      expect(gated.report.range).toEqual({
        firstSequence: 0,
        lastSequence: 2,
        eventCount: 3,
      });
    }
  });

  it('reports the digest of the events it returns, on both surfaces', () => {
    const history = HISTORY.map((event) => ({ ...event, note: 'é"\n', z: -0 }));
    const gated = gateReplaySurfaceHistory(history, {
      surfaceId: 'cold-recovery',
      streamId: STREAM_ID,
      formatId: 'match-log-idb',
      formatVersion: 2,
    });
    const library = loadReplayLibraryNdjson(
      history.map((event) => JSON.stringify(event)).join('\n'),
      STREAM_ID,
    );
    if (gated.kind !== 'accepted' || library.kind !== 'loaded')
      throw new Error('expected both surfaces to accept the history');
    const digest = digestReplayCheckpointState(gated.events);
    expect(gated.report.stateDigest).toBe(digest);
    expect(library.report.stateDigest).toBe(digest);
  });

  // JSON.parse keeps "__proto__" as an own key; copying it by assignment sets
  // the prototype, where a schema would still read the fields it needs.
  it('refuses a payload that hides its fields behind a __proto__ key', () => {
    const line = JSON.stringify(
      envelope(3, 'unit_destroyed', {
        aiDraws: 1,
        diceDraws: 0,
        localBatchSize: 1,
        hidden: { unitId: 'elemental-squad', cause: 'damage' },
      }),
    ).replace('"hidden"', '"__proto__"');
    const gated = gateReplaySurfaceHistory(
      [...HISTORY, JSON.parse(line) as IGameEvent],
      {
        surfaceId: 'cold-recovery',
        streamId: STREAM_ID,
        formatId: 'match-log-idb',
        formatVersion: 2,
      },
    );
    const library = loadReplayLibraryNdjson(
      [...HISTORY.map((event) => JSON.stringify(event)), line].join('\n'),
      STREAM_ID,
    );
    expect(gated.kind).toBe('blocked');
    expect(library.kind).toBe('blocked');
  });

  it('stored records carrying undefined-valued keys gate via their JSON image', () => {
    // Live/structured-clone event objects may hold keys whose value is
    // undefined; the JSON image (what every byte-backed serialization
    // stores) is what gets bound.
    const withUndefined = {
      ...envelope(3, 'facing_changed', {
        unitId: 'atlas-as7-d',
        facing: 0,
        secondaryFacing: undefined,
        torsoTwist: undefined,
      }),
      side: undefined,
    };
    const gated = gateReplaySurfaceHistory([...HISTORY, withUndefined], {
      surfaceId: 'cold-recovery',
      streamId: STREAM_ID,
      formatId: 'match-log-idb',
      formatVersion: 2,
    });
    expect(gated.kind).toBe('accepted');
    if (gated.kind === 'accepted')
      expect(gated.report.range.eventCount).toBe(4);
  });

  it('non-finite stored numbers image to the PR-18 stored forms and gate cleanly', () => {
    const autoShutdown = envelope(3, 'shutdown_check', {
      unitId: 'atlas-as7-d',
      heatLevel: 35,
      targetNumber: Infinity,
      roll: 0,
      shutdownOccurred: true,
    });
    const gated = gateReplaySurfaceHistory([...HISTORY, autoShutdown], {
      surfaceId: 'cold-recovery',
      streamId: STREAM_ID,
      formatId: 'match-log-idb',
      formatVersion: 2,
    });
    expect(gated.kind).toBe('accepted');
    if (gated.kind === 'accepted') {
      const imaged = gated.events[3] as unknown as {
        payload: { targetNumber: unknown };
      };
      expect(imaged.payload.targetNumber).toBeNull();
    }
  });

  it('an unsupported stored event blocks the whole history with typed evidence', () => {
    const gated = gateReplaySurfaceHistory(
      [
        HISTORY[0],
        envelope(1, 'warp_drive_engaged', {}),
        envelope(2, 'shutdown_check', {
          unitId: 'atlas-as7-d',
          heatLevel: 'hot',
          targetNumber: 4,
          roll: 7,
          shutdownOccurred: false,
        }),
      ],
      {
        surfaceId: 'cold-recovery',
        streamId: STREAM_ID,
        formatId: 'match-log-idb',
        formatVersion: 2,
      },
    );
    expect(gated.kind).toBe('blocked');
    if (gated.kind === 'blocked') {
      expect(gated.blockedEvents).toEqual([
        expect.objectContaining({
          sequence: 1,
          reason: 'unsupported-event-type',
          eventType: 'warp_drive_engaged',
        }),
        expect.objectContaining({
          sequence: 2,
          reason: 'invalid-payload',
          eventType: 'shutdown_check',
        }),
      ]);
      expect('events' in gated).toBe(false);
    }
  });

  it('checks a kept record again below another opening', () => {
    // A melee blow of an old battle is read only when its unit is a vehicle.
    const openingOf = (unit: object) =>
      envelope(0, 'game_created', {
        config: {
          mapRadius: 8,
          turnLimit: 0,
          victoryConditions: ['destruction'],
          optionalRules: [],
        },
        units: [
          {
            id: 'tank',
            name: 'Tank',
            side: 'player',
            unitRef: 'tank',
            pilotRef: 'pilot-1',
            gunnery: 4,
            piloting: 5,
            ...unit,
          },
        ],
      });
    const blow = envelope(1, 'damage_applied', {
      unitId: 'tank',
      location: 'left_leg',
      damage: 8,
      locationDestroyed: false,
    });
    const checked: CheckedRecords = new WeakMap();
    const gate = (opening: IGameEvent) =>
      gateReplaySurfaceHistory([opening, blow], {
        surfaceId: 'live-catch-up',
        streamId: STREAM_ID,
        formatId: 'match-broadcast',
        formatVersion: 1,
        checked,
      });

    const vehicleInit = {
      motionType: 'Tracked',
      originalCruiseMP: 4,
      armor: {},
      structure: {},
    };
    expect(gate(openingOf({ vehicleInit }))).toMatchObject({
      kind: 'accepted',
    });
    expect(gate(openingOf({}))).toMatchObject({
      kind: 'blocked',
      blockedEvents: [{ sequence: 1, reason: 'invalid-payload' }],
    });
  });

  it('an unknown source format is refused, never assumed baseline v1', () => {
    const gated = gateReplaySurfaceHistory(HISTORY, {
      surfaceId: 'cold-recovery',
      streamId: STREAM_ID,
      formatId: 'mystery-format',
      formatVersion: 1,
    });
    expect(gated.kind).toBe('blocked');
    if (gated.kind === 'blocked')
      expect(
        gated.blockedEvents.every(
          (blocked) => blocked.reason === 'unknown-source-format',
        ),
      ).toBe(true);
  });

  it('blocked cold recovery hydrates nothing while a healthy control match recovers', async () => {
    const gameCreated = envelope(0, 'game_created', {
      config: {
        mapRadius: 8,
        turnLimit: 0,
        victoryConditions: ['destruction'],
        optionalRules: [],
      },
      units: [
        {
          id: 'player-1',
          name: 'Atlas',
          side: 'player',
          unitRef: 'atlas-as7-d',
          pilotRef: 'pilot-1',
          gunnery: 4,
          piloting: 5,
        },
      ],
    });
    const corruptTail = envelope(1, 'warp_drive_engaged', {});
    const healthyTail = envelope(1, 'turn_started', {});

    const storage = {
      getEventsForMatch: jest.fn(async (matchId: string) =>
        matchId === 'corrupt-match'
          ? [gameCreated, corruptTail]
          : [gameCreated, healthyTail],
      ),
    };

    let corrupt: InteractiveSessionRecoveryCorruptError | null = null;
    try {
      await hydrateRecoverableSessionWithReport('corrupt-match', storage);
    } catch (error) {
      if (error instanceof InteractiveSessionRecoveryCorruptError)
        corrupt = error;
      else throw error;
    }
    expect(corrupt).not.toBeNull();
    expect(
      String((corrupt?.originalError as Error | undefined)?.message),
    ).toContain('unsupported-event-type');
    expect(corrupt?.blockedEvents).toEqual([
      expect.objectContaining({
        sequence: 1,
        reason: 'unsupported-event-type',
        eventType: 'warp_drive_engaged',
      }),
    ]);

    // The healthy control match recovers through the same gate.
    const recovered = await hydrateRecoverableSessionWithReport(
      'healthy-match',
      storage,
    );
    expect(recovered.session.events).toHaveLength(2);
    expect(recovered.report.surfaceId).toBe('cold-recovery');
    expect(recovered.report.range.eventCount).toBe(2);
  });
});
