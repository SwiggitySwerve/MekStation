/**
 * Whole mixed forces on generated river valleys, started with the wish for dry,
 * open ground.
 */
import {
  GameSide,
  type IGameCreatedPayload,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  generateBattlefield,
  GENERATOR_VERSION,
} from '../battlefield/generate';
import { trialSite } from '../battlefield/trialSites';
import { readBattleDeployment } from '../deployPlacement';
import { createGameSession } from '../gameSessionCore';
import { getHex } from '../hexGrid';
import { coordToKey, hexesInRange, hexNeighbors } from '../hexMath';
import { SUPPORTED_MAP_RADII } from '../mapRadii';
import { getMovementStepCostBreakdown } from '../movement/calculations';
import { createGridFromHexTerrain } from '../sessionTerrain';
import { startNeeds } from '../startHexes';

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
/** 12 a side; the last of each side is a boat, where the map allows one. */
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

/** The hexes a ground vehicle can drive to from `from`. */
function driven(
  grid: IHexGrid,
  from: IHexCoordinate,
  motive: 'tracked' | 'wheeled' | 'hover',
) {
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
function goodPart(grid: IHexGrid, motive: 'tracked' | 'wheeled' | 'hover') {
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

it.each(SUPPORTED_MAP_RADII)(
  'starts whole forces of 12 on open ground at radius %i',
  (radius) => {
    const site = trialSite('valley', 'river', {
      woods: 'usual',
      hills: 'usual',
    });
    const faults: string[] = [];
    let maps = 0;
    for (let seed = 1; seed <= MAPS; seed++) {
      const made = generateBattlefield({ site, seed, radius });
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
      // A side with no water for its boat takes a 'Mech instead: a boat on
      // dry land stays there, on a hex that may be given to another unit.
      const { units: afloat } = create(FORCES).currentState;
      const forces = FORCES.map((unit) => {
        if (unit.motionType !== GroundMotionType.NAVAL) return unit;
        const { allows } = startNeeds(grid, unit, afloat[unit.id]!);
        const half = unit.side === GameSide.Player ? 1 : -1;
        const floats = [...grid.hexes.values()].some(
          ({ coord }) => coord.r * half > 0 && allows(coord),
        );
        return floats
          ? unit
          : {
              ...unit,
              ...KINDS[0],
              motionType: undefined,
              vehicleInit: undefined,
            };
      });
      // Without ground nothing moves but into ranks.
      const asked = readBattleDeployment(
        create(forces).events[0]!.payload as IGameCreatedPayload,
      ).placements;
      const session = create(forces, made.battlefield.hexes);
      const units = forces.map(({ id }) => session.currentState.units[id]!);
      const taken = new Set(units.map(({ position }) => coordToKey(position)));
      if (taken.size !== units.length) faults.push(`${seed}: shared hex`);
      // A shut-in vehicle's first hex is held for it until it has moved.
      const held = new Set(
        units.flatMap((state, at) => {
          const { position } = asked[at]!;
          const { allows } = startNeeds(grid, forces[at]!, state);
          return allows(position) ? [coordToKey(position)] : [];
        }),
      );
      const goods = new Map<string, number>();
      units.forEach((state, at) => {
        const unit = forces[at]!;
        const from = asked[at]!.position;
        const name = `${seed}: ${unit.id} ${unit.motionType ?? unit.unitType}`;
        if (state.position.r * from.r <= 0) faults.push(`${name} crossed`);
        if (unit.motionType === GroundMotionType.NAVAL) return;
        const needs = startNeeds(grid, unit, state);
        const motive = unit.motionType?.toLowerCase() as
          | 'tracked'
          | 'wheeled'
          | 'hover'
          | undefined;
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
