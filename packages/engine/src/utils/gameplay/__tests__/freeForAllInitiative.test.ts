import type { IGameState } from '@/types/gameplay';

import { Facing, GameSide } from '@/types/gameplay';

import { rollFreeForAllInitiative } from '../freeForAllInitiative';
import { createInitialGameState } from '../gameState';
import { createInitialUnitState } from '../gameState/initialization';

function battle(genius: readonly GameSide[] = []): IGameState {
  const units = [GameSide.Player, GameSide.Opponent, GameSide.Third].map(
    (side) =>
      createInitialUnitState(
        {
          id: side,
          name: side,
          side,
          unitRef: side,
          pilotRef: side,
          gunnery: 4,
          piloting: 5,
          ...(genius.includes(side) ? { abilities: ['tactical_genius'] } : {}),
        },
        { q: 0, r: 0 },
        Facing.North,
      ),
  );
  return {
    ...createInitialGameState('battle'),
    units: Object.fromEntries(units.map((unit) => [unit.id, unit])),
  };
}

/** Each entry is one 2d6 result; running out of dice is a fault. */
const dice = (...totals: readonly number[]) => {
  const queue = totals.flatMap((total) => {
    const first = Math.max(1, total - 6);
    return [first, total - first];
  });
  return () => {
    const die = queue.shift();
    if (die === undefined) throw new Error('A roll too many');
    return die;
  };
};

const { Player, Opponent, Third } = GameSide;

it('orders the sides from the lowest roll to the highest', () => {
  expect(rollFreeForAllInitiative(battle(), dice(9, 4, 6)).order).toEqual([
    Opponent,
    Third,
    Player,
  ]);
});

it('rolls again only for the sides that tied', () => {
  const { order, sideRolls } = rollFreeForAllInitiative(
    battle(),
    // Player and the third side tie at 7, then at 5, then 12 beats 3. The
    // 8 between them and the tie rolls never matters.
    dice(7, 8, 7, 5, 5, 12, 3),
  );
  expect(order).toEqual([Third, Player, Opponent]);
  expect(sideRolls.map(({ rolls }) => rolls)).toEqual([
    [7, 5, 12],
    [8],
    [7, 5, 3],
  ]);
});

it('lets a side with Tactical Genius that is not ahead roll once more', () => {
  expect(
    rollFreeForAllInitiative(battle([Player]), dice(2, 8, 9, 11)).order,
  ).toEqual([Opponent, Third, Player]);
  // Ahead already: no second roll.
  expect(
    rollFreeForAllInitiative(battle([Player]), dice(12, 8, 9)).order,
  ).toEqual([Opponent, Third, Player]);
});

it('leaves out a side with no unit in the fight', () => {
  const state = battle();
  const units = {
    ...state.units,
    [Opponent]: { ...state.units[Opponent]!, destroyed: true },
  };
  expect(
    rollFreeForAllInitiative({ ...state, units }, dice(5, 6)).order,
  ).toEqual([Player, Third]);
});

it('rolls three dice for a side whose commander has Combat Sense', () => {
  const state = battle();
  const units = {
    ...state.units,
    [Player]: {
      ...state.units[Player]!,
      commandsForce: true as const,
      abilities: ['atow_combat_sense'],
    },
  };
  const queue = [1, 5, 6, 4, 4, 5, 5];
  const { sideRolls } = rollFreeForAllInitiative(
    { ...state, units },
    () => queue.shift() ?? 0,
  );
  expect(sideRolls.map(({ rolls }) => rolls)).toEqual([[11], [8], [10]]);
});
