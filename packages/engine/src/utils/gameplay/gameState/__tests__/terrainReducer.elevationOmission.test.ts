import { digestReplayCheckpointState } from '@/lib/events/replay/ReplayCheckpointCompatibility';
import {
  GameEventType,
  GamePhase,
  GameSide,
  TerrainType,
  type IGameEvent,
  type IGameState,
  type ITerrainChangedPayload,
} from '@/types/gameplay';
import { createTerrainChangedEvent } from '@/utils/gameplay/gameEvents';
import {
  appendEvent,
  createGameSession,
  hydrateGameSessionFromEvents,
} from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';
import { applyTerrainChanged } from '@/utils/gameplay/gameState/terrainReducer';

function makeSeededSession() {
  return createGameSession(
    {
      mapRadius: 4,
      turnLimit: 10,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      {
        id: 'player-1',
        name: 'Atlas AS7-D',
        side: GameSide.Player,
        unitRef: 'atlas-as7-d',
        pilotRef: 'pilot-1',
        gunnery: 4,
        piloting: 5,
      },
    ],
    {
      id: 'terrain-omission-test',
      createdAt: '2026-01-01T00:00:00.000Z',
      hexTerrain: [
        {
          coordinate: { q: 1, r: 0 },
          elevation: 1,
          features: [],
        },
      ],
    },
  );
}

function makeFixedTerrainEvent(
  gameId: string,
  sequence: number,
  payload: ITerrainChangedPayload,
): IGameEvent {
  return {
    ...createTerrainChangedEvent(
      gameId,
      sequence,
      1,
      GamePhase.WeaponAttack,
      payload,
    ),
    id: `fixed-terrain-${sequence}`,
    timestamp: '2026-01-01T00:00:01.000Z',
  };
}

