/**
 * Damage to cover reads the same in live play, after recovery and in the replay
 * viewer's map. The other cover cases are in the engine's
 * `damageableCover.integration.test.ts`.
 */
import {
  target,
  depot,
  declareVolley,
  changes,
  features,
  twoLegHits,
} from '@/engine/__tests__/damageableCover.test-helpers';
import { deriveHexMapStateFromEvents } from '@/hooks/replay/useHexMapStateFromEvents';
import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { GameEventType, TerrainType } from '@/types/gameplay';
import { serializeEvent } from '@/utils/gameplay/gameEvents/serialization';
import {
  hydrateGameSessionFromEvents,
  resolveAllAttacks,
} from '@/utils/gameplay/gameSession';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

describe('damage to cover on a recorded partial-cover leg hit', () => {
  it.each([
    ['adjacent building', depot],
    ['target building', { ...depot, coordinate: target }],
    [
      'adjacent fuel tank',
      {
        ...depot,
        features: [
          {
            type: TerrainType.Building,
            level: 0,
            fuelTankId: 'tank',
            fuelTankElevation: 1,
            constructionFactor: 12,
          },
        ],
      },
    ],
  ] as const)(
    'projects cumulative hits on the %s into live play, recovery and replay',
    (_, tile) => {
      const { live, grid, roller } = declareVolley(tile, 2);
      const declared = live.getSession();
      const before = features(grid, tile);
      live.advancePhase();
      const session = live.getSession();
      expect(
        changes(session).map(
          (change) =>
            terrainFeaturesFromString(change.terrain)[0]?.constructionFactor,
        ),
      ).toEqual([7, 2]);
      expect(changes(session)[1]).toMatchObject({
        previousTerrain: changes(session)[0].terrain,
        hex: tile.coordinate,
        reason: 'damageable_cover_hit',
        sourceUnitId: 'attacker',
      });
      expect(roller).toHaveBeenCalledTimes(12);
      expect(session.currentState.units.target.armor).toEqual(
        declared.currentState.units.target.armor,
      );
      expect(
        session.events
          .filter((event) => event.type === GameEventType.AttackResolved)
          .map((event) => event.payload),
      ).toMatchObject([
        { hit: false, heat: 3 },
        { hit: false, heat: 3 },
      ]);
      const expected = [{ ...before[0], constructionFactor: 2 }];
      expect(features(grid, tile)).toEqual(expected);
      const loaded = loadReplayLibraryNdjson(
        session.events.map((event) => serializeEvent(event)).join('\n'),
        session.id,
      );
      if (loaded.kind === 'blocked')
        throw new Error(JSON.stringify(loaded.blockedLines));
      const recovered = hydrateGameSessionFromEvents(session.id, loaded.events);
      expect(features(createRecoveredGridFromSession(recovered), tile)).toEqual(
        expected,
      );
      const replay = deriveHexMapStateFromEvents(
        loaded.events,
        loaded.events.at(-1)!.sequence,
      );
      expect(replay.hexTerrain).toContainEqual({ ...tile, features: expected });
      const dice = twoLegHits();
      const resumed = resolveAllAttacks(
        hydrateGameSessionFromEvents(declared.id, declared.events),
        dice,
      );
      expect(changes(resumed)).toEqual(changes(session));
      expect(dice).toHaveBeenCalledTimes(4);
    },
  );
});
