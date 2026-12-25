/** The strafing runs a screen offers, and what one of them would do. */
import type { IHexCoordinate } from '@/types/gameplay';

import {
  terrainInRun,
  unitsSeenInRun,
} from '@/engine/InteractiveSession.strafing';
import { runsOf } from '@/utils/gameplay/aerospace/strafing';
import { coordToKey } from '@/utils/gameplay/hexMath';

export { planStrafe } from '@/engine/InteractiveSession.strafing';

export type StrafeView = Parameters<typeof unitsSeenInRun>[0];

/**
 * The runs that find someone or a building, the one with the most foes and
 * fewest hexes first.
 */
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
  const worthIt = (hex: IHexCoordinate) =>
    below(hex).length > 0 || terrainInRun(battle, hex).includes('building');
  return runs
    .filter((hexes) => hexes.some(worthIt))
    .map((hexes) => ({ hexes, gain: gain(hexes) }))
    .sort((a, b) => b.gain - a.gain || a.hexes.length - b.hexes.length)
    .map(({ hexes }) => hexes);
}
