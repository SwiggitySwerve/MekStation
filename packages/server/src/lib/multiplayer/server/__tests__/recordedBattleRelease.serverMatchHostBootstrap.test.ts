import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { buildHostSession } from '@/lib/multiplayer/server/ServerMatchHostBootstrap';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { verify } from '@/utils/gameplay/__tests__/recordedBattleRelease.test-helpers';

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
