import type { IQuickGameInstance } from '@/types/quickgame';

import {
  ARTILLERY_SUPPORT,
  ENEMY_ARTILLERY,
  MINEFIELD,
} from '@/constants/scenario/modifiers';

import { quickGameRules } from '../quickGameOpponent';

const game = (modifiers: readonly object[], optionalRules?: string[]) =>
  ({
    scenario: { modifiers },
    scenarioConfig: { optionalRules },
  }) as unknown as IQuickGameInstance;

it('adds the battery of a drawn artillery modifier to the chosen rules', () => {
  expect(quickGameRules(game([MINEFIELD], ['tacops_sprint']))).toEqual([
    'tacops_sprint',
  ]);
  expect(
    quickGameRules(
      game([ARTILLERY_SUPPORT, ENEMY_ARTILLERY], ['tacops_sprint']),
    ),
  ).toEqual([
    'tacops_sprint',
    'player_artillery_support',
    'opponent_artillery_support',
  ]);
  expect(quickGameRules(game([]))).toBeUndefined();
});
