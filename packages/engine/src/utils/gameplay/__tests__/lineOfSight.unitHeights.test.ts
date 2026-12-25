/**
 * A line of sight runs between the tops of the two units: the hex level, the
 * level the unit is held at and its height (`LosEffects.java:740-748`,
 * `Entity.java:3320`, `Mek.java:2162`, 48fcb2f64).
 */
import type { IHexGrid, IUnitGameState } from '@/types/gameplay';

import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { GameSide, TerrainType } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { coordToKey } from '../hexMath';
import {
  calculateOccupiedLOS,
  resolveOccupiedLineOfSightContext,
} from '../lineOfSight.occupied';

type HexChange = { terrain?: string; elevation?: number };

const FROM = { q: 0, r: 0 };
const TO = { q: 3, r: 0 };

function grid(changes: Record<number, HexChange>): IHexGrid {
  const hexes = new Map(
    [0, 1, 2, 3].map((q) => {
      const coord = { q, r: 0 };
      return [
        coordToKey(coord),
        {
          coord,
          occupantId: null,
          terrain: TerrainType.Clear as string,
          elevation: 0,
          ...changes[q],
        },
      ];
    }),
  );
  return { config: { radius: 3 }, hexes };
}

const kinds = {
  mech: { unitType: UnitType.BATTLEMECH, tonnage: 50 },
  prone: { unitType: UnitType.BATTLEMECH, tonnage: 50, prone: true },
  superheavy: { unitType: UnitType.BATTLEMECH, tonnage: 150 },
  tank: { unitType: UnitType.VEHICLE, motionType: 'Tracked' },
  hovercraft: { unitType: UnitType.VEHICLE, motionType: 'Hover' },
  boat: { unitType: UnitType.VEHICLE, motionType: 'Naval' },
  platoon: { unitType: UnitType.INFANTRY },
  protoMech: { unitType: UnitType.PROTOMECH },
} satisfies Record<string, Partial<IUnitGameState>>;
type Kind = keyof typeof kinds;

function sees(
  from: Kind,
  to: Kind,
  changes: Record<number, HexChange>,
  rules: readonly string[] = [],
): boolean {
  const units = {
    a: {
      ...createMinimalUnitState('a', GameSide.Player, FROM),
      ...kinds[from],
    },
    b: { ...createMinimalUnitState('b', GameSide.Opponent, TO), ...kinds[to] },
  };
  const context = resolveOccupiedLineOfSightContext({
    grid: grid(changes),
    units,
    optionalRules: rules,
  });
  return calculateOccupiedLOS(context, FROM, TO, 'a', 'b').hasLOS;
}

const water = (depth: number) => ({
  terrain: `${TerrainType.Water}:${depth}`,
});

describe('a hill one level high beside the target', () => {
  const hill = { 2: { elevation: 1 } };

  it.each([
    ['mech', true],
    ['superheavy', true],
    ['prone', false],
    ['tank', false],
    ['platoon', false],
    ['protoMech', false],
  ] as const)('a standing Mech sees a %s behind it: %s', (target, seen) => {
    expect(sees('mech', target, hill)).toBe(seen);
  });
});

it('the TacOps diagram blocks at one level over the line between the tops', () => {
  const rules = ['tac_ops_los1'];
  const hill = { 2: { elevation: 1 } };
  expect(sees('mech', 'tank', hill, rules)).toBe(true);
  expect(sees('tank', 'tank', hill, rules)).toBe(false);
});

it('only the superheavy sees over a hill two levels high beside it', () => {
  const hill = { 1: { elevation: 2 }, 3: { elevation: 2 } };
  expect(sees('superheavy', 'mech', hill)).toBe(true);
  expect(sees('mech', 'mech', hill)).toBe(false);
});

describe('water', () => {
  it.each([
    ['mech', 1, true],
    ['prone', 1, false],
    ['protoMech', 1, false],
    ['platoon', 1, false],
    ['mech', 2, false],
    ['superheavy', 2, true],
    ['boat', 2, true],
    ['hovercraft', 2, true],
  ] as const)(
    'a Mech on land sees a %s in water of depth %i: %s',
    (target, depth, seen) => {
      expect(sees('mech', target, { 3: water(depth) })).toBe(seen);
      expect(sees(target, 'mech', { 0: water(depth) })).toBe(seen);
    },
  );

  // TW p. 102, LosEffects.java:1226.
  it('a boat sees a submerged Mech; a hovercraft beside it does not', () => {
    const lake = { 0: water(2), 1: water(2), 2: water(2), 3: water(2) };
    expect(sees('boat', 'mech', lake)).toBe(true);
    expect(sees('hovercraft', 'mech', lake)).toBe(false);
  });

  it('ice and a bridge hold a unit above the water', () => {
    for (const cover of [TerrainType.Ice, TerrainType.Bridge]) {
      const terrain = JSON.stringify([
        { type: TerrainType.Water, level: 2 },
        { type: cover, level: 1 },
      ]);
      expect(sees('mech', 'mech', { 3: { terrain } })).toBe(true);
    }
  });
});
