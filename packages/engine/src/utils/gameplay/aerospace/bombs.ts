/**
 * Bombs of an aircraft: what it may carry, and where it may drop them. MegaMek
 * 48fcb2f64. `bombBlast.ts` owns what they do, `bombAttack.ts` the order. No
 * fuel-air, torpedo or Arrow IV bombs.
 */
import type {
  BombingKind,
  IBombLoad,
  IHexCoordinate,
  IUnitGameState,
} from '@/types/gameplay';

import type { IAerospaceCombatState } from './state';

import { hexDistance, hexEquals } from '../hexMath';

export type BombType = keyof IBombLoad;
export const BOMB_TYPES: readonly BombType[] = [
  'he',
  'cluster',
  'laserGuided',
  'inferno',
  'thunder',
];

/** A bomb as its shots are recorded (BombType.java:486-651). */
export const BOMBS = {
  he: { weaponId: 'bomb-he', weaponName: 'HE Bomb', damage: 10 },
  cluster: { weaponId: 'bomb-cluster', weaponName: 'Cluster Bomb', damage: 5 },
  laserGuided: {
    weaponId: 'bomb-laser-guided',
    weaponName: 'Laser-Guided Bomb',
    damage: 10,
  },
  // Its harm is that of inferno missiles (`infernoBomb.ts`).
  inferno: { weaponId: 'bomb-inferno', weaponName: 'Inferno Bomb', damage: 0 },
  // It lays mines (`thunderMines.ts`).
  thunder: { weaponId: 'bomb-thunder', weaponName: 'Thunder Bomb', damage: 0 },
} as const satisfies Record<BombType, unknown>;

const BOMB_BATTLE_VALUES: Record<BombType, number> = {
  he: 12,
  cluster: 13,
  laserGuided: 20,
  inferno: 16,
  thunder: 112,
};

/** What a load adds to its aircraft's Battle Value (BVCalculator.java:1459-1480). */
export const bombBattleValue = (load: IBombLoad): number =>
  BOMB_TYPES.reduce(
    (sum, type) => sum + bombsOf(load, type) * BOMB_BATTLE_VALUES[type],
    0,
  );

/** A dive starts between these altitudes (MMConstants.java:121-122). */
export const DIVE_BOMB_ALTITUDES = { min: 3, max: 5 } as const;

export function isBombing(kind: string): kind is BombingKind {
  return kind === 'dive-bomb' || kind === 'altitude-bomb';
}

export interface IBombDrop extends IBombLoad {
  readonly hex: IHexCoordinate;
}

type Carrier = Pick<IUnitGameState, 'combatState'>;

function stateOf(unit: Carrier | undefined): IAerospaceCombatState | undefined {
  return unit?.combatState?.kind === 'aero'
    ? unit.combatState.state
    : undefined;
}

function withState<T extends Carrier>(
  unit: T,
  state: IAerospaceCombatState,
): T {
  return { ...unit, combatState: { kind: 'aero' as const, state } };
}

/** Bombs of one type in a load; none without a load. */
export const bombsOf = (load: IBombLoad | undefined, type: BombType): number =>
  load?.[type] ?? 0;

/** A load from a count for each type; it names a later type only with some. */
export function bombLoad(count: (type: BombType) => number): IBombLoad {
  const {
    he = 0,
    cluster = 0,
    ...later
  } = Object.fromEntries(
    BOMB_TYPES.map((type) => [type, count(type)] as const).filter(
      ([, some]) => some !== 0,
    ),
  );
  return { he, cluster, ...later };
}

/** Bombs of a load; each fills one bomb point. */
export function bombCount(load: IBombLoad): number {
  return BOMB_TYPES.reduce((sum, type) => sum + bombsOf(load, type), 0);
}

/** The bombs the aircraft still carries, or undefined with none. */
export function carriedBombs(unit: Carrier | undefined): IBombLoad | undefined {
  const bombs = stateOf(unit)?.bombs;
  return bombs && bombCount(bombs) > 0 ? bombs : undefined;
}

/**
 * Bombs the aircraft may still take aboard, of one `type` or of all: it is
 * loaded before the battle, so only its first flight takes a load, and in a
 * campaign no more than the stores hold. 0 for one that carries none.
 */
export function bombsToLoad(
  unit: Carrier | undefined,
  type?: BombType,
): number {
  const state = stateOf(unit);
  if (!state || state.flight || state.offMap) return 0;
  const { bombCapacity = 0, bombStock } = state;
  if (!bombStock) return bombCapacity;
  return Math.min(
    bombCapacity,
    type ? bombsOf(bombStock, type) : bombCount(bombStock),
  );
}

/** What the campaign's stores have left, where a battle counts them. */
export function bombsInStores(
  unit: Carrier | undefined,
): IBombLoad | undefined {
  return stateOf(unit)?.bombStock;
}

