/**
 * Low Profile glancing hits on the session and runner paths.
 *
 * Pinned MegaMek 48fcb2f64:
 * - Non-cluster weapons halve per-hit damage, rounding down
 *   (WeaponHandler.java:1403, :2408-2418).
 * - Missile racks take -4 on the cluster roll instead
 *   (WeaponHandler.java:2345-2347) and keep 1 or 2 points per missile
 *   (MissileWeaponHandler.java:308-319, SRMHandler.java:66-79,
 *   StreakHandler.java:80-89).
 * - Glancing flags are set (:920) before per-hit damage (:1038), and that
 *   damage is what a building (:1645) or a DropShip (:1627 -> :1716) absorbs.
 * - Critical rolls take the glancing -2 on every weapon (:1758-1760).
 */
import type { IWeapon } from '@/simulation/ai/types';
import type { IGameUnit } from '@/types/gameplay';

import { Facing, GameEventType, GameSide, TerrainType } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  SAMPLE_GROUNDED_DROPSHIP,
  SAMPLE_VEHICLE_INIT,
} from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { resolveLowProfileGlancingHit } from '@/utils/gameplay/quirkModifiers';
import { seedHexTerrainFromGrid } from '@/utils/gameplay/sessionTerrain';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import {
  buildWeaponAttackSession,
  makeGrid,
  makeLrm10,
  makeMediumLaser,
} from './attackSessionFixtures';
import {
  declaration,
  payloads,
  resolveBoth,
} from './rangedAttackAgreementFixtures';

const origin = { q: 0, r: 0 };
const target = { q: 4, r: 0 };
const buildingTerrain = terrainStringFromFeatures([
  {
    type: TerrainType.Building,
    level: 1,
    buildingId: 'b',
    constructionFactor: 40,
  },
]);
// Fresh grids each time: the runner writes cover damage into the grid it gets.
const grids = {
  open: () => makeGrid(8),
  bldg: () =>
    makeGrid(8, [{ coord: { q: 3, r: 0 }, terrain: buildingTerrain }]),
  ship: () =>
    makeGrid(
      8,
      [origin, target].map((coord) => ({ coord, elevation: 9 })),
    ),
};

const laser = makeMediumLaser('laser');
const lrm5 = makeLrm10('lrm-5-1', {
  name: 'LRM 5',
  damage: 5,
  minRange: 0,
  ammoPerTon: 24,
});
const lrm10 = makeLrm10('lrm-10-1', { minRange: 0 });
const srm6 = makeLrm10('srm-6-1', {
  name: 'SRM 6',
  damage: 12,
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  minRange: 0,
  ammoPerTon: 15,
});
const streak4 = makeLrm10('streak-srm-4-1', {
  name: 'Streak SRM 4',
  damage: 8,
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  minRange: 0,
  ammoPerTon: 25,
});
const rocket10 = makeLrm10('rl10-1', {
  ammoWeaponType: 'rl10',
  name: 'Rocket Launcher 10',
  minRange: 0,
});
const hag20 = makeLrm10('hag-20-1', {
  name: 'HAG/20',
  damage: 20,
  shortRange: 8,
  mediumRange: 16,
  longRange: 24,
  minRange: 0,
  ammoPerTon: 6,
});
const thunderbolt10 = makeLrm10('thunderbolt-10-1', {
  name: 'Thunderbolt 10',
  minRange: 0,
});
// Missile family by name but no rack size: no cluster roll on either path.
const racklessLrm = makeLrm10('lrm-launcher-1', {
  name: 'LRM Launcher',
  damage: 5,
  minRange: 0,
  ammoPerTon: 24,
});
const ammo: Partial<IGameUnit> = {
  ammoConstruction: (
    [
      ['lrm-launcher', 24, 5],
      ['lrm-5', 24, 5],
      ['lrm-10', 12, 10],
      ['srm-6', 15, 12],
      ['streak-srm-4', 25, 8],
      ['rl10', 1, 10],
      ['hag-20', 6, 20],
      ['thunderbolt-10', 6, 10],
    ] as const
  ).map(([weaponType, maxRounds, damagePerRound]) => ({
    binId: `b-${weaponType}`,
    weaponType,
    location: 'left_torso',
    maxRounds,
    damagePerRound,
    isExplosive: true,
    // A one-shot launcher fires the round it came with.
    ...(weaponType === 'rl10' ? { weaponId: 'rl10-1' } : {}),
  })),
};
const FILL = Array.from({ length: 40 }, (_, i) => [3, 4, 2, 5][i % 4]);

type Board = keyof typeof grids;
type Grid = ReturnType<typeof makeGrid>;

