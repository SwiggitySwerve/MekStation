/**
 * Bombs of an aircraft: what it may carry, and where it may drop them. MegaMek
 * 48fcb2f64. `bombBlast.ts` owns what they do, `bombAttack.ts` the order, and
 * `podWeapons.ts` the weapons carried in their place. No torpedo or Arrow IV
 * bombs.
 */
import type {
  BombingKind,
  IBombLoad,
  IHexCoordinate,
  IUnitGameState,
} from '@/types/gameplay';

import type { IAerospaceCombatState } from './state';

import { hexDistance, hexEquals } from '../hexMath';
import { hasQuirk, UNIT_QUIRK_IDS } from '../quirkModifiers/catalog';

/** Weapons on bomb points: they are fired, never dropped. */
export const POD_TYPES = [
  'rocketPod',
  'tagPod',
  'airToAirArrow',
  'lightAirToAir',
] as const satisfies readonly (keyof IBombLoad)[];
export type PodType = (typeof POD_TYPES)[number];
export type LoadType = keyof IBombLoad;
export type BombType = Exclude<LoadType, PodType>;
export const BOMB_TYPES: readonly BombType[] = [
  'he',
  'cluster',
  'laserGuided',
  'inferno',
  'thunder',
  'fuelAirSmall',
  'fuelAirLarge',
];
export const LOAD_TYPES: readonly LoadType[] = [...BOMB_TYPES, ...POD_TYPES];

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
  fuelAirSmall: {
    weaponId: 'bomb-fuel-air-small',
    weaponName: 'Small Fuel-Air Bomb',
    damage: 20,
  },
  fuelAirLarge: {
    weaponId: 'bomb-fuel-air-large',
    weaponName: 'Large Fuel-Air Bomb',
    damage: 30,
  },
} as const satisfies Record<BombType, unknown>;

/** A pod or missile as battles and stores name it. */
export const POD_ITEMS = {
  rocketPod: { weaponId: 'rocket-pod', weaponName: 'Rocket Launcher 10 Pod' },
  tagPod: { weaponId: 'tag-pod', weaponName: 'TAG Pod' },
  airToAirArrow: {
    weaponId: 'air-to-air-arrow',
    weaponName: 'Air-to-Air Arrow Missile',
  },
  lightAirToAir: {
    weaponId: 'light-air-to-air',
    weaponName: 'Light Air-to-Air Missile',
  },
} as const satisfies Record<PodType, unknown>;

/** Everything that goes on a bomb point, as the stores hold it. */
export const LOADS: Record<
  LoadType,
  { readonly weaponId: string; readonly weaponName: string }
> = { ...BOMBS, ...POD_ITEMS };

const BOMB_BATTLE_VALUES: Record<LoadType, number> = {
  he: 12,
  cluster: 13,
  laserGuided: 20,
  inferno: 16,
  thunder: 112,
  fuelAirSmall: 37,
  fuelAirLarge: 63,
  rocketPod: 18,
  tagPod: 0,
  airToAirArrow: 57,
  lightAirToAir: 17,
};

/** Bomb points one of them fills (BombType.java:60-79). */
const BOMB_POINTS: Record<LoadType, number> = {
  he: 1,
  cluster: 1,
  laserGuided: 1,
  inferno: 1,
  thunder: 1,
  fuelAirSmall: 1,
  fuelAirLarge: 2,
  rocketPod: 1,
  tagPod: 1,
  airToAirArrow: 5,
  lightAirToAir: 2,
};

export const isFuelAir = (type: BombType): boolean =>
  type === 'fuelAirSmall' || type === 'fuelAirLarge';

export const pointsOf = (type: LoadType): number => BOMB_POINTS[type];

const sumOver = (load: IBombLoad, each: Record<LoadType, number>): number =>
  LOAD_TYPES.reduce((sum, type) => sum + bombsOf(load, type) * each[type], 0);

/** The bomb points a load fills; `bombCount` counts its bombs. */
export const bombPoints = (load: IBombLoad): number =>
  sumOver(load, BOMB_POINTS);

/**
 * What a bomb does that goes off in the bay: its damage times its rack size
 * (BombType.java:486-804, AmmoMounted.java:89-91). No pod goes in one here.
 */
const DAMAGE_IN_BAY: Record<LoadType, number> = {
  he: 10,
  cluster: 5,
  laserGuided: 10,
  inferno: 5,
  thunder: 20,
  fuelAirSmall: 20,
  fuelAirLarge: 60,
  rocketPod: 0,
  tagPod: 0,
  airToAirArrow: 0,
  lightAirToAir: 0,
};

