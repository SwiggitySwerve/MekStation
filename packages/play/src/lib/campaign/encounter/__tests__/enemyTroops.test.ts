/** What an enemy vehicle with troop space brings. */
import type { IRATEntry } from '@/constants/scenario/rats/ratTypes';

import {
  loadRatedForces,
  loadVehicleForces,
  troopSpaceOf,
} from '@/constants/scenario/rats/factionForces';
import { loadStarMap } from '@/lib/starmap/starMap';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { UnitTypeCategory } from '@/types/scenario';

import { selectBattleOpponents } from '../battleOpponents';
import { drawTroops, type IEnemyTroopTables } from '../enemyTroops';

beforeAll(() =>
  Promise.all([loadStarMap(), loadRatedForces(), loadVehicleForces()]),
);

const troops = (
  id: string,
  tonnage: number,
  unitType: UnitTypeCategory,
): IRATEntry => ({
  sourceUnitId: id,
  chassis: id,
  variant: '',
  designation: id,
  bv: 100,
  tonnage,
  unitType,
  weight: 1,
});
const FOOT = troops('foot', 2.5, UnitTypeCategory.Infantry);
const MOTORIZED = troops('motorized', 6, UnitTypeCategory.Infantry);
const SQUAD = troops('squad', 4, UnitTypeCategory.BattleArmor);
const tables: IEnemyTroopTables = {
  infantry: { entries: [FOOT, MOTORIZED] },
  battleArmor: { entries: [SQUAD] },
};

const MAXIM = 'vehicles:maxim-heavy-hover-transport';
/** Every load of 200 vehicles, each as its names in order. */
const loads = (unitRef: string, equipment: number, from = tables) => {
  const seeded = new SeededRandom(7);
  return Array.from({ length: 200 }, () =>
    drawTroops(unitRef, from, equipment, () => seeded.next())
      .map(({ sourceUnitId }) => sourceUnitId)
      .join(' '),
  );
};
const seen = (all: readonly string[]) => Array.from(new Set(all)).toSorted();
/** A vehicle of the catalog whose only troop space has this size. */
const withSpace = (tons: number): string => {
  const { vehicles } = jest.requireActual<{
    vehicles: Record<string, number[]>;
  }>('@/constants/scenario/rats/seed/troop-space.json');
  const found = Object.entries(vehicles).find(
    ([, spaces]) => spaces.length === 1 && spaces[0] === tons,
  );
  if (!found) throw new Error(`No vehicle with ${tons} tons of troop space`);
  return found[0];
};

it('knows the troop space of a transport and of a tank without any', () => {
  expect(troopSpaceOf(MAXIM).length).toBeGreaterThan(0);
  expect(troopSpaceOf('vehicles:no-such-tank')).toEqual([]);
  expect(loads('vehicles:no-such-tank', 5)).toEqual(Array(200).fill(''));
});

it('fills a space with what fits, until a foot platoon no longer does', () => {
  // The worst equipment brings battle armor on a 12.
  expect(seen(loads(withSpace(3), 0))).toEqual(['foot']);
  expect(seen(loads(withSpace(4), 0))).toEqual(['foot', 'squad']);
  // A foot platoon leaves 3.5 of 6 tons, too little for a squad.
  expect(seen(loads(withSpace(6), 0))).toEqual([
    'foot foot',
    'motorized',
    'squad',
  ]);
  expect(seen(loads(withSpace(1), 5))).toEqual(['']);
});

it('brings battle armor more often the better the enemy is equipped', () => {
  const share = (equipment: number) =>
    loads(withSpace(4), equipment).filter((load) => load === 'squad').length /
    200;
  // 2D6 against 12, 8 and 2: 3%, 42% and always.
  expect(share(0)).toBeLessThan(0.08);
  expect(share(2)).toBeGreaterThan(0.33);
  expect(share(2)).toBeLessThan(0.51);
  expect(share(5)).toBe(1);
});

it('puts a platoon where no battle armor is built yet, and nobody where neither is', () => {
  const none = { entries: [] };
  expect(
    seen(loads(withSpace(3), 5, { ...tables, battleArmor: none })),
  ).toEqual(['foot']);
  expect(
    seen(loads(withSpace(4), 0, { infantry: none, battleArmor: none })),
  ).toEqual(['']);
});

describe("Hell's Horses with vehicles", () => {
  const draw = (armoredTroopsOnly?: true, playerUnits = 8) =>
    Array.from({ length: 40 }, (_, game) =>
      selectBattleOpponents({
        battle: {
          id: 'battle',
          enemy: "Clan Hell's Horses",
          strengthPercent: 100,
          offeredOn: '3060-01-01',
        },
        equipment: 4,
        lances: {
          mechs: 1,
          mixed: 1,
          vehicles: 1,
          ...(armoredTroopsOnly && { armoredTroopsOnly }),
        },
        playerBV: 9500,
        playerUnits,
        seed: `game-${game}`,
      }),
    );
  const isTroops = (unitRef: string) =>
    /^(infantry|battlearmor):/.test(unitRef);

  it('put each troop in its vehicle, within the strength and the places', () => {
    const battles = draw();
    expect(battles.flat().some(({ unitRef }) => isTroops(unitRef))).toBe(true);
    for (const units of battles) {
      units.forEach(({ unitRef, ridesIn }, at) => {
        if (!isTroops(unitRef)) return expect(ridesIn).toBeUndefined();
        const carrier = units
          .slice(0, at)
          .findLast((unit) => !isTroops(unit.unitRef));
        expect(units[ridesIn ?? -1]).toBe(carrier);
        expect(troopSpaceOf(carrier?.unitRef ?? '')).not.toEqual([]);
      });
      expect(units.length).toBeLessThanOrEqual(16);
      const strength = units.reduce((sum, { bv }) => sum + bv, 0) / 9500;
      expect(strength).toBeGreaterThan(0.95);
      expect(strength).toBeLessThan(1.05);
    }
  });

  it('bring only battle armor where the air harms people on foot', () => {
    const refs = draw(true)
      .flat()
      .map(({ unitRef }) => unitRef);
    expect(refs.some((ref) => ref.startsWith('battlearmor:'))).toBe(true);
    expect(refs.some((ref) => ref.startsWith('infantry:'))).toBe(false);
  });
});
