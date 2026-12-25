/** The strafing runs a screen offers, and what one of them would do. */
import type { IHexCoordinate } from '@/types/gameplay';

import { unitsSeenInRun } from '@/engine/InteractiveSession.strafing';
import { runsOf } from '@/utils/gameplay/aerospace/strafing';
import { coordToKey } from '@/utils/gameplay/hexMath';

export { planStrafe } from '@/engine/InteractiveSession.strafing';

export type StrafeView = Parameters<typeof unitsSeenInRun>[0];

/** The runs that find someone, the one with the most foes and fewest hexes first. */
export function worthwhileRuns(
  battle: StrafeView,
): readonly (readonly IHexCoordinate[])[] {
  const { units } = battle.session.currentState;
  const attacker = units[battle.attackerId];
  if (!attacker) return [];
  const runs = runsOf(attacker);
  const seen = new Map(
    runs
      .filter((hexes) => hexes.length === 1)
      .flat()
      .map((hex) => [coordToKey(hex), unitsSeenInRun(battle, hex)]),
  );
  const below = (hex: IHexCoordinate) => seen.get(coordToKey(hex)) ?? [];
  const gain = (hexes: readonly IHexCoordinate[]) =>
    hexes
      .flatMap(below)
      .reduce((sum, { side }) => sum + (side === attacker.side ? -1 : 1), 0);
  return runs
    .filter((hexes) => hexes.some((hex) => below(hex).length > 0))
    .map((hexes) => ({ hexes, gain: gain(hexes) }))
    .sort((a, b) => b.gain - a.gain || a.hexes.length - b.hexes.length)
    .map(({ hexes }) => hexes);
}
