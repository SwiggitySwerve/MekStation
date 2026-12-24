import type { GameSide, IGameState } from '@/types/gameplay';

import { missionStanding } from '@/utils/gameplay/objectives/battleMissionText';
import { battleGoal } from '@/utils/gameplay/objectives/crippleVictory';

/** The goal, and how a mission stands, as this screen's reader has them; a
 * spectator (`null`) reads neither as their own side's. */
export function shownBattleGoal(
  state: IGameState,
  turnLimit: number,
  viewer: GameSide | null,
): {
  readonly label: string;
  readonly detail: string;
  readonly standing?: string;
} {
  return {
    ...battleGoal(state, turnLimit, viewer ?? undefined),
    standing: missionStanding(state, viewer),
  };
}
