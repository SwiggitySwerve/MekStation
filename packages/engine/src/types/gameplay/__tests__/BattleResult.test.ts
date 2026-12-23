/** @spec openspec/specs/campaign-combat-loop/spec.md */
import { battleResultForSide, BATTLE_RESULT_LABEL } from '../BattleResult';
import { GameSide } from '../GameSessionCoreTypes';

it.each([
  [GameSide.Player, 'victory', 'defeat'],
  [GameSide.Opponent, 'defeat', 'victory'],
  ['draw', 'draw', 'draw'],
] as const)(
  'reads a recorded winner of %s from either side',
  (winner, player, opponent) => {
    expect(battleResultForSide(winner)).toBe(player);
    expect(battleResultForSide(winner, GameSide.Player)).toBe(player);
    expect(battleResultForSide(winner, GameSide.Opponent)).toBe(opponent);
    expect(BATTLE_RESULT_LABEL[player]).toBe(
      player[0].toUpperCase() + player.slice(1),
    );
  },
);
