/** A building takes part of the hits on the units inside it, passes part of an
 * attack on itself to the infantry there, and falls on everyone when it goes. */
import type { IHexCoordinate, ITerrainChangedPayload } from '@/types/gameplay';

import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import { damageAgainst } from '@/simulation/ai/AIWeaponDamage';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { isStrikeId } from '@/utils/gameplay/buildingStrikeOrder';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import { createUnitFellEvent } from '@/utils/gameplay/gameEvents';
import { deriveState } from '@/utils/gameplay/gameState';
import { coordToKey, hexLine } from '@/utils/gameplay/hexMath';
import { weaponRangeProfile } from '@/utils/gameplay/range';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '@/utils/gameplay/terrainEncoding';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle, type ICatalogBattle } from './catalogBattle';
import { recordEvent } from './recordEvent';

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

  it('takes its share of the shot after the one that broke the building', () => {
    const battle = catalogBattle(ATLAS, 3, SQUAD);
    build(battle, [at(battle, 'target').position], 1, 5);
    battle.session.applyHexAttack({
      attackerId: 'attacker',
      hex: at(battle, 'target').position,
      targetKind: 'building',
      weaponIds: [
        weapon(battle, 'medium-laser-1'),
        weapon(battle, 'medium-laser-2'),
      ],
    });
    battle.load([6, 6]);
    battle.session.advancePhase();
    // Each laser lets 4 in, then the building falls for 1, doubled.
    expect(taken(battle)).toEqual([4, 4, 2]);
    expectReplay(battle);
  });

  it('takes its share of a punch, too', () => {
    const battle = catalogBattle(ATLAS, 1, SQUAD);
    build(battle, [at(battle, 'target').position], 2, 40);
    battle.session.applyHexAttack({
      attackerId: 'attacker',
      hex: at(battle, 'target').position,
      targetKind: 'building',
      weaponIds: ['strike:punch:leftArm'],
    });
    battle.session.advancePhase();
    expect(taken(battle)).toEqual([]);
    battle.load(Array.from({ length: 20 }, () => 3));
    battle.session.advancePhase();
    // A 100-ton punch does 10, of which half gets in.
    expect(factor(battle)).toBe(30);
    expect(taken(battle)).toEqual([5]);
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

/** The damage the map promises for each weapon: of the shots it may fire and of
 * the list of weapons. */
function promised(battle: ICatalogBattle, names: readonly string[]) {
  const { currentState } = battle.session.getSession();
  const token = (id: 'attacker' | 'target', side: GameSide) =>
    unitStateToToken(id, at(battle, id), {
      name: id,
      side,
      unitType: at(battle, id).unitType,
    });
  const attacker = token('attacker', GameSide.Player);
  const [hex] = deriveCombatRangeHexes({
    attacker,
    targetUnitId: 'target',
    hexes: [at(battle, 'target').position],
    grid: battle.session.getGrid(),
    tokens: [attacker, token('target', GameSide.Opponent)],
    weapons: names.map((name) => {
      const gun = battle.attacker.weapons.find(
        ({ id }) => id === weapon(battle, name),
      )!;
      return {
        id: gun.id,
        name: gun.name,
        location: gun.location ?? '',
        destroyed: false,
        firedThisTurn: false,
        heat: gun.heat,
        damage: gun.damage,
        ranges: weaponRangeProfile(gun),
      };
    }),
    combatState: currentState,
  });
  const listed = hex.weaponRangeOptions.map(({ damage }) => damage);
  expect(hex.availableWeaponDamage).toBe(
    listed.reduce((sum, damage) => sum + damage, 0),
  );
  return listed;
}

/** What the computer counts on for the same weapons. */
function counted(battle: ICatalogBattle, names: readonly string[]) {
  const { currentState, events, config } = battle.session.getSession();
  const target = toAIUnitState(at(battle, 'target'), battle.target.weapons, 4);
  const shooter = withAttackSight(
    toAIUnitState(at(battle, 'attacker'), battle.attacker.weapons, 4),
    [target],
    battle.session.getGrid(),
    { currentState, events, optionalRules: config.optionalRules },
  );
  return names.map((name) =>
    damageAgainst(
      battle.attacker.weapons.find(({ id }) => id === weapon(battle, name))!,
      target,
      shooter,
    ),
  );
}

describe('the damage expected of a shot into a building', () => {
  // Factor 40 takes 4 of every blow: one shell, a laser, long-range missiles in
  // fives and short-range ones singly.
  const GUNS = ['ac-20', 'medium-laser-1', 'lrm-20', 'srm-6'];

  it.each([
    ['promised to the player', promised],
    ['counted on by the computer', counted],
  ])('is what the building lets through, as %s', (_name, expected) => {
    const battle = catalogBattle(ATLAS, 3);
    expect(expected(battle, GUNS)).toEqual([20, 5, 20, 12]);
    build(battle, [at(battle, 'target').position], 3, 40);
    expect(expected(battle, GUNS)).toEqual([16, 1, 4, 0]);
  });

  it.each([
    ['promised to the player', promised],
    ['counted on by the computer', counted],
  ])('is whole from inside the same building, as %s', (_name, expected) => {
    const battle = catalogBattle(ATLAS, 3);
    build(
      battle,
      hexLine(at(battle, 'attacker').position, at(battle, 'target').position),
      3,
      40,
    );
    expect(expected(battle, GUNS)).toEqual([20, 5, 20, 12]);
  });

  it.each([
    ['promised to the player', promised],
    ['counted on by the computer', counted],
  ])('is nothing for a laser at a platoon, as %s', (_name, expected) => {
    const battle = catalogBattle(ATLAS, 3, PLATOON);
    expect(expected(battle, ['medium-laser-1'])[0]).toBeGreaterThan(0);
    build(battle, [at(battle, 'target').position], 1, 40);
    expect(expected(battle, ['medium-laser-1'])).toEqual([0]);
  });
});

describe('the computer against infantry in a building', () => {
  const declared = (battle: ICatalogBattle, type: GameEventType) =>
    payloads<{ attackerId: string }>(battle, type).filter(
      ({ attackerId }) => attackerId === 'attacker',
    );

  it('shells a building that would stop its shots at the platoon', () => {
    const battle = catalogBattle(ATLAS, 3, PLATOON);
    build(battle, [at(battle, 'target').position], 1, 40);
    battle.session.runAITurn(GameSide.Player);
    const [order] = payloads<{ targetKind: string; hex: IHexCoordinate }>(
      battle,
      GameEventType.HexAttackDeclared,
    );
    expect(order).toMatchObject({
      targetKind: 'building',
      hex: at(battle, 'target').position,
    });
    expect(declared(battle, GameEventType.AttackDeclared)).toEqual([]);
    battle.load(Array.from({ length: 60 }, () => 6));
    battle.session.advancePhase();
    expect(taken(battle).length).toBeGreaterThan(0);
    expectReplay(battle);
  });

  // PhysicalCalculator.java:319-322.
  it('kicks a building next door for the platoon in it, and fires as well', () => {
    const battle = catalogBattle(ATLAS, 1, PLATOON);
    build(battle, [at(battle, 'target').position], 1, 90);
    battle.session.runAITurn(GameSide.Player);
    const orders = payloads<{ weaponAttacks: { weaponId: string }[] }>(
      battle,
      GameEventType.HexAttackDeclared,
    );
    expect(orders).toHaveLength(1);
    const ids = orders[0].weaponAttacks.map(({ weaponId }) => weaponId);
    expect(ids.filter(isStrikeId)).toEqual([
      expect.stringMatching(/^strike:kick:/),
    ]);
    expect(ids.length).toBeGreaterThan(1);
    battle.load(Array.from({ length: 200 }, () => 3));
    battle.session.advancePhase();
    battle.session.advancePhase();
    expect(
      payloads<{ weaponId: string }>(
        battle,
        GameEventType.HexAttackResolved,
      ).filter(({ weaponId }) => isStrikeId(weaponId)),
    ).toHaveLength(1);
    expect(declared(battle, GameEventType.PhysicalAttackDeclared)).toEqual([]);
    expectReplay(battle);
  });

  it('leaves out the kick where its guns alone bring the building down', () => {
    const battle = catalogBattle(ATLAS, 1, PLATOON);
    build(battle, [at(battle, 'target').position], 1, 15);
    battle.session.runAITurn(GameSide.Player);
    const [order] = payloads<{ weaponAttacks: { weaponId: string }[] }>(
      battle,
      GameEventType.HexAttackDeclared,
    );
    const ids = order.weaponAttacks.map(({ weaponId }) => weaponId);
    expect(ids.length).toBeGreaterThan(1);
    expect(ids.filter(isStrikeId)).toEqual([]);
  });

  it.each([
    ['its torso', ATLAS, Facing.Southeast],
    ['its turret', 'vehicles/Manticore Heavy Tank', Facing.South],
  ])('turns %s to a building it does not face', (_name, source, facing) => {
    const battle = catalogBattle(source, 3, PLATOON);
    const phase = () => battle.session.getSession().currentState.phase;
    do battle.session.advancePhase();
    while (phase() !== GamePhase.Movement);
    battle.session.applyMovement(
      'attacker',
      at(battle, 'attacker').position,
      facing,
      MovementType.Walk,
    );
    battle.nextWeaponPhase();
    build(battle, [at(battle, 'target').position], 1, 40);
    battle.session.runAITurn(GameSide.Player);
    const [order] = payloads<{ weaponAttacks: { weaponId: string }[] }>(
      battle,
      GameEventType.HexAttackDeclared,
    );
    const forward = source === ATLAS ? 'lrm-20' : 'ppc';
    expect(order?.weaponAttacks.map(({ weaponId }) => weaponId)).toContainEqual(
      expect.stringContaining(forward),
    );
    expect(at(battle, 'attacker').facing).toBe(facing);
    expect(at(battle, 'attacker').secondaryFacing).not.toBe(facing);
    expectReplay(battle);
  });

  it.each([
    ['a prone BattleMech, one arm', ATLAS, true],
    ['a ProtoMech, its main gun or the rest', 'protomechs/Basilisk 2', false],
  ])('orders only the guns that may fire together: %s', (_, source, prone) => {
    const battle = catalogBattle(source, 3, PLATOON);
    if (prone)
      recordEvent(battle.session, ({ id, currentState }, sequence) =>
        createUnitFellEvent({
          gameId: id,
          sequence,
          turn: currentState.turn,
          phase: currentState.phase,
          unitId: 'attacker',
          fallDamage: 0,
          newFacing: at(battle, 'attacker').facing,
          pilotDamage: 0,
        }),
      );
    build(battle, [at(battle, 'target').position], 1, 40);
    battle.session.runAITurn(GameSide.Player);
    expect(declared(battle, GameEventType.HexAttackDeclared)).toHaveLength(1);
    expectReplay(battle);
  });

  it.each([
    ['a platoon in the open', PLATOON, 0],
    ['a BattleMech inside, which such an attack does not reach', ATLAS, 40],
    ['a hardened building, which lets nothing through', PLATOON, 120],
  ])('leaves the hex alone for %s', (_name, target, constructionFactor) => {
    const battle = catalogBattle(ATLAS, 3, target);
    if (constructionFactor > 0)
      build(battle, [at(battle, 'target').position], 3, constructionFactor);
    battle.session.runAITurn(GameSide.Player);
    expect(declared(battle, GameEventType.HexAttackDeclared)).toEqual([]);
  });
});
