/** A building takes part of the hits on the units inside it, passes part of an
 * attack on itself to the infantry there, and falls on everyone when it goes. */
import type { IHexCoordinate, ITerrainChangedPayload } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { deriveState } from '@/utils/gameplay/gameState';
import { coordToKey, hexLine } from '@/utils/gameplay/hexMath';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '@/utils/gameplay/terrainEncoding';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const PLATOON = 'infantry/foot-platoon-rifle';
const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';

const at = ({ session }: ICatalogBattle, id: 'attacker' | 'target') =>
  session.getSession().currentState.units[id];

/** Put a building on each hex, after the units have walked into place. */
function build(
  battle: ICatalogBattle,
  hexes: readonly IHexCoordinate[],
  level: number,
  constructionFactor: number,
): void {
  const grid = battle.session.getGrid();
  for (const coord of hexes) {
    const hex = grid.hexes.get(coordToKey(coord))!;
    (grid.hexes as Map<string, typeof hex>).set(coordToKey(coord), {
      ...hex,
      terrain: terrainStringFromFeatures([
        {
          type: TerrainType.Building,
          level,
          constructionFactor,
          buildingId: 'block',
        },
      ]),
    });
  }
}

/** The construction factor left under the target; undefined once it is gone. */
const factor = (battle: ICatalogBattle) =>
  terrainFeaturesFromString(
    battle.session
      .getGrid()
      .hexes.get(coordToKey(at(battle, 'target').position))!.terrain,
  ).find(({ type }) => type === TerrainType.Building)?.constructionFactor;

const weapon = (battle: ICatalogBattle, name: string) =>
  battle.attacker.weapons!.find(({ id }) => id.includes(name))!.id;

const payloads = <T>(battle: ICatalogBattle, type: GameEventType) =>
  battle.session
    .getSession()
    .events.filter((event) => event.type === type)
    .map((event) => event.payload as T);

/** The damage the target took, event by event. */
const taken = (battle: ICatalogBattle) =>
  payloads<{ unitId: string; damage: number }>(
    battle,
    GameEventType.DamageApplied,
  )
    .filter(({ unitId }) => unitId === 'target')
    .map(({ damage }) => damage);

const hits = (battle: ICatalogBattle) =>
  payloads<{ hit: boolean; damage?: number }>(
    battle,
    GameEventType.AttackResolved,
  ).map(({ damage }) => damage);

/** The recorded events must still give the state the battle ended in. */
function expectReplay(battle: ICatalogBattle): void {
  const { id, events, currentState } = battle.session.getSession();
  expect(deriveState(id, events)).toEqual(currentState);
}

/** Fire one weapon at the building the target stands in. */
function shell(battle: ICatalogBattle, name: string): void {
  battle.session.applyHexAttack({
    attackerId: 'attacker',
    hex: at(battle, 'target').position,
    targetKind: 'building',
    weaponIds: [weapon(battle, name)],
  });
  battle.load([6, 6]);
  battle.session.advancePhase();
}

describe('a unit inside a building', () => {
  it('takes a hit less a tenth of the factor the phase began with', () => {
    const battle = catalogBattle(ATLAS, 3);
    build(battle, [at(battle, 'target').position], 3, 41);
    battle.fire(
      [weapon(battle, 'ac-20'), weapon(battle, 'medium-laser-1')],
      [6, 6, 3, 4, 6, 6, 3, 4],
    );
    // Both lose 5: the second is stopped whole, though 36 would absorb only 4.
    expect(hits(battle)).toEqual([15, 0]);
    expect(taken(battle)).toEqual([15]);
    expect(factor(battle)).toBe(31);
    expectReplay(battle);
  });

  it('is not shielded while its head stands out of the building', () => {
    const battle = catalogBattle(ATLAS, 3);
    build(battle, [at(battle, 'target').position], 1, 40);
    battle.fire([weapon(battle, 'ac-20')], [6, 6, 3, 4]);
    expect(hits(battle)).toEqual([20]);
    expect(factor(battle)).toBe(40);
  });

  it('is not shielded from a shooter in the same building', () => {
    const battle = catalogBattle(ATLAS, 3);
    build(
      battle,
      hexLine(at(battle, 'attacker').position, at(battle, 'target').position),
      3,
      40,
    );
    battle.fire([weapon(battle, 'ac-20')], [6, 6, 3, 4]);
    expect(hits(battle)).toEqual([20]);
    expect(factor(battle)).toBe(40);
  });

  it('is shielded from a kick', () => {
    const battle = catalogBattle(ATLAS, 1);
    build(battle, [at(battle, 'target').position], 3, 40);
    battle.session.advancePhase();
    // The side that moves first declares first.
    battle.session.completePhysicalAttack('target');
    battle.session.applyPhysicalAttack(
      'attacker',
      'target',
      'kick',
      'rightLeg',
    );
    battle.load([6, 6, 3]);
    battle.session.advancePhase();
    expect(taken(battle)).toEqual([16]);
    expect(factor(battle)).toBe(36);
  });
});

describe('infantry in a building that is shot at', () => {
  // A medium laser does 5: light lets 75 percent in, medium 50, heavy 25.
  it.each([
    [15, [4]],
    [40, [3]],
    [90, [1]],
    [120, []],
  ])('takes its share at construction factor %i', (cf, share) => {
    const battle = catalogBattle(ATLAS, 3, SQUAD);
    build(battle, [at(battle, 'target').position], 1, cf);
    shell(battle, 'medium-laser-1');
    expect(taken(battle)).toEqual(share);
    expectReplay(battle);
  });

  it('keeps the share of the class the building was built as', () => {
    const battle = catalogBattle(ATLAS, 3, SQUAD);
    build(battle, [at(battle, 'target').position], 1, 18);
    shell(battle, 'medium-laser-1');
    battle.nextWeaponPhase();
    // 13 is left, which alone would read as light.
    shell(battle, 'medium-laser-1');
    expect(taken(battle)).toEqual([3, 3]);
  });
});

describe('a building that collapses', () => {
  // Factor 15 and two floors: a tenth of 30, tripled for a platoon and doubled
  // for battle armor. The AC/20 lets 15 in first.
  it.each([
    ['a BattleMech', ATLAS, [3]],
    ['a platoon', PLATOON, [2, 9]],
    // Scripted dice name one trooper until he dies.
    ['battle armor', SQUAD, [5, 5, 1, 5, 1]],
  ])('falls on %s', (_name, target, damage) => {
    const battle = catalogBattle(ATLAS, 3, target);
    build(battle, [at(battle, 'target').position], 2, 15);
    shell(battle, 'ac-20');
    expect(factor(battle)).toBeUndefined();
    expect(taken(battle)).toEqual(damage);
    expect(
      payloads<ITerrainChangedPayload>(battle, GameEventType.TerrainChanged),
    ).toHaveLength(1);
    expectReplay(battle);
  });
});
