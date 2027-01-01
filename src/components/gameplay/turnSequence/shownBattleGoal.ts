import type { IGameState } from '@/types/gameplay';

import { GameSide } from '@/types/gameplay';
import { missionStanding } from '@/utils/gameplay/objectives/battleMissionStanding';
import { battleGoal } from '@/utils/gameplay/objectives/crippleVictory';
import { isSpare } from '@/utils/gameplay/spareUnits';

import { roundWording } from '../battleLog/roundLabel';

/** Who is still coming, and when. */
function reinforcementNotice(
  { reinforcements }: IGameState,
  viewer: GameSide | null,
): string {
  const due = new Set(
    Object.values(reinforcements ?? {})
      // A spare of the sandbox has no round to come.
      .filter((held) => !isSpare(held))
      .map(({ turn, unit: { side } }) => {
        const whose = !viewer
          ? side === GameSide.Player
            ? 'Player'
            : 'Opponent'
          : side === viewer
            ? 'Allied'
            : 'Enemy';
        // The round comes first: a narrow pill cuts the end off.
        return `Round ${turn}: ${whose} Reinforcements`;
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
  const goal = battleGoal(state, turnLimit, viewer ?? undefined);
  // Only generated text uses the battle's vocabulary. A scenario author
  // may use "turn" for anything, including a change of direction.
  const authored = state.mission
    ? ''
    : (state.customVictory?.description ?? '');
  const detail = goal.detail
    .slice(authored.length)
    .replace(/\b1 turns in a row\b/, '1 round');
  return {
    ...goal,
    label: goal.label.replace(
      /\u00a0Turns$/,
      turnLimit === 1 ? '\u00a0Round' : '\u00a0Rounds',
    ),
    detail: authored + roundWording(detail),
    ...(standing.length > 0 ? { standing: standing.join(' · ') } : {}),
  };
}
