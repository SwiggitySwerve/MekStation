/** What a battle mission's result says on screen; it only reads the record. */
import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import type { IBattleMission } from '@/types/scenario/BattleMission';

type Side = `${GameSide}`;

/** How the mission ended, for the reader of the result; the winner may be a draw. */
export function missionResult(
  mission: IBattleMission,
  winner: Side | 'draw',
  viewer: Side = 'player',
): { readonly label: string; readonly sentence: string } {
  const won = winner === viewer;
  const attackerWon = winner === mission.attacker;
  const text = (label: string, sentence: string) => ({
    label,
    sentence: `${winner === 'draw' ? 'Draw.' : won ? 'Victory!' : 'Defeat.'} ${sentence}`,
  });
  switch (mission.kind) {
    case 'control_points':
      if (winner === 'draw')
        return text(
          'Victory Points Level',
          'Both sides scored the same victory points.',
        );
      return won
        ? text('More Victory Points', 'Your side scored more victory points.')
        : text('Fewer Victory Points', 'The enemy scored more victory points.');
    case 'base':
      if (winner === 'draw')
        return text('Base Contested', 'Nobody held the base at the end.');
      if (attackerWon)
        return won
          ? text('Base Taken', 'Your force took the base.')
          : text('Base Lost', 'The enemy took your base.');
      return won
        ? text('Base Held', 'Your force held the base.')
        : text('Base Not Taken', 'The enemy held the base.');
    case 'breakthrough':
      if (attackerWon)
        return won
          ? text('Broke Through', 'Enough of your units got through.')
          : text('Enemy Broke Through', 'Enough enemy units got through.');
      return won
        ? text('Breakthrough Stopped', 'Too few enemy units got through.')
        : text('Did Not Break Through', 'Too few of your units got through.');
    case 'convoy':
      if (attackerWon)
        return won
          ? text('Convoy Safe', 'Your convoy got through.')
          : text('Convoy Escaped', 'The enemy convoy got through.');
      return won
        ? text('Convoy Stopped', 'The enemy convoy did not get through.')
        : text('Convoy Lost', 'Your convoy did not get through.');
  }
}
