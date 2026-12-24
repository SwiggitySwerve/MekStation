/**
 * What a cluster weapon of a catalog unit does in a player's battle: it rolls
 * the cluster table and each group of projectiles strikes its own location
 * (WeaponHandler.java:1126-1236, MegaMek 48fcb2f64).
 */
import type { IAttackResolvedPayload, IGameEvent } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { ATM_GROUPS_OF_SIX } from '@/utils/gameplay/clusterWeapons/atmGroups';

import { adaptUnitFromData } from '../adapters/CompendiumAdapter';
import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
} from './catalogBattle';

const HIT = [6, 5];
const SEVEN = [3, 4];

function find(name: string, family = 'battlemechs'): string {
  const file = catalogUnitFiles(family).find((path) =>
    path.endsWith(`/${name}`),
  );
  if (!file) throw new Error(`No unit file ${name}`);
  return file;
}

/** Fire the first mount of a weapon; `dice` follow the attack roll. */
function shoot(
  unit: string,
  weaponName: string,
  distance: number,
  dice: readonly number[],
  target?: string,
  rules?: readonly string[],
) {
  const battle = catalogBattle(find(unit), distance, target, rules);
  const weapon = battle.attacker.weapons.find((w) => w.name === weaponName);
  if (!weapon) throw new Error(`No ${weaponName} on ${unit}`);
  const { events } = battle.fire([weapon.id], [...HIT, ...dice]);
  const of = (type: GameEventType): readonly IGameEvent[] =>
    events.filter((event) => event.type === type);
  const shots = of(GameEventType.AttackResolved);
  expect(shots).toHaveLength(1);
  return {
    weapon,
    shot: shots[0].payload as IAttackResolvedPayload,
    applied: of(GameEventType.DamageApplied).map(
      (event) => event.payload as { location: string; damage: number },
    ),
    spent: of(GameEventType.AmmoConsumed).length,
  };
}

