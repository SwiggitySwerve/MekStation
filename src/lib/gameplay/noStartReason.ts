import { GameSide, type IGameCreatedPayload } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { unitsWithoutStart } from '@/utils/gameplay/startHexes';

/** Motion types that only move in water. */
const BOATS: ReadonlySet<string> = new Set([
  GroundMotionType.NAVAL,
  GroundMotionType.HYDROFOIL,
  GroundMotionType.SUBMARINE,
]);

/** "A", "A and B" or "A, B and C", each name once. */
function listed(names: readonly string[]): string {
  const once = Array.from(new Set(names));
  return [once.slice(0, -1).join(', '), once.at(-1)]
    .filter(Boolean)
    .join(' and ');
}

/**
 * The sentences that name the units of an opening which have no place to start
 * (`unitsWithoutStart`), for the player to read; undefined when every unit has
 * one.
 */
export function noStartReason(
  opening: IGameCreatedPayload,
): string | undefined {
  const without = unitsWithoutStart(opening);
  if (without.length === 0) return undefined;
  const sentences = [GameSide.Player, GameSide.Opponent].flatMap((side) => {
    const where = side === GameSide.Player ? 'your side' : "the enemy's side";
    return [true, false].flatMap((boats) => {
      const names = without
        .filter(
          (unit) =>
            unit.side === side && BOATS.has(unit.motionType ?? '') === boats,
        )
        .map(({ name }) => name);
      if (names.length === 0) return [];
      const who = listed(names);
      const several = new Set(names).size > 1;
      return boats
        ? `${who} ${several ? 'need' : 'needs'} water, and ${where} of this map has none free.`
        : `${who} cannot start on ${where} of this map.`;
    });
  });
  return [...sentences, 'Choose another map or unit.'].join(' ');
}
