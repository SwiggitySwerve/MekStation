/** Side identities and their presentation. Only the latter follows the viewer. */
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

const SIDE_LOOK = {
  allied: 'bg-tactical-allied',
  opposing: 'bg-tactical-opposing',
  side: 'bg-(--side-color)',
} as const;

export interface ISideLook {
  readonly paint: GameSide;
  readonly tone: 'allied' | 'opposing' | 'side';
  readonly ink: string;
  readonly textClass: string;
  readonly fillClass: string;
  readonly markClass: string;
  readonly varClass: string;
  readonly badgeClass: string;
}

/**
 * Teams share a GameSide. Swap only the viewer's paint and Alpha's. The
 * same swap works for two sides and a free-for-all, even when a renderer
 * sees only one token. Names and letters always use the actual side.
 */
export function sideLook(side: GameSide, viewer: GameSide | null): ISideLook {
  const paint =
    side === viewer
      ? GameSide.Player
      : side === GameSide.Player
        ? (viewer ?? side)
        : side;
  if (isExtraSide(paint)) {
    const extra = EXTRA_SIDE_LOOKS[paint];
    return {
      paint,
      tone: 'side',
      ink: extra.color,
      textClass: extra.textClass,
      fillClass: SIDE_LOOK.side,
      markClass: SIDE_LOOK.side,
      varClass: extra.varClass,
      badgeClass: `${extra.varClass} border-(--side-color)/40 bg-(--side-color)/10 text-(--side-color)`,
    };
  }
  return paint === GameSide.Player ? ALLIED : OPPOSING;
}

const ALLIED = {
  paint: GameSide.Player,
  tone: 'allied',
  ink: 'var(--tactical-allied)',
  textClass: 'text-tactical-allied',
  badgeClass:
    'border-tactical-allied/40 bg-tactical-allied/10 text-tactical-allied',
  fillClass: SIDE_LOOK.allied,
  markClass: `${SIDE_LOOK.allied} rounded-full`,
  varClass: '',
} as const;
const OPPOSING = {
  paint: GameSide.Opponent,
  tone: 'opposing',
  ink: 'var(--tactical-opposing)',
  textClass: 'text-tactical-opposing',
  badgeClass:
    'border-tactical-opposing/40 bg-tactical-opposing/10 text-tactical-opposing',
  fillClass: SIDE_LOOK.opposing,
  markClass: `${SIDE_LOOK.opposing} rotate-45`,
  varClass: '',
} as const;

/** Each renderer has its own shades, indexed by the resolved palette key. */
export function sideColor(
  paint: GameSide,
  allied: string,
  opposing: string,
): string {
  if (isExtraSide(paint)) return EXTRA_SIDE_LOOKS[paint].color;
  return paint === GameSide.Player ? allied : opposing;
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
