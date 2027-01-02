/**
 * Whole mixed forces on generated river valleys, and on ground with ramparts and
 * bunkers, started with the wish for dry, open ground.
 */
import type { MapSide } from '@/types/battlefield/Battlefield';

import {
  GameSide,
  type IGameCreatedPayload,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { TRIAL_SITES, trialSite } from '../battlefield/__tests__/trialSites';
import { siteProfile } from '../battlefield/climate';
import {
  generateBattlefield,
  GENERATOR_VERSION,
} from '../battlefield/generate';
import { worksRefusal } from '../battlefield/pairs';
import { hexagonOf, sizeOf } from '../boardShape';
import { readBattleDeployment } from '../deployPlacement';
import { startRowOf } from '../deployRows';
import { createGameSession } from '../gameSessionCore';
import { getHex } from '../hexGrid';
import { coordToKey, hexesInRange, hexNeighbors } from '../hexMath';
import { RECTANGLE_SIZES, SUPPORTED_MAP_RADII } from '../mapRadii';
import { getMovementStepCostBreakdown } from '../movement/calculations';
import {
  createGridFromHexTerrain,
  createGridWithTerrain,
} from '../sessionTerrain';
import { startNeeds, unitsWithoutStart } from '../startHexes';

/** How a unit that is asked for its way out moves. */
type Motive = 'walk' | 'tracked' | 'wheeled' | 'hover';

/** Maps tried for each size. */
const MAPS = 5;

const vehicle = (motionType: GroundMotionType) => ({
  unitType: UnitType.VEHICLE,
  motionType,
  vehicleInit: { motionType, originalCruiseMP: 4, armor: {}, structure: {} },
});
const KINDS: readonly Partial<IGameUnit>[] = [
  { unitType: UnitType.BATTLEMECH },
  vehicle(GroundMotionType.TRACKED),
  vehicle(GroundMotionType.WHEELED),
  vehicle(GroundMotionType.HOVER),
  {
    unitType: UnitType.BATTLE_ARMOR,
    movementMode: 'walk',
    battleArmorInit: { squadSize: 4, armorPointsPerTrooper: 5 },
  },
];
/** 12 a side; the last of each side is a boat, with or without water. */
const FORCES: readonly IGameUnit[] = [
  GameSide.Player,
  GameSide.Opponent,
].flatMap((side) =>
  Array.from(
    { length: 12 },
    (_, index): IGameUnit => ({
      id: `${side}${index}`,
      name: 'u',
      side,
      unitRef: 'x',
      pilotRef: 'x',
      gunnery: 4,
      piloting: 5,
      ...(index === 11
        ? vehicle(GroundMotionType.NAVAL)
        : KINDS[index % KINDS.length]),
    }),
  ),
);

const isOpen = (grid: IHexGrid, hex: IHexCoordinate) =>
  !/water|woods|jungle/.test(getHex(grid, hex)?.terrain ?? '');

/** The hexes a unit can walk or drive to from `from`. */
function driven(grid: IHexGrid, from: IHexCoordinate, motive: Motive) {
  const enters = (to: IHexCoordinate, at?: IHexCoordinate) =>
    getHex(grid, to) !== undefined &&
    getMovementStepCostBreakdown(grid, to, motive, at).blockedReason ===
      undefined;
  const reached = new Map(enters(from) ? [[coordToKey(from), from]] : []);
  for (const hex of reached.values())
    for (const next of hexNeighbors(hex))
      if (!reached.has(coordToKey(next)) && enters(next, hex))
        reached.set(coordToKey(next), next);
  return reached;
}

/** Half of the largest connected ground. */
function goodPart(grid: IHexGrid, motive: Motive) {
  const seen = new Set<string>();
  let largest = 0;
  for (const { coord } of grid.hexes.values()) {
    if (seen.has(coordToKey(coord))) continue;
    const ground = driven(grid, coord, motive);
    for (const key of ground.keys()) seen.add(key);
    largest = Math.max(largest, ground.size);
  }
  return largest / 2;
}

it.each([
  // Jest hands its `done` to a row that is shorter than the parameters.
  ...SUPPORTED_MAP_RADII.map(
    (radius) => ['valley', 'river', radius, undefined] as const,
  ),
  ...SUPPORTED_MAP_RADII.map(
    (radius) => ['plain', 'none', radius, 'south'] as const,
  ),
  ...SUPPORTED_MAP_RADII.filter(
    (radius) =>
      !worksRefusal(
        { landform: 'hills', settlement: 'none' },
        hexagonOf(radius),
      ),
  ).map((radius) => ['hills', 'lake', radius, 'north'] as const),
])(
  'starts whole forces of 12 on open ground: %s %s, radius %i, ramparts %s',
  (landform, water, radius, holder?: MapSide) => {
    const site = trialSite(landform, water, { woods: 'usual', hills: 'usual' });
    // A boat has no start on dry ground, and may then share its hex.
    const fielded = FORCES.filter(
      ({ motionType }) =>
        water !== 'none' || motionType !== GroundMotionType.NAVAL,
    );
    const faults: string[] = [];
    let maps = 0;
    for (let seed = 1; seed <= MAPS; seed++) {
      const made = generateBattlefield({
        site,
        seed,
        radius,
        ...(holder && { works: { kind: 'ramparts', holder } }),
      });
      if (!made.ok) continue;
      maps += 1;
      const grid = createGridFromHexTerrain(radius, made.battlefield.hexes);
      const create = (
        forces: readonly IGameUnit[],
        hexTerrain?: typeof made.battlefield.hexes,
      ) =>
        createGameSession(
          {
            mapRadius: radius,
            turnLimit: 0,
            victoryConditions: ['elimination'],
            optionalRules: [],
          },
          forces,
          { hexTerrain, preferOpenStarts: true },
        );
      // Without ground nothing moves but into ranks.
      const asked = readBattleDeployment(
        create(fielded).events[0]!.payload as IGameCreatedPayload,
      ).placements;
      const session = create(fielded, made.battlefield.hexes);
      const units = fielded.map(({ id }) => session.currentState.units[id]!);
      const stranded = new Set(
        unitsWithoutStart(
          session.events[0]!.payload as IGameCreatedPayload,
        ).map(({ id }) => id),
      );
      const taken = new Set(units.map(({ position }) => coordToKey(position)));
      if (taken.size !== units.length) faults.push(`${seed}: shared hex`);
      // A shut-in vehicle's first hex is held for it until it has moved.
      const held = new Set(
        units.flatMap((state, at) => {
          const { position } = asked[at]!;
          const { allows } = startNeeds(grid, fielded[at]!, state);
          return allows(position) ? [coordToKey(position)] : [];
        }),
      );
      const goods = new Map<string, number>();
      units.forEach((state, at) => {
        const unit = fielded[at]!;
        const from = asked[at]!.position;
        const name = `${seed}: ${unit.id} ${unit.motionType ?? unit.unitType}`;
        if (state.position.r * from.r <= 0) faults.push(`${name} crossed`);
        if (unit.motionType === GroundMotionType.NAVAL) {
          const { allows } = startNeeds(grid, unit, state);
          // Named exactly when its rule refuses where it stands, and only
          // when its side of the map has no hex left for it.
          if (stranded.has(unit.id) === allows(state.position))
            faults.push(`${name} named wrongly`);
          const free = [...grid.hexes.values()].find(
            ({ coord }) =>
              coord.r * from.r > 0 &&
              !taken.has(coordToKey(coord)) &&
              !held.has(coordToKey(coord)) &&
              allows(coord),
          );
          if (stranded.has(unit.id) && free)
            faults.push(`${name} stranded, ${coordToKey(free.coord)} free`);
          return;
        }
        if (stranded.has(unit.id)) faults.push(`${name} stranded`);
        const needs = startNeeds(grid, unit, state);
        const motive = (
          unit.unitType === UnitType.BATTLEMECH
            ? 'walk'
            : unit.motionType?.toLowerCase()
        ) as Motive | undefined;
        // Troops may start in a bunker, nothing else fits.
        if (
          unit.unitType !== UnitType.BATTLE_ARMOR &&
          getHex(grid, state.position)?.terrain.includes('building')
        )
          faults.push(`${name} in a bunker`);
        let good = 0;
        if (motive) {
          good = goods.get(motive) ?? goodPart(grid, motive);
          goods.set(motive, good);
        }
        const getsAway = (hex: IHexCoordinate) =>
          !motive || driven(grid, hex, motive).size >= good;
        if (!getsAway(state.position)) faults.push(`${name} shut in`);
        if (isOpen(grid, state.position)) return;
        const free = hexesInRange(from, 3).find(
          (hex) =>
            getHex(grid, hex) !== undefined &&
            hex.r * from.r > 0 &&
            !taken.has(coordToKey(hex)) &&
            !held.has(coordToKey(hex)) &&
            isOpen(grid, hex) &&
            needs.allows(hex) &&
            getsAway(hex),
        );
        if (free)
          faults.push(`${name} wet or wooded, ${coordToKey(free)} free`);
      });
    }
    expect(maps).toBeGreaterThan(0);
    expect(faults).toEqual([]);
  },
  600_000,
);

type Recipe = Parameters<typeof generateBattlefield>[0];

/** An opening of `count` units of one kind a side on the map of a recipe. */
function openOn(
  { radius, halfWidth, ...rest }: Recipe,
  count: number,
  kind: Partial<IGameUnit> = KINDS[0]!,
) {
  const made = generateBattlefield({ ...rest, radius, halfWidth });
  if (!made.ok) throw new Error(made.faults[0]!.text);
  const { hexes } = made.battlefield;
  const size = sizeOf({ radius, halfWidth });
  const grid = createGridWithTerrain(size, hexes);
  const { currentState, events } = createGameSession(
    {
      mapRadius: size.radius,
      mapHalfWidth: size.halfWidth,
      ...(halfWidth !== undefined && {
        deployRow: startRowOf('player', size),
      }),
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [GameSide.Player, GameSide.Opponent].flatMap((side) =>
      Array.from({ length: count }, (_, index) => ({
        ...FORCES[0]!,
        ...kind,
        id: `${side}${index}`,
        side,
      })),
    ),
    { hexTerrain: hexes, preferOpenStarts: true },
  );
  expect(unitsWithoutStart(events[0]!.payload as IGameCreatedPayload)).toEqual(
    [],
  );
  const starts = Object.values(currentState.units).map(({ position }) => ({
    position,
    level: getHex(grid, position)!.elevation,
  }));
  return { player: starts.slice(0, count), opponent: starts.slice(count) };
}
const levelsOf = (starts: readonly { readonly level: number }[]) =>
  starts.map(({ level }) => level);

const LONG_MOUNTAIN = {
  site: TRIAL_SITES.mountain_side!.none!,
  ...RECTANGLE_SIZES.long,
};

it.each([
  [4, [20_019, 20_021, 20_045, 20_093, 20_192, 20_326]],
  [12, [20_026, 20_061, 20_062, 20_093]],
])(
  'starts none of %i a side on the top of a mountain side',
  (count, numbers) => {
    // The shelf ends at level 5; what is higher is the wall.
    for (const seed of numbers) {
      const { player, opponent } = openOn({ ...LONG_MOUNTAIN, seed }, count);
      expect(Math.max(...levelsOf([...player, ...opponent]))).toBeLessThan(6);
    }
  },
);

it('moves a vehicle that is shut in down the mountain, not up', () => {
  const strikers = openOn(
    { ...LONG_MOUNTAIN, seed: 20_103 },
    4,
    vehicle(GroundMotionType.WHEELED),
  );
  const saracens = openOn(
    {
      site: siteProfile(
        undefined,
        465,
        { landform: 'mountain_side' },
        RECTANGLE_SIZES.long,
      ),
      seed: 465,
      ...RECTANGLE_SIZES.long,
    },
    4,
    vehicle(GroundMotionType.HOVER),
  );
  for (const force of [...Object.values(strikers), ...Object.values(saracens)])
    expect(Math.max(...levelsOf(force))).toBeLessThan(6);
});

it('leaves a force on a hexagon partly on the rim of a canyon', () => {
  const { player, opponent } = openOn(
    { site: TRIAL_SITES.canyon!.dry_bed!, seed: 109, radius: 12 },
    4,
  );
  const of = (starts: typeof player) =>
    starts.map(({ position: { q, r }, level }) => [q, r, level]);
  expect([of(player), of(opponent)]).toEqual([
    [
      [-2, 5, 1],
      [-1, 5, 0],
      [0, 5, 0],
      [1, 5, 1],
    ],
    [
      [-2, -5, 7],
      [-1, -5, 7],
      [0, -5, 1],
      [1, -5, 0],
    ],
  ]);
});

it('measures each side by its own force', () => {
  const { player, opponent } = openOn({ ...LONG_MOUNTAIN, seed: 118 }, 4);
  // The places are on levels 4, 0, 0, 1 and 4, 1, 1, 1: the limits are 3 and 4.
  expect(Math.max(...levelsOf(player))).toBeLessThan(4);
  expect(opponent[0]!.level).toBe(4);
});
