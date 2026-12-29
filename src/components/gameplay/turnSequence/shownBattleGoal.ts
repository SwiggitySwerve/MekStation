import type { IGameState } from '@/types/gameplay';

import { GameSide } from '@/types/gameplay';
import { missionStanding } from '@/utils/gameplay/objectives/battleMissionStanding';
import { battleGoal } from '@/utils/gameplay/objectives/crippleVictory';

/** Who is still coming, and when. */
function reinforcementNotice(
  { reinforcements }: IGameState,
  viewer: GameSide | null,
): string {
  const due = new Set(
    Object.values(reinforcements ?? {}).map(({ turn, unit: { side } }) => {
      const whose = !viewer
        ? side === GameSide.Player
          ? 'Player'
          : 'Opponent'
        : side === viewer
          ? 'Allied'
          : 'Enemy';
      // The turn comes first: a narrow pill cuts the end off.
      return `Turn ${turn}: ${whose} Reinforcements`;
    }),
  );
  return Array.from(due).join(' · ');
}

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
  readonly summary?: string;
} {
  const standing = [
    missionStanding(state, viewer),
    reinforcementNotice(state, viewer),
  ].filter(Boolean);
  return {
    ...battleGoal(state, turnLimit, viewer ?? undefined),
    ...(standing.length > 0 ? { standing: standing.join(' · ') } : {}),
  };
}
