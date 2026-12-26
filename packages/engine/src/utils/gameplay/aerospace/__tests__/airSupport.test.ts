/** When the computer's aircraft fly home from a battle on the ground. */
import type { IGameState, IUnitGameState } from '@/types/gameplay';

import { adapted, pilot } from '@/engine/__tests__/catalogBattle';
import { GameEngine } from '@/engine/GameEngine';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameEventType, GameSide } from '@/types/gameplay';

import { airSupportIsOver } from '../airSupport';
import { ENEMY_AIR_SUPPORT } from '../airSupportId';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const STUKA = 'aerospace/Stuka STU-K5';

function battle(enemy: readonly string[]) {
  const ours = [adapted(ATLAS, GameSide.Player, 'own')];
  const theirs = enemy.map((file, index) =>
    adapted(file, GameSide.Opponent, `foe-${index}`),
  );
  return new GameEngine({
    seed: 1,
    mapRadius: 12,
    optionalRules: [ENEMY_AIR_SUPPORT],
  })
    .createInteractiveSession(
      ours,
      theirs,
      [...ours, ...theirs].map(({ id }) =>
        pilot(id, id === 'own' ? GameSide.Player : GameSide.Opponent),
      ),
    )
    .getSession();
}

const withUnit = (
  state: IGameState,
  id: string,
  change: Partial<IUnitGameState>,
): IGameState => ({
  ...state,
  units: { ...state.units, [id]: { ...state.units[id]!, ...change } },
});

/** The fighter with this part of its armor left on every side. */
function shotUp(state: IGameState, id: string, part: number): IGameState {
  const { combatState } = state.units[id]!;
  if (combatState?.kind !== 'aero') throw new Error('No aircraft');
  const {
    nose,
    leftWing = 0,
    rightWing = 0,
    aft,
  } = combatState.state.armorByArcMax;
  return withUnit(state, id, {
    combatState: {
      kind: 'aero',
      state: {
        ...combatState.state,
        armorByArc: {
          nose: nose * part,
          leftWing: leftWing * part,
          rightWing: rightWing * part,
          aft: aft * part,
        },
      },
    },
  });
}

const over = (
  state: IGameState,
  id: string,
  optionalRules: readonly string[] = [ENEMY_AIR_SUPPORT],
) => airSupportIsOver({ optionalRules }, state, state.units[id]!);

it('ends once half the armor is gone', () => {
  const { currentState } = battle([ATLAS, STUKA]);
  expect(over(currentState, 'foe-1')).toBe(false);
  expect(over(shotUp(currentState, 'foe-1', 0.6), 'foe-1')).toBe(false);
  expect(over(shotUp(currentState, 'foe-1', 0.4), 'foe-1')).toBe(true);
});

it.each([
  ['destroyed', { destroyed: true }],
  ['gone', { hasRetreated: true }],
  ['on its way off the map', { isRetreating: true }],
])('ends once the last unit on the ground is %s', (_how, change) => {
  const { currentState } = battle([ATLAS, ATLAS, STUKA]);
  const one = withUnit(currentState, 'foe-0', change);
  expect(over(one, 'foe-2')).toBe(false);
  expect(over(withUnit(one, 'foe-1', change), 'foe-2')).toBe(true);
});

it.each(['on its way to the ground battle', 'aboard another'])(
  'goes on while a unit is still %s',
  (where) => {
    const { currentState } = battle([ATLAS, ATLAS, STUKA]);
    const { 'foe-1': late, ...units } = currentState.units;
    const waiting: IGameState = {
      ...withUnit({ ...currentState, units }, 'foe-0', { destroyed: true }),
      ...(where === 'aboard another'
        ? {
            passengers: {
              'foe-1': { carrierId: 'foe-0', room: 0, space: 1, unit: late! },
            },
          }
        : { reinforcements: { 'foe-1': { turn: 4, unit: late! } } }),
    };
    expect(over(waiting, 'foe-2')).toBe(false);
  },
);

it('never ends for a force that is mostly aircraft, nor for a unit on the ground', () => {
  const { currentState } = battle([ATLAS, STUKA, STUKA]);
  const alone = withUnit(currentState, 'foe-0', { destroyed: true });
  expect(over(alone, 'foe-1')).toBe(false);
  expect(over(alone, 'own')).toBe(false);
});

it('never ends in a battle without the rule, nor for the player', () => {
  const { currentState } = battle([ATLAS, STUKA]);
  const alone = withUnit(shotUp(currentState, 'foe-1', 0.4), 'foe-0', {
    destroyed: true,
  });
  expect(over(alone, 'foe-1')).toBe(true);
  expect(over(alone, 'foe-1', [])).toBe(false);
  const ours = withUnit(alone, 'foe-1', { side: GameSide.Player });
  expect(over(ours, 'foe-1')).toBe(false);
});

it('has the computer send the fighter home, and says why', () => {
  const { config, currentState } = battle([ATLAS, STUKA]);
  const orderIn = (state: IGameState) =>
    new BotPlayer(new SeededRandom(1)).evaluateRetreat(
      {
        unitId: 'foe-1',
        position: state.units['foe-1']!.position,
        destroyed: false,
        isRetreating: false,
      },
      { config, currentState: state },
    );
  expect(orderIn(currentState)).toBeNull();
  expect(
    orderIn(withUnit(currentState, 'foe-0', { destroyed: true })),
  ).toMatchObject({
    type: GameEventType.RetreatTriggered,
    payload: { unitId: 'foe-1', reason: 'air_support_over' },
  });
});
