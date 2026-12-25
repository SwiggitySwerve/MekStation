/** A hosted match or co-op mission set up with a battle mission. */
import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import { battleGoal } from '@/utils/gameplay/objectives/crippleVictory';

import { CrewBattle, type ICrewOptions } from './coopUnitControl.test-helpers';

// The browser match log does not exist on the server.
jest.mock('@/lib/p2p/matchLogStorage', () => {
  const actual = jest.requireActual<typeof import('@/lib/p2p/matchLogStorage')>(
    '@/lib/p2p/matchLogStorage',
  );
  return {
    ...actual,
    matchLogStorage: {
      ...actual.matchLogStorage,
      appendEvent: jest.fn(async () => undefined),
    },
  };
});

let battle: CrewBattle;

const open = async (options: ICrewOptions, mission?: EncounterMission) => {
  battle = await CrewBattle.open({
    ...options,
    meta: (meta) => ({ ...meta, config: { ...meta.config, mission } }),
  });
};

afterEach(() => battle.dispose());

it('records the base of a co-op mission, and keeps it over a restart', async () => {
  await open({}, { kind: 'base', attacker: 'player' });
  const { mission, objectives } = battle.state;
  expect(mission).toMatchObject({ kind: 'base', attacker: 'player' });
  expect(Object.values(objectives ?? {})).toEqual([
    expect.objectContaining({ id: 'base', controlSide: 'opponent' }),
  ]);
  expect(battleGoal(battle.state, 8, 'player').label).toMatch(/^Take the Base/);

  await battle.restart();
  await battle.join('host');
  expect(battle.state.mission).toEqual(mission);
  expect(battle.state.objectives).toEqual(objectives);
});

it('asks the attacking player of a match to break through', async () => {
  await open({ versus: true }, { kind: 'breakthrough', attacker: 'opponent' });
  expect(battle.state.mission?.exit).toEqual({
    edge: 'south',
    percent: 66,
    unitIds: ['unit-guest'],
  });
});

it('records nothing without a mission', async () => {
  await open({ versus: true });
  expect(battle.state.mission).toBeUndefined();
  expect(battle.state.objectives ?? {}).toEqual({});
});