function battle(
  board: Board,
  grid: Grid,
  quirks: readonly string[] = ['low_profile'],
  /** What the target is, when no 'Mech. */
  family: Partial<IGameUnit> = {},
) {
  const units = [
    {
      id: 'p1',
      side: GameSide.Player,
      position: origin,
      facing: Facing.Southeast,
      details: ammo,
    },
    {
      id: 'e1',
      side: GameSide.Opponent,
      position: target,
      facing: Facing.Northwest,
      details: { ...family, unitQuirks: [...quirks] },
    },
  ];
  if (board === 'ship') {
    units.push({
      id: 'ds',
      side: GameSide.Player,
      position: { q: 2, r: 1 },
      facing: Facing.North,
      details: SAMPLE_GROUNDED_DROPSHIP,
    });
  }
  return buildWeaponAttackSession({
    setup: { hexTerrain: seedHexTerrainFromGrid(grid) },
    units,
  });
}

function summarize(events: Parameters<typeof payloads>[0]) {
  return {
    resolved: payloads(events, GameEventType.AttackResolved).map((p) => {
      const r = p as { hit: boolean; location?: string; damage?: number };
      return { hit: r.hit, location: r.location, damage: r.damage };
    }),
    damage: payloads(events, GameEventType.DamageApplied).map((p) => {
      const d = p as { unitId: string; location: string; damage: number };
      return { unitId: d.unitId, location: d.location, damage: d.damage };
    }),
    cover: payloads(events, GameEventType.TerrainChanged).map(
      (p) =>
        JSON.parse((p as { terrain: string }).terrain)[0]?.constructionFactor,
    ),
  };
}

/**
 * Attack roll equal to the target number (Low Profile glancing band), then a
 * cluster roll of 11 for cluster racks, then location 2+3 = 5 (right leg).
 */
function glancingDice(
  board: Board,
  weapon: IWeapon,
  rollsCluster: boolean,
  margin = 0,
) {
  const grid = grids[board]();
  const probe = resolveBoth(
    battle(board, grid),
    [6, 6, ...FILL],
    [weapon],
    grid,
  );
  const toHit = declaration(probe.runner.events).toHitNumber + margin;
  const first = Math.min(6, toHit - 1);
  return [first, toHit - first, ...(rollsCluster ? [5, 6] : []), 2, 3, ...FILL];
}

function resolveGlancing(
  board: Board,
  weapon: IWeapon,
  rollsCluster: boolean,
  options: { margin?: number; quirks?: readonly string[] } = {},
) {
  const dice = glancingDice(board, weapon, rollsCluster, options.margin);
  const grid = grids[board]();
  const { events, runner, die } = resolveBoth(
    battle(board, grid, options.quirks),
    dice,
    [weapon],
    grid,
  );
  const session = summarize(events);
  const simulated = summarize(runner.events);
  expect(die.mock.calls.length).toBe(runner.d6Roller.mock.calls.length);
  return { session, runner: simulated };
}

describe('ordinary cluster hits agree on both paths', () => {
  it.each([
    ['LRM 10', lrm10, [3, 4], [5, 1]],
    ['SRM 6', srm6, [3, 4], [2, 2, 2, 2]],
    ['Rocket Launcher 10', rocket10, [3, 4], [5, 1]],
    ['Streak SRM 4', streak4, [], [2, 2, 2, 2]],
    ['HAG/20 at short range (7 counts as 9)', hag20, [3, 4], [5, 5, 5, 1]],
    [
      'Thunderbolt 10 in one block, half inside 5 hexes',
      thunderbolt10,
      [],
      [5],
    ],
  ] as const)('%s', (_label, weapon, cluster, groups) => {
    const grid = grids.open();
    const { events, runner, die } = resolveBoth(
      battle('open', grid, []),
      [6, 6, ...cluster, ...FILL],
      [weapon],
      grid,
    );
    const session = summarize(events);
    expect(session.damage.map((hit) => hit.damage)).toEqual(groups);
    expect(session).toEqual(summarize(runner.events));
    expect(die.mock.calls.length).toBe(runner.d6Roller.mock.calls.length);
  });
});

describe('Low Profile glancing hits agree on both paths', () => {
  it.each([
    ['LRM 5 (one group of 3)', lrm5, true, [3]],
    ['LRM 10 (5 + 1)', lrm10, true, [5, 1]],
    ['SRM 6 (four 2-point missiles)', srm6, true, [2, 2, 2, 2]],
    ['Streak SRM 4 (every missile lands)', streak4, false, [2, 2, 2, 2]],
  ] as const)(
    'keeps %s missile damage after the -4 cluster shift',
    (_label, weapon, rollsCluster, groups) => {
      const { session, runner } = resolveGlancing('open', weapon, rollsCluster);
      const damage = groups.reduce<number>((sum, group) => sum + group, 0);
      expect(session.resolved).toEqual([
        { hit: true, location: 'right_leg', damage },
      ]);
      // The first group rolls the right leg, each later one the center torso.
      expect(session.damage).toEqual(
        groups.map((group, index) => ({
          unitId: 'e1',
          location: index === 0 ? 'right_leg' : 'center_torso',
          damage: group,
        })),
      );
      expect(session).toEqual(runner);
    },
  );

  it('halves a missile-family weapon with no rack size (5 -> 2)', () => {
    const { session, runner } = resolveGlancing('open', racklessLrm, false);
    expect(session.resolved).toEqual([
      { hit: true, location: 'right_leg', damage: 2 },
    ]);
    expect(session).toEqual(runner);
  });

  it('halves a direct-fire Medium Laser, rounding down (5 -> 2)', () => {
    const { session, runner } = resolveGlancing('open', laser, false);
    expect(session.resolved).toEqual([
      { hit: true, location: 'right_leg', damage: 2 },
    ]);
    expect(session).toEqual(runner);
  });

  it.each([
    ['one above the target number', 1, ['low_profile'], 2],
    ['two above the target number', 2, ['low_profile'], 5],
    ['on a target without the quirk', 0, [], 5],
  ] as const)(
    'leaves the laser at full damage only outside the band: %s',
    (_label, margin, quirks, damage) => {
      const { session, runner } = resolveGlancing('open', laser, false, {
        margin,
        quirks,
      });
      expect(session.resolved[0]).toMatchObject({ hit: true, damage });
      expect(session).toEqual(runner);
    },
  );
});

