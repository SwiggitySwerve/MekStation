import { createDemoSession } from '@/__fixtures__/gameplay/demoSession';
import { GameEngine } from '@/engine/GameEngine';
import {
  CURRENT_REPLAY_FIDELITY_VERSION,
  REPLAY_FIDELITY_RELEASES,
  assertReplayFidelityRuleRelease,
} from '@/types/gameplay/ReplayFidelityVersion';

import { createGameCreatedEvent } from '../gameEvents/lifecycle';
import { createGameSession } from '../gameSessionCore';
import { verify } from './recordedBattleRelease.test-helpers';

const config = {
  mapRadius: 6,
  turnLimit: 6,
  victoryConditions: ['elimination'],
  optionalRules: ['terrain:clear'],
};

it('extends the original two releases together in production and test builds', () => {
  expect(CURRENT_REPLAY_FIDELITY_VERSION).toBe(5);
  expect(REPLAY_FIDELITY_RELEASES.map((x) => x.writer)).toEqual([
    1, 2, 3, 4, 5,
  ]);
  for (const at of [1, 2, 3])
    assertReplayFidelityRuleRelease(
      REPLAY_FIDELITY_RELEASES[at],
      REPLAY_FIDELITY_RELEASES[at + 1],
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
  const a = createGameCreatedEvent({ gameId: 'mirror-1', config, units: [] });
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
it('uses the live producer for the runtime demo', () => {
  verify(createDemoSession());
});