/** Why the aircraft cannot take off with this load. */
export function loadBlockedReason(
  unit: Carrier,
  bombs: IBombLoad,
): string | undefined {
  const places = bombsToLoad(unit);
  if (places === 0) return 'It takes no bombs aboard now';
  if (
    BOMB_TYPES.map((type) => bombsOf(bombs, type)).some(
      (count) => !Number.isInteger(count) || count < 0,
    )
  )
    return 'Invalid number of bombs';
  const short = BOMB_TYPES.find(
    (type) => bombsOf(bombs, type) > bombsToLoad(unit, type),
  );
  if (short && bombCount(bombs) <= places)
    return `The stores hold ${bombsToLoad(unit, short)} of its ${BOMBS[short].weaponName}s`;
  return bombCount(bombs) > places
    ? `It carries ${places} bombs at most`
    : undefined;
}

/** The aircraft with `bombs` aboard; it is slower for them (`state.ts`). */
export function withBombs<T extends Carrier>(
  unit: T,
  bombs: IBombLoad | undefined,
): T {
  const state = stateOf(unit);
  return state && bombs ? withState(unit, { ...state, bombs }) : unit;
}

/**
 * The units after `loaderId` took `bombs` out of the campaign's stores: every
 * aircraft of its side finds that many fewer there.
 */
export function withStoresLoaded<
  T extends Carrier & Pick<IUnitGameState, 'side'>,
>(
  units: Readonly<Record<string, T>>,
  loaderId: string,
  bombs: IBombLoad | undefined,
): Readonly<Record<string, T>> {
  const loader = units[loaderId];
  if (!bombs || !stateOf(loader)?.bombStock) return units;
  return Object.fromEntries(
    Object.entries(units).map(([id, unit]) => {
      const state = stateOf(unit);
      const stock = state?.bombStock;
      if (!state || !stock || unit.side !== loader?.side) return [id, unit];
      const left = bombLoad((type) =>
        Math.max(0, bombsOf(stock, type) - bombsOf(bombs, type)),
      );
      return [id, withState(unit, { ...state, bombStock: left })];
    }),
  );
}

/** The aircraft with one bomb fewer. */
export function withBombDropped<T extends Carrier>(
  unit: T,
  weaponId: string,
): T {
  const bombs = carriedBombs(unit);
  const type = BOMB_TYPES.find((each) => BOMBS[each].weaponId === weaponId);
  return bombs && type && bombsOf(bombs, type) > 0
    ? withBombs(unit, { ...bombs, [type]: bombsOf(bombs, type) - 1 })
    : unit;
}

/** The aircraft as it makes a bombing run, which a dive pays for in height. */
export function withBombingRun<T extends Carrier>(
  unit: T,
  bombed: BombingKind,
): T {
  const state = stateOf(unit);
  return state?.flight
    ? withState(unit, { ...state, flight: { ...state.flight, bombed } })
    : unit;
}

/**
 * Why the aircraft cannot drop its bombs so: only on hexes it flew over, from
 * a dive on one hex, from level flight on hexes that hang together and none
 * twice (ComputeToHitIsImpossible.java:1375-1435).
 */
export function bombingBlockedReason(
  unit: Carrier,
  kind: BombingKind,
  drops: readonly IBombDrop[],
): string | undefined {
  const state = stateOf(unit);
  if (!state?.flight || state.flight.path.length === 0 || state.altitude < 1)
    return 'Only an aircraft that has flown this turn drops bombs';
  if (state.spheroid) return 'A spheroid cannot bomb';
  const carried = carriedBombs(unit);
  if (!carried) return 'It has no bombs';
  if (kind === 'dive-bomb') {
    const { min, max } = DIVE_BOMB_ALTITUDES;
    if (state.altitude < min || state.altitude > max)
      return `A dive starts at altitude ${min} to ${max}`;
    if (drops.length > 1) return 'A dive bombs one hex';
  }
  if (drops.length === 0 || drops.some((drop) => bombCount(drop) === 0))
    return 'No bomb chosen for a hex';
  const { path } = state.flight;
  for (const [index, { hex }] of drops.entries()) {
    if (!path.some((flown) => hexEquals(flown, hex)))
      return 'It has not flown over that hex';
    const before = drops.slice(0, index);
    if (before.some((drop) => hexEquals(drop.hex, hex)))
      return 'It bombs that hex already';
    if (index > 0 && !before.some((drop) => hexDistance(drop.hex, hex) === 1))
      return 'The bombed hexes must lie next to each other';
  }
  return BOMB_TYPES.some(
    (type) =>
      drops.reduce((sum, drop) => sum + bombsOf(drop, type), 0) >
      bombsOf(carried, type),
  )
    ? 'It does not carry that many bombs'
    : undefined;
}
