/**
 * What each side of a battle is called and painted: the one owner.
 *
 * Player and Opponent keep the colours of the place that draws them, which
 * differ (hex token, sprite tint, tactical variable, miniature paint), so a
 * caller passes its own two. Sides three to eight look the same everywhere.
 */
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { SIDE_NAMES } from '@/types/multiplayer/Lobby';
import { ALL_GAME_SIDES, isFreeForAll } from '@/utils/gameplay/battleSides';

export type ExtraSide = Exclude<GameSide, GameSide.Player | GameSide.Opponent>;

export interface IExtraSideLook {
  readonly color: string;
  /** Lighter tint, for a landed fighter and a miniature's visor. */
  readonly pale: string;
  /** Sets `--side-color`, so Tailwind classes can follow the side. */
  readonly varClass: string;
  /** For places that keep only one class. */
  readonly textClass: string;
}

/** No blue or red (the first two sides) and no selection yellow. */
export const EXTRA_SIDE_LOOKS: Readonly<Record<ExtraSide, IExtraSideLook>> = {
  [GameSide.Third]: {
    color: '#a855f7',
    pale: '#d8b4fe',
    varClass: '[--side-color:#a855f7]',
    textClass: 'text-[#a855f7]',
  },
  [GameSide.Fourth]: {
    color: '#22c55e',
    pale: '#86efac',
    varClass: '[--side-color:#22c55e]',
    textClass: 'text-[#22c55e]',
  },
  [GameSide.Fifth]: {
    color: '#ec4899',
    pale: '#f9a8d4',
    varClass: '[--side-color:#ec4899]',
    textClass: 'text-[#ec4899]',
  },
  [GameSide.Sixth]: {
    color: '#14b8a6',
    pale: '#5eead4',
    varClass: '[--side-color:#14b8a6]',
    textClass: 'text-[#14b8a6]',
  },
  [GameSide.Seventh]: {
    color: '#a3e635',
    pale: '#d9f99d',
    varClass: '[--side-color:#a3e635]',
    textClass: 'text-[#a3e635]',
  },
  [GameSide.Eighth]: {
    color: '#e2e8f0',
    pale: '#f8fafc',
    varClass: '[--side-color:#e2e8f0]',
    textClass: 'text-[#e2e8f0]',
  },
};

/** False for a unit whose side is missing, which the turn order lists as
 * unassigned. */
export function isExtraSide(side: GameSide): side is ExtraSide {
  return side in EXTRA_SIDE_LOOKS;
}

/** A side's colour, given what this place paints the first two. */
export function sideColor(
  side: GameSide,
  player: string,
  opponent: string,
): string {
  if (isExtraSide(side)) return EXTRA_SIDE_LOOKS[side].color;
  return side === GameSide.Player ? player : opponent;
}

/** Alpha, Bravo, ... by seat, as the lobby names them. */
export function freeForAllName(side: GameSide): string {
  return SIDE_NAMES[ALL_GAME_SIDES.indexOf(side)] ?? side;
}

/**
 * A side's name. `sides` are the battle's (`battleSides(units)`): in a
 * free-for-all every side is named, so a reader can tell the enemies apart.
 * A third side or later is only ever in a free-for-all.
 */
export function sideName(
  side: GameSide,
  sides: readonly GameSide[] = [],
  [player, opponent]: readonly [string, string] = ['Player', 'Opponent'],
): string {
  if (isFreeForAll(sides) || isExtraSide(side)) return freeForAllName(side);
  return side === GameSide.Player ? player : opponent;
}

/** What the lobby calls the sides, where the battle had one. */
export type LobbySideNames = Readonly<Partial<Record<GameSide, string>>>;

/** A side by its lobby name, else by {@link sideName}. */
export function lobbySideName(
  side: GameSide,
  sides?: readonly GameSide[],
  names?: LobbySideNames,
): string {
  return names?.[side] ?? sideName(side, sides);
}

/** As a seated viewer reads it: their own word, else which enemy. A null
 * viewer has no seat and reads the side's name. */
export function relativeSideName(
  side: GameSide,
  viewer: GameSide | null,
  sides: readonly GameSide[],
  own: string,
  enemy: string,
): string {
  if (viewer === null) return sideName(side, sides);
  if (side === viewer) return own;
  return isFreeForAll(sides) || isExtraSide(side)
    ? freeForAllName(side)
    : enemy;
}

/** The side in a map label's spoken name. */
export function spokenSide(
  side: GameSide,
  viewer: GameSide | null,
  sides: readonly GameSide[],
): string {
  return relativeSideName(side, viewer, sides, 'allied', 'opposing');
}
