import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import type { IGameEvent } from '@/types/gameplay';

import { createDemoSession } from '@/__fixtures__/gameplay/demoSession';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  InteractiveSession,
  recoverInteractiveSession,
} from '@/engine/InteractiveSession';
import {
  hydrateRecoverableSessionFromMatchLog,
  hydrateSessionFromMatchLog,
} from '@/engine/InteractiveSession.persistence';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import { rebuildSessionFromEvents } from '@/lib/multiplayer/server/MatchRecovery';
import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import { recoverServerInteractiveSession } from '@/lib/multiplayer/server/matchUnitBootstrap';
import { buildHostSession } from '@/lib/multiplayer/server/ServerMatchHostBootstrap';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { historicalBattleOpening } from '@/utils/gameplay/__tests__/historicalBattle';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

describe('producer-rules version contract', () => {
  it('stamps MP bootstrap and the runtime demo', () => {
    const { session } = buildHostSession({
      mapRadius: 3,
      turnLimit: 1,
      random: new SeededRandom(42),
      grid: createMinimalGrid(3),
      playerUnits: [],
      opponentUnits: [],
      gameUnits: [],
      diceSeed: 42,
    });
    expect(session.getSession().events[0].payload).toHaveProperty(
      'replayFidelityVersion',
      3,
    );
    expect(createDemoSession().events[0].payload).toHaveProperty(
      'replayFidelityVersion',
      3,
    );
  });
});

describe('retained histories keep their producer stamp', () => {
  const stampOf = (events: readonly IGameEvent[]): unknown =>
    Object.hasOwn(events[0].payload, 'replayFidelityVersion')
      ? Reflect.get(events[0].payload, 'replayFidelityVersion')
      : 'absent';

  it.each([undefined, 1, 2] as const)(
    'keeps stamp %s on every import, recovery, adoption and mirror path',
    async (version) => {
      const source = { id: 'retained-match' };
      const retained = [
        historicalBattleOpening(
          source.id,
          {
            mapRadius: 3,
            turnLimit: 1,
            victoryConditions: [],
            optionalRules: [],
          },
          [],
          version ?? 'absent',
        ),
      ];
      const bytes = JSON.stringify(retained);
      const copy = () => JSON.parse(bytes) as IGameEvent[];
      const storage = { getEventsForMatch: async () => copy() };
      const hydrated = hydrateGameSessionFromEvents(source.id, copy());
      const mirror = buildMirrorSessionGated(copy());
      if (mirror.kind !== 'session') throw new Error(mirror.kind);
      const paths: Record<string, readonly IGameEvent[]> = {
        hydrate: hydrated.events,
        matchLog: (await hydrateSessionFromMatchLog(source.id, storage)).events,
        recoverable: (
          await hydrateRecoverableSessionFromMatchLog(source.id, storage)
        ).events,
        fromMatchLog: (
          await InteractiveSession.fromMatchLog(source.id, storage)
        ).events,
        coldRecovery: (
          await recoverInteractiveSession(source.id, storage)
        ).getSession().events,
        adopt: (
          await InteractiveSession.fromSessionAsync(hydrated)
        ).getSession().events,
        serverAdopt: (
          await recoverServerInteractiveSession(hydrated)
        ).getSession().events,
        mpRecovery: (
          await rebuildSessionFromEvents(source.id, copy())
        ).getSession().events,
        fold: foldMatchSession(source.id, copy()).events,
        mirror: mirror.session.events,
      };
      for (const [path, events] of Object.entries(paths)) {
        expect([path, stampOf(events)]).toEqual([path, version ?? 'absent']);
        expect([path, events]).toEqual([path, retained]);
      }
      expect(JSON.stringify(retained)).toBe(bytes);
    },
  );
});
