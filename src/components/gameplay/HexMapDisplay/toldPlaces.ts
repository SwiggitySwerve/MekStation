import type { IHexCoordinate } from '@/types/gameplay';
import type { IFogViewState } from '@/types/gameplay/FogView';

interface IToldPlace {
  readonly unitId: string;
  /** The turn the game master gave it in. */
  readonly turn: number;
  readonly hex: IHexCoordinate;
}

/**
 * The places of units the player knows only from the game master, for the mark
 * on either board. One goes when the unit comes into sight, or its hex is seen
 * to be empty.
 */
export function toldPlaces(
  fogView: IFogViewState | undefined,
): readonly IToldPlace[] {
  return Object.entries(fogView?.contacts ?? {}).flatMap(
    ([unitId, { told, lastKnown, turn }]) =>
      told && lastKnown ? [{ unitId, turn, hex: lastKnown.position }] : [],
  );
}
