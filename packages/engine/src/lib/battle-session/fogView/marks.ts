/**
 * Who marked a unit with TAG, Narc or iNarc. In a battle of several sides the
 * mark is known with the unit, but not which other side set it: the shooter may
 * never have been in sight. Between two sides there is nothing to hide.
 */
import type { GameSide, IUnitGameState } from '@/types/gameplay';
import type { FogAudience } from '@/types/gameplay/FogView';

import { isFreeForAll } from '@/utils/gameplay/battleSides';

/** Stands for a side the audience is not told. No round follows its pods. */
export const UNTOLD_TEAM = 'unknown';

/** Whether the audience may read that `team` set a mark. */
export function tellsTeam(
  team: unknown,
  audience: FogAudience,
  sides: readonly GameSide[],
): boolean {
  return team === audience || !isFreeForAll(sides);
}

/** The unit with its marks as `audience` may know them; itself if unmarked. */
export function withKnownMarks(
  unit: IUnitGameState,
  audience: FogAudience,
  sides: readonly GameSide[],
): IUnitGameState {
  const { taggedBy, narcedBy, narcPods, iNarcPods, pendingPods } = unit;
  const marked = [taggedBy, narcedBy, narcPods, iNarcPods, pendingPods].some(
    (marks) => marks !== undefined && marks.length > 0,
  );
  if (!marked || !isFreeForAll(sides)) return unit;
  const known = (team: string): string =>
    tellsTeam(team, audience, sides) ? team : UNTOLD_TEAM;
  const pods = <T extends { readonly teamId: string }>(list: readonly T[]) =>
    list.map((pod) => ({ ...pod, teamId: known(pod.teamId) }));
  return {
    ...unit,
    // `tagDesignated` says that it is marked.
    ...(taggedBy && { taggedBy: taggedBy.filter((side) => side === audience) }),
    ...(narcedBy && { narcedBy: [...new Set(narcedBy.map(known))] }),
    ...(narcPods && { narcPods: pods(narcPods) }),
    ...(iNarcPods && { iNarcPods: pods(iNarcPods) }),
    ...(pendingPods && { pendingPods: pods(pendingPods) }),
  };
}