describe('Low Profile on a tank and an aircraft', () => {
  // The dice after the attack roll: where it hits, then the critical roll,
  // which strikes something at a tank from 6 and at an aircraft from 8.
  const tank = {
    unitType: UnitType.VEHICLE,
    vehicleInit: {
      ...SAMPLE_VEHICLE_INIT,
      motionType: GroundMotionType.TRACKED,
    },
  };
  const targets = [
    ['tank', tank, [1, 1, 3, 3]],
    ['DropShip', SAMPLE_GROUNDED_DROPSHIP, [3, 4, 4, 4]],
  ] as const;

  /** One laser that hits with the target number, on both paths. */
  function graze(
    family: Partial<IGameUnit>,
    after: readonly number[],
    quirks: readonly string[],
  ) {
    const gun = { ...laser, damage: 11 };
    const shoot = (dice: readonly number[]) => {
      const grid = grids.open();
      return resolveBoth(
        battle('open', grid, quirks, family),
        [...dice, ...FILL],
        [gun],
        grid,
      );
    };
    const { toHitNumber } = declaration(shoot([6, 6]).runner.events);
    const first = Math.min(6, toHitNumber - 1);
    const { events, runner } = shoot([first, toHitNumber - first, ...after]);
    const outcome = (list: typeof events) => ({
      damage: summarize(list).resolved[0]?.damage,
      struck: /component_?destroyed|critical_?hit_?resolved/i.test(
        JSON.stringify(list),
      ),
    });
    expect(outcome(events)).toEqual(outcome(runner.events));
    return outcome(events);
  }

  it.each(targets)(
    'halves the damage and takes 2 off the critical roll: %s',
    (_name, family, after) => {
      expect(graze(family, after, [])).toEqual({
        damage: 11,
        struck: true,
      });
      expect(graze(family, after, ['low_profile'])).toEqual({
        damage: 5,
        struck: false,
      });
    },
  );
});

describe('Low Profile glancing shots absorbed by partial cover', () => {
  it('gives a building the halved laser damage (CF 40 -> 38)', () => {
    const { session, runner } = resolveGlancing('bldg', laser, false);
    expect(session.resolved).toEqual([
      { hit: false, location: undefined, damage: undefined },
    ]);
    expect(session.cover).toEqual([38]);
    expect(session.damage).toEqual([]);
    expect(session).toEqual(runner);
  });

  it('gives a grounded DropShip the halved laser damage', () => {
    const { session, runner } = resolveGlancing('ship', laser, false);
    expect(session.damage).toEqual([
      expect.objectContaining({ unitId: 'ds', damage: 2 }),
    ]);
    expect(session).toEqual(runner);
  });

  it('stops only the missile group that strikes the covered leg (CF 40 -> 35)', () => {
    // WeaponHandler.java:1682-1692 asks the cover question for each group.
    const { session, runner } = resolveGlancing('bldg', lrm10, true);
    expect(session.cover).toEqual([35]);
    expect(session.resolved).toEqual([
      { hit: true, location: 'center_torso', damage: 1 },
    ]);
    expect(session).toEqual(runner);
  });
});

describe('resolveLowProfileGlancingHit', () => {
  const glancing = {
    targetQuirks: ['low_profile'],
    attackRoll: 8,
    toHitNumber: 8,
  };

  it.each([
    [false, 5, 2],
    [true, 6, 6],
  ])(
    'projectileResolved=%s keeps damage %i -> %i and the -2 critical modifier',
    (projectileResolved, damage, expected) => {
      expect(
        resolveLowProfileGlancingHit({
          ...glancing,
          damage,
          projectileResolved,
        }),
      ).toEqual({ damage: expected, criticalHitModifier: -2 });
    },
  );

  it.each([
    ['without the quirk', { targetQuirks: [] as string[] }],
    ['two above the target number', { attackRoll: 10 }],
    ['below the target number', { attackRoll: 7 }],
  ])('changes nothing %s', (_label, override) => {
    expect(
      resolveLowProfileGlancingHit({
        ...glancing,
        ...override,
        damage: 5,
        projectileResolved: false,
      }),
    ).toEqual({ damage: 5, criticalHitModifier: 0 });
  });
});
