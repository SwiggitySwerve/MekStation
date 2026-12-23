/** @spec openspec/specs/replay-library/spec.md */
/** @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md */
import '@/lib/p2p/localBattleHost';
import { hydrateRecoverableSessionWithReport } from '@/engine/InteractiveSession.persistence';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import {
  GameSide,
  type IGameCreatedPayload,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import { STANDALONE_HOUSE_RULES } from '@/types/gameplay/HouseRules';
import { historicalBattleOpening } from '@/utils/gameplay/__tests__/historicalBattle';
import { isPublishedBattleHistory } from '@/utils/gameplay/battleOpening';
import {
  createGameSession,
  hydrateGameSessionFromEvents,
  startGame,
} from '@/utils/gameplay/gameSessionCore';

import { REPLAY_SURFACE_REGISTRY } from '../ReplayEventAcceptance';
import { loadReplayLibraryNdjson } from '../ReplayLibraryLoadPipeline';
import { gateReplaySurfaceHistory } from '../ReplaySurfaceGate';

const streamId = 'ordinary-recording';
const config = {
  mapRadius: 7,
  turnLimit: 10,
  victoryConditions: ['elimination'],
  optionalRules: ['terrain:forest'],
  seed: 55,
};
function log(version: 1 | 2 | 3 | 4 = 3) {
  const source =
    version === 1 || version === 2
      ? hydrateGameSessionFromEvents(streamId, [
          historicalBattleOpening(streamId, config, [], version),
        ])
      : createGameSession(config, [], {
          id: streamId,
          sequencedTurns: version === 4,
        });
  return startGame(source, GameSide.Player).events;
}
function gate(events: readonly IGameEvent[]) {
  return gateReplaySurfaceHistory(events, {
    surfaceId: 'cold-recovery',
    streamId,
    formatId: 'match-log-idb',
    formatVersion: 2,
  });
}
const bytes = (events: readonly IGameEvent[]) =>
  events.map((x) => JSON.stringify(x)).join('\n');

it.each([1, 2, 3, 4] as const)(
  'agrees across IndexedDB, NDJSON, live mirror and recovery without changing original bytes (producer %s)',
  async (version) => {
    const recorded = version >= 3;
    const events = log(version);
    expect(events[0].payload).toHaveProperty('replayFidelityVersion', version);
    const before = bytes(events);
    const gated = gate(events);
    const library = loadReplayLibraryNdjson(before, streamId);
    const mirror = buildMirrorSessionGated(events);
    const recovered = await hydrateRecoverableSessionWithReport(streamId, {
      getEventsForMatch: async () => [...events],
    });
    if (
      gated.kind !== 'accepted' ||
      library.kind !== 'loaded' ||
      mirror.kind !== 'session'
    )
      throw new Error(JSON.stringify({ gated, library, mirror }));
    for (const report of [library.report, mirror.report, recovered.report]) {
      expect(report.schemaPipelineFingerprint).toBe(
        gated.report.schemaPipelineFingerprint,
      );
      expect(report.stateDigest).toBe(gated.report.stateDigest);
      expect(report.audienceSafeDigest).toBe(gated.report.audienceSafeDigest);
    }
    const historical = REPLAY_SURFACE_REGISTRY.fingerprintPipeline(
      events
        .map((event) => ({ eventType: event.type, schemaVersion: 1 }))
        .sort((a, b) => a.eventType.localeCompare(b.eventType)),
    );
    expect(gated.report.schemaPipelineFingerprint === historical).toBe(
      !recorded,
    );
    expect(mirror.session.config).toEqual(recovered.session.config);
    for (const { currentState } of [mirror.session, recovered.session]) {
      expect(currentState.sequencedTurns).toBe(
        version === 4 ? true : undefined,
      );
    }
    expect(mirror.session.currentState.rangedRules).toEqual(
      recorded ? STANDALONE_HOUSE_RULES.values : undefined,
    );
    // The object-backed reader canonicalizes key order in its detached copy.
    expect(gated.events).toEqual(events);
    expect(bytes(events)).toBe(before);
  },
);

it('accepts only verified standalone defaults on the ordinary replay submission path', () => {
  const events = log();
  const first = events[0];
  const opening = first.payload as IGameCreatedPayload;
  const patch = (edits: Partial<IGameCreatedPayload>) => [
    { ...first, payload: { ...opening, ...edits } },
    ...events.slice(1),
  ];
  expect(isPublishedBattleHistory(streamId, events)).toBe(true);
  expect(isPublishedBattleHistory('wrong-id', events)).toBe(false);
  expect(isPublishedBattleHistory(streamId, patch({ config }))).toBe(false);
  expect(
    isPublishedBattleHistory(
      streamId,
      patch({ config: { ...opening.config, campaignId: 'private' } }),
    ),
  ).toBe(false);
  expect(
    isPublishedBattleHistory(
      streamId,
      patch({
        config: {
          ...opening.config,
          houseRules: { ...STANDALONE_HOUSE_RULES, sourceRevision: 1 },
        },
      }),
    ),
  ).toBe(false);
  expect(
    isPublishedBattleHistory(
      streamId,
      patch({
        config: {
          ...opening.config,
          houseRules: {
            ...STANDALONE_HOUSE_RULES,
            values: {
              ...STANDALONE_HOUSE_RULES.values,
              hullDownCover: 'stack',
            },
          },
        },
      }),
    ),
  ).toBe(false);
  expect(isPublishedBattleHistory(streamId, [...events, first])).toBe(false);
  expect(
    isPublishedBattleHistory(streamId, [
      first,
      { ...events[1], gameId: 'another' },
    ]),
  ).toBe(false);
});

it('allows a gapped mirror without granting continuation and refuses a foreign event without crashing', () => {
  const [start, next] = log();
  const shown = [start, { ...next, sequence: 4 }];
  expect(() => hydrateGameSessionFromEvents(streamId, shown)).toThrow(
    /sequence/,
  );
  const mirror = buildMirrorSessionGated(shown);
  expect(mirror).toMatchObject({
    kind: 'session',
    session: { config: { houseRules: STANDALONE_HOUSE_RULES } },
  });
  if (mirror.kind === 'session')
    expect(mirror.session.config).not.toHaveProperty('seed');
  expect(
    buildMirrorSessionGated([start, { ...next, gameId: 'another' }]),
  ).toMatchObject({
    kind: 'blocked',
    blockedEvents: [{ reason: 'invalid-payload' }],
  });
});