describe('cluster weapons of a catalog unit in battle', () => {
  it('lands a Rocket Launcher 10 in groups of five rockets', () => {
    // Cluster roll 7 on the 10 column: six rockets.
    const { shot, applied, spent } = shoot(
      'Anubis ABS-3R',
      'Rocket Launcher 10',
      3,
      [...SEVEN, 3, 3, 4, 4],
    );
    expect(shot).toMatchObject({ hit: true, damage: 6, heat: 3 });
    expect(shot.hitGroups).toEqual([
      { location: 'right_torso', damage: 5 },
      { location: 'left_torso', damage: 1 },
    ]);
    expect(applied).toMatchObject([
      { location: 'right_torso', damage: 5 },
      { location: 'left_torso', damage: 1 },
    ]);
    expect(spent).toBe(1);
  });

  it('lands a Thunderbolt 10 in one block without a cluster roll', () => {
    const { shot, applied } = shoot('Phoenix PX-1KT', 'Thunderbolt 10', 6, [
      ...[4, 4],
    ]);
    expect(shot).toMatchObject({ location: 'left_torso', damage: 10 });
    expect(shot.hitGroups).toBeUndefined();
    expect(applied).toMatchObject([{ location: 'left_torso', damage: 10 }]);
  });

  // Cluster roll 7: nine rockets on the 15 column, twelve on the 20 column
  // (Compute.java, clusterHitsTable). A Thunderbolt is one missile and does all
  // its damage in one block (ThunderBoltWeaponHandler.java, usesClusterTable).
  // At or inside its minimum range of 5 it does half, rounded down, under
  // Total Warfare (TWRulesWeapons.java:206-214).
  it.each([
    ['Anubis ABS-3R', 'Rocket Launcher 15', 3, SEVEN, [5, 4]],
    ['Archer ARC-6W', 'Rocket Launcher 20', 3, SEVEN, [5, 5, 2]],
    ['Avalanche AVL-1OB', 'Thunderbolt 5', 6, [], [5]],
    ['Axman AXM-6X', 'Thunderbolt 15', 6, [], [15]],
    ['Axman AXM-6X', 'Thunderbolt 15', 3, [], [7]],
    ['Thunder Hawk TDK-7Z', 'Thunderbolt 20', 6, [], [20]],
  ])(
    'lands the damage of %s firing a %s at %i hexes',
    (unit, weapon, distance, cluster, groups) => {
      const { shot, applied, spent } = shoot(unit, weapon, distance, cluster);
      expect(shot.hit).toBe(true);
      expect(applied.map((hit) => hit.damage)).toEqual(groups);
      expect(shot.damage).toBe(groups.reduce((sum, n) => sum + n, 0));
      expect(spent).toBe(1);
    },
  );

  // A roll of 7 counts as 9 at short range (up to 8 hexes) and as 7 up to 16;
  // beyond that a 4 counts as 2 (HAGWeaponHandler.java, calcHits). Slugs for a
  // 9, a 7 and a 2: HAG/20 16, 12, 6; HAG/30 24, 18, 10; HAG/40 32, 24, 12.
  it.each([
    ['Balius A', 'HAG/20', 6, SEVEN, [5, 5, 5, 1]],
    ['Balius A', 'HAG/20', 12, SEVEN, [5, 5, 2]],
    ['Balius A', 'HAG/20', 18, [1, 3], [5, 1]],
    ['Gladiator P', 'HAG/30', 6, SEVEN, [5, 5, 5, 5, 4]],
    ['Gladiator P', 'HAG/30', 12, SEVEN, [5, 5, 5, 3]],
    ['Gladiator P', 'HAG/30', 18, [1, 3], [5, 5]],
    ['Cygnus 2', 'HAG/40', 6, SEVEN, [5, 5, 5, 5, 5, 5, 2]],
    ['Cygnus 2', 'HAG/40', 12, SEVEN, [5, 5, 5, 5, 4]],
    ['Cygnus 2', 'HAG/40', 18, [1, 3], [5, 5, 2]],
  ])(
    'shifts the %s %s cluster roll by its range at %i hexes',
    (unit, weapon, distance, cluster, groups) => {
      const { shot, applied, spent } = shoot(unit, weapon, distance, cluster);
      expect(shot.hit).toBe(true);
      expect(applied.map((hit) => hit.damage)).toEqual(groups);
      expect(shot.damage).toBe(groups.reduce((sum, n) => sum + n, 0));
      expect(spent).toBe(1);
    },
  );

  // TWRulesWeapons.java:65; the Core rule is CoreRulesWeapons.java:62.
  it.each([
    [[], [5, 5]],
    [[ATM_GROUPS_OF_SIX], [6, 4]],
  ])('with the rules %j splits an ATM 6 into %j', (rules, groups) => {
    // Roll 7, two better for its own guidance: five missiles of two points.
    const { applied } = shoot('Cougar E', 'ATM 6', 6, SEVEN, undefined, rules);
    expect(applied.map((hit) => hit.damage)).toEqual(groups);
  });

  it('spreads the groups over a vehicle as well', () => {
    const { shot, applied } = shoot(
      'Anubis ABS-3R',
      'Rocket Launcher 10',
      3,
      SEVEN,
      find('Scorpion Light Tank', 'vehicles'),
    );
    expect(applied.map((hit) => hit.damage)).toEqual([5, 1]);
    expect(shot.hitGroups?.map((group) => group.damage)).toEqual([5, 1]);
  });
});

/** MegaMek gives these no damage of their own; each has another effect. */
const WITHOUT_DAMAGE =
  /narc|anti-missile|\bams\b|tag|plasma cannon|tsemp|grenade launcher|c3 (?:remote|master computer|boosted master)|centurion/i;
/** Damage a unit file or catalog record cannot tell yet (catalog changes). */
const RECORD_IS_WRONG = /^(?:Fluid Gun|Nail\/Rivet Gun)$/;

it('gives every weapon of a catalog BattleMech the damage it does', () => {
  const zero = new Set<string>();
  for (const file of catalogUnitFiles('battlemechs')) {
    for (const weapon of adaptUnitFromData(readCatalogUnit(file))?.weapons ??
      []) {
      if (weapon.damage > 0) continue;
      zero.add(weapon.name);
    }
  }
  const unexplained = [...zero].filter(
    (name) => !WITHOUT_DAMAGE.test(name) && !RECORD_IS_WRONG.test(name),
  );
  expect(unexplained).toEqual([]);
});
