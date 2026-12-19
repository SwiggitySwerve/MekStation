/** @spec openspec/specs/game-session-management/spec.md
 * @spec openspec/specs/replay-library/spec.md */
import { createDemoSession } from '@/__fixtures__/gameplay/demoSession';
import { GameEngine } from '@/engine/GameEngine';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { buildHostSession } from '@/lib/multiplayer/server/ServerMatchHostBootstrap';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { type IGameCreatedPayload, type IGameSession } from '@/types/gameplay';
import { STANDALONE_HOUSE_RULES } from '@/types/gameplay/HouseRules';
import {
  CURRENT_REPLAY_FIDELITY_VERSION,
  REPLAY_FIDELITY_RELEASES,
  assertReplayFidelityRuleRelease,
} from '@/types/gameplay/ReplayFidelityVersion';

import { readBattleOpening } from '../battleOpening';
import { createGameCreatedEvent } from '../gameEvents/lifecycle';
import {
  createGameSession,
  hydrateGameSessionFromEvents,
} from '../gameSessionCore';

const config = {
  mapRadius: 6,
  turnLimit: 6,
  victoryConditions: ['elimination'],
  optionalRules: ['terrain:clear'],
};
function verify(session: IGameSession) {
  const payload = readBattleOpening(
    session.events[0].payload as IGameCreatedPayload,
  );
  expect(payload.replayFidelityVersion).toBe(3);
  expect(payload.config.houseRules).toEqual(STANDALONE_HOUSE_RULES);
  expect(payload.config.seed).toEqual(expect.any(Number));
  expect(session.config).toEqual(payload.config);
  expect(session.currentState.rangedRules).toEqual(
    STANDALONE_HOUSE_RULES.values,
  );
  expect(Object.isFrozen(payload.config.houseRules?.values)).toBe(true);
  const fresh = hydrateGameSessionFromEvents(
    session.id,
    JSON.parse(JSON.stringify(session.events)),
  );
  expect(fresh.config).toEqual(session.config);
  return payload;
}

it('extends the original two releases together in production and test builds', () => {
  expect(CURRENT_REPLAY_FIDELITY_VERSION).toBe(4);
  expect(REPLAY_FIDELITY_RELEASES.map((x) => x.writer)).toEqual([1, 2, 3, 4]);
  assertReplayFidelityRuleRelease(
    REPLAY_FIDELITY_RELEASES[1],
    REPLAY_FIDELITY_RELEASES[2],
  );
  const env = jest.replaceProperty(process, 'env', {
    ...process.env,
    NODE_ENV: 'production',
  });
  try {
    const supplied = { ...config, seed: 0, optionalRules: ['forest_fire'] };
    const session = createGameSession(supplied, [], { id: 'test-zero' });
    supplied.optionalRules.push('later');
    expect(verify(session).config).toMatchObject({
      seed: 0,
      optionalRules: ['forest_fire'],
    });
  } finally {
    env.restore();
  }
});
it('uses the same seed for bare builders recreating one new match, independent of the local clock', () => {
  const a = createGameCreatedEvent('mirror-1', config, []);
  const b = createGameCreatedEvent({ gameId: 'mirror-1', config, units: [] });
  const c = createGameSession(config, [], { id: 'mirror-1' });
  expect(a.payload).toEqual(b.payload);
  expect(b.payload).toEqual(verify(c));
  expect(c.config.seed).not.toBe(
    createGameSession(config, [], { id: 'mirror-2' }).config.seed,
  );
  expect(
    createGameSession({ ...config, seed: 4294967295 }, []).config.seed,
  ).toBe(4294967295);
  expect(() =>
    createGameSession(
      { ...config, optionalRules: ['hull_down_cover=stack'] },
      [],
    ),
  ).toThrow(/battle choice/);
});
it('uses the exact uint32 seed behind interactive and automated engines', () => {
  const engine = new GameEngine({ ...config, seed: 2 ** 32 + 19 });
  expect(
    verify(engine.createInteractiveSession([], [], []).getSession()).config
      .seed,
  ).toBe(19);
  expect(verify(engine.runToCompletion([], [], [])).config.seed).toBe(19);
});
it('records the public seed for ordinary hosted play and never its independent dice seed', () => {
  const { session } = buildHostSession({
    matchId: 'host-test',
    mapRadius: 6,
    turnLimit: 8,
    random: new SeededRandom(61),
    grid: createMinimalGrid(6),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: [],
    optionalRules: ['forest_fire'],
    diceSeed: 45,
  });
  expect(session.getSession().id).toBe('host-test');
  expect(verify(session.getSession()).config).toMatchObject({
    seed: 61,
    optionalRules: ['forest_fire'],
  });
});
it('uses the live producer for the runtime demo', () => {
  verify(createDemoSession());
});
