/**
 * Mine dispensers of battle armor, vehicles and 'Mechs: what a unit has left
 * and which order it may be given. The mines themselves are laid in
 * `mineLaying.ts`. Rules: mineDispensers.RULES.md.
 */
import type {
  IGameState,
  IMineDispenser,
  IRepresentedMinefieldState,
  IUnitGameState,
  UnitOrder,
} from '@/types/gameplay';

import { GamePhase } from '@/types/gameplay';

import { swarmHostId } from '../battlearmor/swarm';
import { coordToKey } from '../hexMath';
import { getUnitOperability } from '../unitOperability';
import { MOST_DENSITY } from './scatteredMines';

/** Loads of a dispenser (MiscType.java, `F_MINE` and `F_VEHICLE_MINE_DISPENSER`). */
export const LOADS_PER_DISPENSER = 2;

const MINE_LAYING_ORDERS = [
  'lay-mines',
  'lay-mines-after-move',
] as const satisfies readonly UnitOrder[];

export type MineLayingOrder = (typeof MINE_LAYING_ORDERS)[number];

export function isMineLayingOrder(order: UnitOrder): order is MineLayingOrder {
  return (MINE_LAYING_ORDERS as readonly UnitOrder[]).includes(order);
}

const plain = (name: string): string =>
  name
    .replace(/\([^)]*\)|:omni$/gi, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** A space mine dispenser is another weapon and does not count. */
export function isMineDispenserName(name: string): boolean {
  return /^(?:is)?(?:ba|vehicular)minedispenser$/.test(plain(name));
}

/** The dispensers still there with a load left, by their place in the list. */
function loadedDispensers(unit: IUnitGameState): readonly number[] {
  const lost = new Set(
    [
      ...unit.destroyedLocations,
      ...(unit.combatState?.kind === 'vehicle'
        ? unit.combatState.state.destroyedLocations
        : []),
    ].map(plain),
  );
  /** Dispensers hit in each location; the fullest are taken to be left. */
  const hits = new Map<string, number>();
  for (const [location, slots] of Object.entries(
    unit.criticalSlotManifest ?? {},
  ))
    hits.set(
      plain(location),
      slots.filter(
        (slot) =>
          (slot.destroyed || slot.missing || slot.breached) &&
          isMineDispenserName(slot.componentName),
      ).length,
    );
  return (unit.mineDispensers ?? []).flatMap(({ location, loads }, index) => {
    const place = plain(location);
    if (lost.has(place) || unit.structure[location] === 0) return [];
    const broken = hits.get(place) ?? 0;
    if (broken > 0) hits.set(place, broken - 1);
    return broken > 0 || loads <= 0 ? [] : [index];
  });
}

/** Loads of mines the unit can still lay. */
export function mineLoadsLeft(unit: IUnitGameState): number {
  return loadedDispensers(unit).reduce(
    (sum, index) => sum + (unit.mineDispensers?.[index]?.loads ?? 0),
    0,
  );
}

/** Whether the unit's side has been shown this field. */
function isKnownTo(
  { hidden, revealed, detectedBySides }: IRepresentedMinefieldState,
  { side }: IUnitGameState,
): boolean {
  return !hidden || revealed === true || !!detectedBySides?.includes(side);
}

/**
 * Whether the field its side knows of in the unit's hex takes no more mines. A
 * field it does not know of must not show by a missing order.
 */
function isKnownFull(state: IGameState, unit: IUnitGameState): boolean {
  const field = state.minefields?.[coordToKey(unit.position)];
  if (!field || field.detonated || !isKnownTo(field, unit)) return false;
  return (
    (field.type ?? 'conventional') !== 'conventional' ||
    (field.density ?? field.damagePerLeg) >= MOST_DENSITY
  );
}

/** Whether the unit may be given the order in its movement turn. */
export function mayOrderMineLaying(
  state: IGameState,
  unit: IUnitGameState,
  order: MineLayingOrder,
): boolean {
  if (
    state.phase !== GamePhase.Movement ||
    unit.minelaying === 'laid' ||
    !getUnitOperability(unit).canAct ||
    swarmHostId(unit) !== undefined ||
    mineLoadsLeft(unit) === 0
  )
    return false;
  return order === 'lay-mines'
    ? // The first step of its move, or no step at all (MoveStep.java:3000-3020).
      !unit.movingOnAfterFall && !isKnownFull(state, unit)
    : true;
}

/** The unit after an order; the second order given again is taken back. */
export function afterMineLayingOrder(
  unit: IUnitGameState,
  order: MineLayingOrder,
): IUnitGameState {
  if (order === 'lay-mines-after-move')
    return {
      ...unit,
      minelaying: unit.minelaying === 'ordered' ? undefined : 'ordered',
    };
  const [used] = loadedDispensers(unit);
  return {
    ...unit,
    minelaying: 'laid',
    mineDispensers: unit.mineDispensers?.map(
      (dispenser, index): IMineDispenser =>
        index === used
          ? { ...dispenser, loads: dispenser.loads - 1 }
          : dispenser,
    ),
  };
}

/** A unit that laid mines does not fire (ComputeToHitIsImpossible.java:334). */
export function mineLayingBlockedReason(
  unit: Pick<IUnitGameState, 'minelaying'>,
): string | undefined {
  return unit.minelaying === 'laid'
    ? 'A unit that laid mines this turn cannot fire'
    : undefined;
}

/** What is left, for the unit's details. */
export function mineLayingStatus(unit: IUnitGameState): readonly string[] {
  if (!unit.mineDispensers?.length) return [];
  const left = mineLoadsLeft(unit);
  return [
    `Mine Dispensers: ${left} ${left === 1 ? 'load' : 'loads'} left`,
    ...(unit.minelaying === 'laid' ? ['Laid mines this turn'] : []),
    ...(unit.minelaying === 'ordered' ? ['Lays mines after its move'] : []),
  ];
}
