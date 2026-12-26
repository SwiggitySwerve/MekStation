/** When fighters help an enemy, and how many. */
import type { IRATEntry } from '@/constants/scenario/rats/ratTypes';

import {
  loadAircraftForces,
  loadRatedForces,
} from '@/constants/scenario/rats/factionForces';
import { fieldedAircraftTable } from '@/lib/campaign/factionUnitTables';
import { loadStarMap } from '@/lib/starmap/starMap';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { UnitTypeCategory } from '@/types/scenario';

import { selectBattleOpponents } from '../battleOpponents';
import {
  bringsAirSupport,
  drawAirSupport,
  missionOptionalRules,
} from '../enemyAirSupport';

beforeAll(() =>
  Promise.all([loadStarMap(), loadRatedForces(), loadAircraftForces()]),
);

const battles = Array.from({ length: 5000 }, (_, index) => ({
  id: `battle-${index}`,
}));

it('comes to the share of the contract battles that the campaign asks for', () => {
  const share = (enemyAirSupport?: number) =>
    battles.filter((battle) => bringsAirSupport(battle, { enemyAirSupport }))
      .length / 50;
  expect(share(undefined)).toBe(0);
  expect(share(0)).toBe(0);
  expect(share(10)).toBeGreaterThan(9);
  expect(share(10)).toBeLessThan(11);
  expect(share(100)).toBe(100);
  // A mission without a battle has no page that could warn the player.
  expect(bringsAirSupport(undefined, { enemyAirSupport: 100 })).toBe(false);
});

it('tells the battle that its enemy has air support', () => {
  const rules = (enemyAirSupport: number, battle?: { id: string }) =>
    missionOptionalRules(battle, {
      ...createDefaultCampaignOptions(),
      enemyAirSupport,
    });
  expect(rules(100, battles[0])).toContain('enemy_air_support');
  expect(rules(0, battles[0])).not.toContain('enemy_air_support');
  expect(rules(100)).not.toContain('enemy_air_support');
});

const fighter = (id: string, bv: number): IRATEntry => ({
  sourceUnitId: id,
  chassis: id,
  variant: '',
  designation: id,
  bv,
  tonnage: 50,
  unitType: UnitTypeCategory.Aerospace,
  weight: 1,
});

it('flies in the formations of its faction, for two fifths of the strength at most', () => {
  const seeded = new SeededRandom(5);
  const sizes = (
    faction: string,
    { target = 1_000_000, bv = 1000, mostUnits = 12 } = {},
  ) =>
    Array.from(
      new Set(
        Array.from(
          { length: 40 },
          () =>
            drawAirSupport({
              table: { entries: [fighter('one', bv)] },
              faction,
              target,
              mostUnits,
              random: () => seeded.next(),
            }).length,
        ),
      ),
    ).toSorted((a, b) => a - b);
  expect(sizes('Davion')).toEqual([2]);
  expect(sizes('Liao')).toEqual([2, 3]);
  expect(sizes('ComStar')).toEqual([6]);
  expect(sizes('Clan Wolf')).toEqual([10]);
  expect(sizes('Clan Wolf', { mostUnits: 3 })).toEqual([3]);
  expect(sizes('Clan Wolf', { target: 5000 })).toEqual([2]);
  // Too weak for one: MekHQ never cuts a force of one unit.
  expect(sizes('Davion', { target: 2000 })).toEqual([1]);
});

const enemyOf = (
  id: string,
  airSupport: boolean,
  { playerBV = 5000, playerUnits = 4, enemy = 'Kurita' } = {},
) =>
  selectBattleOpponents({
    battle: { id, enemy, strengthPercent: 100, offeredOn: '3050-01-01' },
    equipment: 2,
    lances: undefined,
    airSupport,
    playerBV,
    playerUnits,
    seed: 'campaign',
  });
const flies = ({ unitRef }: { readonly unitRef: string }) =>
  unitRef.startsWith('aerospace:');

it.each([
  ['Kurita', 5000, 4],
  ['Clan Wolf', 9000, 5],
  ['Pirates', 1500, 2],
])(
  'counts the fighters of %s toward the strength and sends no more than fight on the ground',
  (enemy, playerBV, playerUnits) => {
    const forces = battles
      .slice(0, 60)
      .map(({ id }) => enemyOf(id, true, { enemy, playerBV, playerUnits }));
    expect(forces.filter((force) => force.some(flies)).length).toBeGreaterThan(
      50,
    );
    for (const force of forces) {
      const inTheAir = force.filter(flies);
      expect(inTheAir.length).toBeLessThanOrEqual(force.length / 2);
      // They are last, so that a list cut short keeps the ground force.
      expect(force.slice(force.length - inTheAir.length)).toEqual(inTheAir);
    }
    const mean =
      forces.flat().reduce((sum, { bv }) => sum + bv, 0) / forces.length;
    expect(mean / playerBV).toBeGreaterThan(0.85);
    expect(mean / playerBV).toBeLessThan(1.1);
  },
);

it('sends the lightest fighter against a company too weak for any', () => {
  // The offer has announced fighters without knowing the company.
  for (const enemy of ['Kurita', 'Clan Wolf']) {
    const forces = battles
      .slice(0, 40)
      .map(({ id }) =>
        enemyOf(id, true, { enemy, playerBV: 700, playerUnits: 1 }),
      );
    expect(forces.map((force) => force.filter(flies).length)).toEqual(
      forces.map(() => 1),
    );
    expect(forces.every((force) => !force.every(flies))).toBe(true);
    const lightest = Math.min(...forces.map((force) => force.find(flies)!.bv));
    expect(forces.every((force) => force.find(flies)!.bv === lightest)).toBe(
      true,
    );
  }
});

it('leaves a battle without fighters as it was', () => {
  const { airSupport: _, ...before } = {
    battle: {
      id: 'b',
      enemy: 'Kurita',
      strengthPercent: 100,
      offeredOn: '3050-01-01',
    },
    equipment: 2,
    lances: undefined,
    airSupport: false,
    playerBV: 5000,
    playerUnits: 4,
    seed: 'campaign',
  };
  expect(enemyOf('b', false)).toEqual(selectBattleOpponents(before));
  expect(enemyOf('b', false).some(flies)).toBe(false);
});

it('draws the table minimum and reproduces all seeded forces', () => {
  for (const enemy of ['Kurita', 'Clan Wolf', 'Liao', 'Pirates']) {
    const min = Math.min(
      ...fieldedAircraftTable(enemy, 3050, 2).entries.map((e) => e.bv),
    );
    for (const { id } of battles.slice(0, 20)) {
      const draw = () =>
        enemyOf(id, true, { enemy, playerBV: 100, playerUnits: 1 });
      const force = draw();
      expect(force).toEqual(draw());
      expect(force.find(flies)?.bv).toEqual(min);
    }
  }
});