export const bombDamageInBay = (load: IBombLoad): number =>
  sumOver(load, DAMAGE_IN_BAY);

/** What a load adds to its aircraft's Battle Value (BVCalculator.java:1459-1480). */
export const bombBattleValue = (load: IBombLoad): number =>
  sumOver(load, BOMB_BATTLE_VALUES);

/** A dive starts between these altitudes (MMConstants.java:121-122). */
export const DIVE_BOMB_ALTITUDES = { min: 3, max: 5 } as const;

export function isBombing(kind: string): kind is BombingKind {
  return kind === 'dive-bomb' || kind === 'altitude-bomb';
}

export interface IBombDrop extends IBombLoad {
  readonly hex: IHexCoordinate;
}

type Carrier = Pick<IUnitGameState, 'combatState'> &
  Partial<Pick<IUnitGameState, 'unitQuirks'>>;

/** Bombs under the wings, which slow the aircraft, and in its bomb bay. */
export interface ILoadedBombs {
  readonly bombs?: IBombLoad;
  readonly bayBombs?: IBombLoad;
}

/** Bombs that leave a bomb bay in a turn (ComputeToHitIsImpossible.java:962-966). */
export const BAY_BOMBS_PER_TURN = 6;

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

/** Bombs or pods of one type in a load; none without a load. */
export const bombsOf = (load: IBombLoad | undefined, type: LoadType): number =>
  load?.[type] ?? 0;

/** A load from a count for each type; it names a later type only with some. */
export function bombLoad(count: (type: LoadType) => number): IBombLoad {
  const {
    he = 0,
    cluster = 0,
    ...later
  } = Object.fromEntries(
    LOAD_TYPES.map((type) => [type, count(type)] as const).filter(
      ([, some]) => some !== 0,
    ),
  );
  return { he, cluster, ...later };
}

/** Bombs and pods of a load. */
export function bombCount(load: IBombLoad): number {
  return LOAD_TYPES.reduce((sum, type) => sum + bombsOf(load, type), 0);
}

/** Both loads as one, or undefined for no bomb. */
export function allBombs({
  bombs,
  bayBombs,
}: ILoadedBombs): IBombLoad | undefined {
  const all = bombLoad(
    (type) => bombsOf(bombs, type) + bombsOf(bayBombs, type),
  );
  return bombCount(all) > 0 ? all : undefined;
}

export const isBomb = (type: LoadType): type is BombType =>
  BOMB_TYPES.some((bomb) => bomb === type);

/** All it still has on its bomb points and in its bay, or undefined. */
export const loadAboard = (unit: Carrier | undefined): IBombLoad | undefined =>
  allBombs(stateOf(unit) ?? {});

/** The bombs the aircraft can still drop, or undefined with none. */
export function carriedBombs(unit: Carrier | undefined): IBombLoad | undefined {
  const { bombs, bayBombs } = stateOf(unit) ?? {};
  return allBombs({
    bombs: bombLoad((type) => (isBomb(type) ? bombsOf(bombs, type) : 0)),
    bayBombs,
  });
}

/**
 * The bombs it can drop in one turn, or undefined for none: all under the
 * wings, and the first of its bay in the order of `BOMB_TYPES`.
 */
export function bombsForOneTurn(
  unit: Carrier | undefined,
): IBombLoad | undefined {
  const { bayBombs } = stateOf(unit) ?? {};
  const all = carriedBombs(unit);
  let doors = BAY_BOMBS_PER_TURN;
  return allBombs({
    bombs: bombLoad((type) => bombsOf(all, type) - bombsOf(bayBombs, type)),
    bayBombs: bombLoad((type) => {
      const out = Math.min(doors, bombsOf(bayBombs, type));
      doors -= out;
      return out;
    }),
  });
}

/** It is loaded before the battle, so only until its first flight. */
const mayStillLoad = ({
  flight,
  offMap,
  cameDown,
}: IAerospaceCombatState): boolean => !flight && !offMap && !cameDown;

/**
 * Bomb points the aircraft may still fill, with one `type` or with all: it is
 * loaded before the battle, so only its first flight takes a load, and in a
 * campaign no more than the stores hold. 0 for one that carries none.
 */
export function bombsToLoad(
  unit: Carrier | undefined,
  type?: LoadType,
): number {
  const state = stateOf(unit);
  if (!state || !mayStillLoad(state)) return 0;
  const { bombCapacity = 0, bombStock } = state;
  if (!bombStock) return bombCapacity;
  return Math.min(
    bombCapacity,
    type ? bombsOf(bombStock, type) * pointsOf(type) : bombPoints(bombStock),
  );
}