describe('applyTerrainChanged elevation omission and override semantics', () => {
  it('omits elevation from terrainOverrides when payload omits elevation and no prior override exists', () => {
    const session = makeSeededSession();
    const next = applyTerrainChanged(session.currentState, {
      hex: { q: 1, r: 0 },
      terrain: TerrainType.Rough,
      reason: 'battlefield_wreckage',
    });

    const override = next.terrainOverrides?.['1,0'];
    expect(override).toBeDefined();
    expect(override?.terrain).toBe(TerrainType.Rough);
    expect(override?.elevation).toBeUndefined();
    expect(Object.hasOwn(override as object, 'elevation')).toBe(false);
  });

  it('records explicit elevation 0 when payload explicitly sets elevation to 0', () => {
    const session = makeSeededSession();
    const next = applyTerrainChanged(session.currentState, {
      hex: { q: 1, r: 0 },
      terrain: TerrainType.Rubble,
      elevation: 0,
      reason: 'damageable_cover_hit',
    });

    const override = next.terrainOverrides?.['1,0'];
    expect(override?.elevation).toBe(0);
    expect(Object.hasOwn(override as object, 'elevation')).toBe(true);
  });

  it('lowers a prior positive override elevation to 0 when payload explicitly sets elevation 0', () => {
    const session = makeSeededSession();
    const raised = applyTerrainChanged(session.currentState, {
      hex: { q: 1, r: 0 },
      terrain: TerrainType.Rough,
      elevation: 2,
      reason: 'battlefield_wreckage',
    });
    const lowered = applyTerrainChanged(raised, {
      hex: { q: 1, r: 0 },
      terrain: TerrainType.Rubble,
      elevation: 0,
      reason: 'damageable_cover_hit',
    });

    expect(lowered.terrainOverrides?.['1,0']?.elevation).toBe(0);
    expect(
      Object.hasOwn(lowered.terrainOverrides?.['1,0'] as object, 'elevation'),
    ).toBe(true);
  });

  it('preserves explicit negative elevation overrides', () => {
    const session = makeSeededSession();
    const next = applyTerrainChanged(session.currentState, {
      hex: { q: 1, r: 0 },
      terrain: TerrainType.Water,
      elevation: -1,
      reason: 'battlefield_wreckage',
    });

    expect(next.terrainOverrides?.['1,0']?.elevation).toBe(-1);
  });

  it.each([2, 0, -2])(
    'preserves prior override elevation %i across a subsequent partial TerrainChanged omitting elevation',
    (priorElevation) => {
      const session = makeSeededSession();
      const first = applyTerrainChanged(session.currentState, {
        hex: { q: 1, r: 0 },
        terrain: TerrainType.Rough,
        elevation: priorElevation,
        reason: 'battlefield_wreckage',
      });
      const second = applyTerrainChanged(first, {
        hex: { q: 1, r: 0 },
        terrain: TerrainType.Rubble,
        reason: 'damageable_cover_hit',
      });

      const override = second.terrainOverrides?.['1,0'];
      expect(override?.terrain).toBe(TerrainType.Rubble);
      expect(override?.elevation).toBe(priorElevation);
      expect(Object.hasOwn(override as object, 'elevation')).toBe(true);
    },
  );

  it('keeps elevation omitted across repeated partial TerrainChanged events when no prior elevation override existed', () => {
    const session = makeSeededSession();
    const first = applyTerrainChanged(session.currentState, {
      hex: { q: 1, r: 0 },
      terrain: TerrainType.Rough,
      reason: 'battlefield_wreckage',
    });
    const second = applyTerrainChanged(first, {
      hex: { q: 1, r: 0 },
      terrain: TerrainType.Rubble,
      reason: 'damageable_cover_hit',
    });

    const override = second.terrainOverrides?.['1,0'];
    expect(override?.terrain).toBe(TerrainType.Rubble);
    expect(override?.elevation).toBeUndefined();
    expect(Object.hasOwn(override as object, 'elevation')).toBe(false);
  });

  it('produces exact same event-boundary state and digest across live appendEvent and JSON-round-tripped hydration', () => {
    let live = makeSeededSession();
    const partialEvent = makeFixedTerrainEvent(live.id, live.events.length, {
      hex: { q: 1, r: 0 },
      terrain: TerrainType.Rough,
      reason: 'battlefield_wreckage',
    });
    live = appendEvent(live, partialEvent);

    const serializedEvents = JSON.parse(
      JSON.stringify(live.events),
    ) as IGameEvent[];
    const restored = hydrateGameSessionFromEvents(live.id, serializedEvents);
    const jsonRoundTrippedLiveOverrides = JSON.parse(
      JSON.stringify(live.currentState.terrainOverrides),
    ) as IGameState['terrainOverrides'];

    expect(restored.currentState).toStrictEqual(live.currentState);
    expect(live.currentState.terrainOverrides).toStrictEqual(
      jsonRoundTrippedLiveOverrides,
    );
    expect(
      digestReplayCheckpointState(restored.currentState.terrainOverrides),
    ).toBe(digestReplayCheckpointState(live.currentState.terrainOverrides));
    expect(
      digestReplayCheckpointState(
        JSON.parse(JSON.stringify(restored.currentState)),
      ),
    ).toBe(
      digestReplayCheckpointState(
        JSON.parse(JSON.stringify(live.currentState)),
      ),
    );
    expect(
      Object.hasOwn(
        live.currentState.terrainOverrides?.['1,0'] as object,
        'elevation',
      ),
    ).toBe(false);
  });

  it('retains byte-identical historical folded state and replay digest for explicit-elevation TerrainChanged histories', () => {
    const seed = makeSeededSession();
    const createdEvent: IGameEvent = {
      ...seed.events[0],
      id: 'fixed-created-0',
      timestamp: '2026-01-01T00:00:00.000Z',
    };
    const events: IGameEvent[] = [
      createdEvent,
      makeFixedTerrainEvent(seed.id, 1, {
        hex: { q: 1, r: 0 },
        terrain: TerrainType.Rough,
        elevation: 1,
        previousTerrain: TerrainType.Clear,
        previousElevation: 1,
        reason: 'battlefield_wreckage',
        sourceEventId: 'unit-destroyed-1',
        sourceUnitId: 'player-1',
        optionalRule: 'tacops_battle_wreck',
      }),
      makeFixedTerrainEvent(seed.id, 2, {
        hex: { q: 1, r: 0 },
        terrain: TerrainType.Rubble,
        reason: 'damageable_cover_hit',
        sourceUnitId: 'player-1',
      }),
      makeFixedTerrainEvent(seed.id, 3, {
        hex: { q: 0, r: 1 },
        terrain: TerrainType.Clear,
        elevation: 0,
        previousTerrain: TerrainType.Building,
        previousElevation: 0,
        reason: 'damageable_cover_hit',
        sourceUnitId: 'player-1',
      }),
    ];

    const state = deriveState(seed.id, events);
    expect(state.terrainOverrides).toStrictEqual({
      '1,0': {
        hex: { q: 1, r: 0 },
        terrain: TerrainType.Rubble,
        elevation: 1,
        reason: 'damageable_cover_hit',
        sourceUnitId: 'player-1',
      },
      '0,1': {
        hex: { q: 0, r: 1 },
        terrain: TerrainType.Clear,
        elevation: 0,
        reason: 'damageable_cover_hit',
        sourceUnitId: 'player-1',
      },
    });
    // Guard that explicit-elevation event history keeps the exact pre-change canonical JCS SHA-256 digest.
    const overridesDigest = digestReplayCheckpointState(state.terrainOverrides);
    const fullStateDigest = digestReplayCheckpointState(
      JSON.parse(JSON.stringify(state)),
    );
    expect(overridesDigest).toBe(
      '6c6d12fb87488042c4ca9c2f044bd0c36c9b84ec026d002676c8cdfd1e6c9c95',
    );
    expect(fullStateDigest).toMatch(/^[a-f0-9]{64}$/);
    const hydrated = hydrateGameSessionFromEvents(
      seed.id,
      JSON.parse(JSON.stringify(events)) as IGameEvent[],
    );
    expect(
      digestReplayCheckpointState(hydrated.currentState.terrainOverrides),
    ).toBe(overridesDigest);
    expect(
      digestReplayCheckpointState(
        JSON.parse(JSON.stringify(hydrated.currentState)),
      ),
    ).toBe(fullStateDigest);
    expect(
      events.filter((event) => event.type === GameEventType.TerrainChanged),
    ).toHaveLength(3);
  });
});
