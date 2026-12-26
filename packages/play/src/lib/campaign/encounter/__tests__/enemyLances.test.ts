/** Which lances of an enemy bring vehicles, and how strong the enemy stays. */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import {
  loadRatedForces,
  loadVehicleForces,
} from '@/constants/scenario/rats/factionForces';
import { loadStarMap } from '@/lib/starmap/starMap';

import { selectBattleOpponents } from '../battleOpponents';
import {
  enemyLancesOf,
  rollEnemyKinds,
  type IEnemyLances,
} from '../enemyLances';

beforeAll(() =>
  Promise.all([loadStarMap(), loadRatedForces(), loadVehicleForces()]),
);

const MIX: IEnemyLances = { mechs: 3, mixed: 2, vehicles: 1 };
const options: Partial<ICampaignOptions> = {
  enemyMechLances: 3,
  enemyMixedLances: 2,
  enemyVehicleLances: 1,
};

/** A repeatable stand-in for the battle's own dice. */
function dice(): () => number {
  let state = 1;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

/** The share of all-'Mech, mixed and all-vehicle lances in 6000 lances. */
function shares(
  faction: string,
  year: number,
  lances = MIX,
  equipment?: number,
) {
  const size = /Clan|Wolf|Marian/.test(faction) ? 5 : 4;
  const kinds = rollEnemyKinds({
    faction,
    year,
    equipment,
    lances,
    units: 6000 * size,
    random: dice(),
  });
  const count = { mechs: 0, mixed: 0, vehicles: 0 };
  for (let at = 0; at < kinds.length; at += size) {
    const found = kinds
      .slice(at, at + size)
      .filter((kind) => kind === 'vehicle').length;
    count[found === 0 ? 'mechs' : found === size ? 'vehicles' : 'mixed'] += 1;
  }
  return Object.values(count).map((n) => n / 6000);
}

/** A mixed lance of four rolls one kind for all four 2 times in 16. */
const expected = ({ mechs, mixed, vehicles }: IEnemyLances, size = 4) => {
  const all = mechs + mixed + vehicles;
  const same = mixed / 2 ** size;
  return [mechs + same, mixed - 2 * same, vehicles + same].map((n) => n / all);
};

const near = (got: readonly number[], wanted: readonly number[]) =>
  got.forEach((share, at) => expect(share).toBeCloseTo(wanted[at] ?? 0, 1.5));

describe('the kinds of the lances', () => {
  it('follow the three numbers', () => {
    near(shares('Kurita', 3025), expected(MIX));
  });

  it('shift for pirates, who have fewer ’Mechs', () => {
    near(
      shares('Pirates', 3025),
      expected({ mechs: 2, mixed: 3, vehicles: 2 }),
    );
    expect(shares('', 3025)).toEqual(shares('Pirates', 3025));
  });

  it.each([
    ['Marian Hegemony', 5],
    ['ComStar', 6],
    ['Kurita', 4],
  ])('come in lances of the faction’s size: %s %i', (faction, size) => {
    const kinds = rollEnemyKinds({
      faction,
      year: 3060,
      equipment: undefined,
      lances: MIX,
      units: 1,
      random: dice(),
    });
    expect(kinds).toHaveLength(size);
  });

  it('are the Clans’ own before the late Republic', () => {
    // 2 on two dice for an ordinary force, 8 or less for Hell's Horses.
    near(shares('Wolf', 3052), [35 / 36, 0, 1 / 36]);
    near(shares('Wolf', 3052, MIX, 2), [30 / 36, 0, 6 / 36]);
    near(shares("Clan Hell's Horses", 3052), [10 / 36, 0, 26 / 36]);
    near(
      shares('Wolf', 3140),
      expected({ mechs: 4, mixed: 1, vehicles: 0 }, 5),
    );
  });
});

describe('a campaign without vehicles', () => {
  it('is one from before the option, or with both numbers at 0', () => {
    expect(enemyLancesOf({}, undefined)).toBeUndefined();
    expect(
      enemyLancesOf(
        { enemyMechLances: 0, enemyMixedLances: 0, enemyVehicleLances: 0 },
        undefined,
      ),
    ).toBeUndefined();
    expect(enemyLancesOf(options, undefined)).toEqual(MIX);
  });

  it.each([
    { atmosphere: 'vacuum' },
    { taint: 'toxic' },
    { gravity: 0.2 },
  ] as const)('is one battle in %j', (field) => {
    expect(enemyLancesOf(options, field)).toBeUndefined();
    expect(
      enemyLancesOf(options, { atmosphere: 'thin', gravity: 0.3 }),
    ).toEqual(MIX);
  });
});

it('leaves people on foot out of air that harms them', () => {
  expect(enemyLancesOf(options, { taint: 'tainted' })).toEqual({
    ...MIX,
    armoredTroopsOnly: true,
  });
});

const battle = (enemy: string, year: number) => ({
  id: 'battle',
  enemy,
  strengthPercent: 100,
  offeredOn: `${year}-01-01`,
});

it.each([
  ['Kurita', 3025, 5200, 4],
  ['', 3025, 5200, 4],
  ['Davion', 3052, 9000, 8],
  ['Kurita', 3025, 15000, 12],
])(
  'an enemy with vehicles is as strong as one without: %s %i, %i',
  (enemy, year, playerBV, playerUnits) => {
    const draw = (lances: IEnemyLances | undefined) =>
      Array.from({ length: 40 }, (_, game) =>
        selectBattleOpponents({
          battle: battle(enemy, year),
          equipment: 2,
          lances,
          playerBV,
          playerUnits,
          seed: `game-${game}`,
        }),
      );
    const vehicles = draw(MIX);
    expect(
      vehicles.flat().some(({ unitRef }) => unitRef.startsWith('vehicles:')),
    ).toBe(true);
    for (const units of vehicles) {
      const strength = units.reduce((sum, { bv }) => sum + bv, 0) / playerBV;
      expect(strength).toBeGreaterThan(0.9);
      expect(strength).toBeLessThan(1.1);
    }
    expect(
      draw(undefined)
        .flat()
        .some(({ unitRef }) => unitRef.startsWith('vehicles:')),
    ).toBe(false);
  },
);

it('leaves out a vehicle that cannot fight here', () => {
  const units = Array.from({ length: 20 }, (_, game) =>
    selectBattleOpponents({
      battle: battle('Kurita', 3025),
      equipment: 2,
      lances: MIX,
      playerBV: 5200,
      playerUnits: 4,
      seed: `game-${game}`,
      canFight: (unitRef) => !unitRef.startsWith('vehicles:'),
    }),
  );
  expect(units.every(({ length }) => length > 0)).toBe(true);
  expect(units.flat().some(({ unitRef }) => /^vehicles:/.test(unitRef))).toBe(
    false,
  );
});