/**
 * Bomb points of its bomb bay that may still be filled, before its first flight only. The bay is
 * there with the Internal Bomb Bay quirk (Aero.java:633-635).
 */
export function bayBombsToLoad(unit: Carrier | undefined): number {
  const state = stateOf(unit);
  return state &&
    mayStillLoad(state) &&
    hasQuirk(unit?.unitQuirks ?? [], UNIT_QUIRK_IDS.INTERNAL_BOMB)
    ? (state.bayCapacity ?? 0)
    : 0;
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
  { bombs, bayBombs }: ILoadedBombs,
): string | undefined {
  if (!bombs && !bayBombs) return undefined;
  const state = stateOf(unit);
  const places = state && mayStillLoad(state) ? (state.bombCapacity ?? 0) : 0;
  const inBay = bayBombsToLoad(unit);
  if ((bombs && places === 0) || (bayBombs && inBay === 0))
    return 'It takes no bombs aboard now';
  if (
    [bombs, bayBombs].some((load) =>
      LOAD_TYPES.map((type) => bombsOf(load, type)).some(
        (count) => !Number.isInteger(count) || count < 0,
      ),
    )
  )
    return 'Invalid number of bombs';
  if (POD_TYPES.some((type) => bombsOf(bayBombs, type) > 0))
    return 'Weapons go under its wings, not in the bomb bay';
  if (bombs && bombPoints(bombs) > places)
    return `It carries ${places} bomb points at most`;
  if (bayBombs && bombPoints(bayBombs) > inBay)
    return `Its bomb bay holds ${inBay} bomb points at most`;
  const stock = bombsInStores(unit);
  const short =
    stock &&
    LOAD_TYPES.find(
      (type) =>
        bombsOf(bombs, type) + bombsOf(bayBombs, type) > bombsOf(stock, type),
    );
  return short
    ? `The stores hold ${bombsOf(stock, short)} of its ${LOADS[short].weaponName}s`
    : undefined;
}

/** The aircraft with these bombs aboard; those outside slow it (`state.ts`). */
export function withBombs<T extends Carrier>(
  unit: T,
  { bombs, bayBombs }: ILoadedBombs,
): T {
  const state = stateOf(unit);
  return state && (bombs || bayBombs)
    ? withState(unit, {
        ...state,
        ...(bombs && { bombs }),
        ...(bayBombs && { bayBombs }),
      })
    : unit;
}

/**
 * The units after `loaderId` took `load` out of the campaign's stores: every
 * aircraft of its side finds that many fewer there.
 */
export function withStoresLoaded<
  T extends Carrier & Pick<IUnitGameState, 'side'>,
>(
  units: Readonly<Record<string, T>>,
  loaderId: string,
  load: ILoadedBombs | undefined,
): Readonly<Record<string, T>> {
  const loader = units[loaderId];
  const bombs = allBombs(load ?? {});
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

/**
 * The aircraft with one bomb fewer: one that slows it while it has one of the
 * type, then one of its bay. MegaMek lets the player pick between the two.
 */
export function withBombDropped<T extends Carrier>(
  unit: T,
  weaponId: string,
): T {
  const state = stateOf(unit);
  const type = BOMB_TYPES.find((each) => BOMBS[each].weaponId === weaponId);
  if (!state || !type) return unit;
  const { bombs, bayBombs, flight } = state;
  if (bombs && bombsOf(bombs, type) > 0)
    return withBombs(unit, {
      bombs: { ...bombs, [type]: bombsOf(bombs, type) - 1 },
    });
  return bayBombs && bombsOf(bayBombs, type) > 0
    ? withState(unit, {
        ...state,
        bayBombs: { ...bayBombs, [type]: bombsOf(bayBombs, type) - 1 },
        ...(flight && { flight: { ...flight, bayOpened: true as const } }),
      })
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
  const dropped = bombLoad((type) =>
    drops.reduce((sum, drop) => sum + bombsOf(drop, type), 0),
  );
  if (
    LOAD_TYPES.some((type) => bombsOf(dropped, type) > bombsOf(carried, type))
  )
    return 'It does not carry that many bombs';
  const outOfBay = BOMB_TYPES.reduce(
    (sum, type) =>
      sum + Math.max(0, bombsOf(dropped, type) - bombsOf(state.bombs, type)),
    0,
  );
  return outOfBay > BAY_BOMBS_PER_TURN
    ? `No more than ${BAY_BOMBS_PER_TURN} bombs leave its bomb bay in a turn`
    : undefined;
}
