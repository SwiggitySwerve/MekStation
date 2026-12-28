/** Infantry blows a bridge up, and whoever is on it falls. */
import type { ITerrainFeature } from '@/types/gameplay';

import { GameEventType, TerrainType } from '@/types/gameplay';
import { collapseBuildings } from '@/utils/gameplay/buildingCollapse';
import { computeStructureDamageTerrainChange } from '@/utils/gameplay/damageableCover';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { createTerrainChangedEvent } from '@/utils/gameplay/gameEvents/status';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { availableUnitOrders } from '@/utils/gameplay/unitOrders';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';
import { expectReloads } from './expectReloads';

const SAPPERS = 'infantry/foot-platoon-fwlm-sappers-2315+';
const RIFLES = 'infantry/foot-platoon-rifle';
const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const TANK = 'vehicles/Manticore Heavy Tank';
const HOVER = 'vehicles/Saracen Medium Hover Tank';
const VTOL = 'vehicles/Red Kite Attack VTOL';
const SUBMARINE = 'vehicles/Neptune Submarine (LRT)';

const bridge = (level: number, constructionFactor?: number) => ({
  type: TerrainType.Bridge,
  level,
  constructionFactor,
});
const WATER: ITerrainFeature = { type: TerrainType.Water, level: 2 };

/** The attacker stands on (or under) this. */
function on(
  source: string,
  features: readonly ITerrainFeature[],
): ICatalogBattle {
  const battle = catalogBattle(source, 10);
  const { hexes } = battle.session.getGrid();
  const { attacker } = battle.session.getSession().currentState.units;
  const key = coordToKey(attacker.position);
  hexes.set(key, {
    ...hexes.get(key)!,
    terrain: terrainStringFromFeatures(features),
  });
  return battle;
}

/** Blow the bridge under the attacker up, with these dice and then threes. */
function blow(battle: ICatalogBattle, dice: readonly number[] = []) {
  const grid = battle.session.getGrid();
  const log = battle.session.getSession();
  const { turn, phase, units } = log.currentState;
  const change = computeStructureDamageTerrainChange({
    grid,
    coord: units.attacker.position,
    damage: 1000,
    attackerId: 'target',
  })!;
  const queue = [...dice];
  const after = collapseBuildings(
    appendEvent(
      log,
      createTerrainChangedEvent(log.id, log.events.length, turn, phase, change),
    ),
    log.events.length,
    () => queue.shift() ?? 3,
    grid,
  );
  const events = after.events.slice(log.events.length + 1);
  return {
    events,
    before: units.attacker,
    unit: after.currentState.units.attacker,
  };
}

type Points = Readonly<Record<string, number>>;
const lost = (before: Points, after: Points) =>
  Object.keys(before).reduce(
    (sum, location) => sum + before[location] - after[location],
    0,
  );
const damageTo = ({ before, unit }: ReturnType<typeof blow>) =>
  lost(before.armor, unit.armor) + lost(before.structure, unit.structure);

const orders = ({ session }: ICatalogBattle) =>
  availableUnitOrders(session.getSession(), 'attacker').filter((order) =>
    order.includes('charges'),
  );

it('lets sappers blow the bridge they stand on up, themselves with it', () => {
  const battle = on(SAPPERS, [WATER, bridge(1, 40)]);
  const { position } = battle.session.getSession().currentState.units.attacker;
  // The battle's opening holds no terrain set later, so tell it.
  expect(orders(battle)).toEqual([]);
  const opened = catalogBattle(SAPPERS, 10, undefined, [], {
    terrain: [{ ...position, features: [WATER, bridge(1, 40)] }],
  });
  expect(orders(opened)).toEqual(['lay-charges']);
  opened.session.giveUnitOrder('attacker', 'lay-charges');
  for (let turn = 0; turn < 7; turn++) opened.nextWeaponPhase();
  opened.session.giveUnitOrder('attacker', 'detonate-charges');
  // The blast ends the battle, so no weapon phase follows.
  for (let phase = 0; phase < 6; phase++) opened.session.advancePhase();
  const log = opened.session.getSession();
  expect(
    log.events.find(({ type }) => type === GameEventType.HexAttackResolved)
      ?.payload,
  ).toMatchObject({ targetKind: 'bridge', weaponName: 'Demolition Charge' });
  expect(
    log.currentState.terrainOverrides?.[coordToKey(position)]?.terrain,
  ).not.toContain('bridge');
  // 30 men drown.
  expect(log.currentState.units.attacker.destroyed).toBe(true);
  expectReloads(log);
});

it("drops a 'Mech to the ground after a tenth of the factor", () => {
  const result = blow(on(ATLAS, [bridge(3, 90)]));
  expect(result.unit.prone).toBe(true);
  // 9 from the bridge, then 10 for each of 3 levels and one more.
  expect(damageTo(result)).toBe(9 + 40);
  expect(
    result.events.find(({ type }) => type === GameEventType.UnitFell)?.payload,
  ).toMatchObject({ reason: 'Building collapse' });
});

it("drops a 'Mech into the water, to its bottom", () => {
  const result = blow(on(ATLAS, [WATER, bridge(1, 10)]));
  // Half of the 20 to the surface, half of the 30 to the bottom.
  expect(damageTo(result)).toBe(1 + 10 + 15);
});

it('hurts a tank only from two levels up, and water takes it', () => {
  expect(damageTo(blow(on(TANK, [bridge(1, 10)])))).toBe(1);
  // 60 tons: 6 for each level and one more.
  expect(damageTo(blow(on(TANK, [bridge(2, 10)])))).toBe(1 + 18);
  expect(blow(on(TANK, [WATER, bridge(1, 10)])).unit.destroyed).toBe(true);
  expect(blow(on(HOVER, [WATER, bridge(1, 10)])).unit.destroyed).toBe(false);
  // A VTOL that is down stands on the bridge like any other vehicle.
  expect(blow(on(VTOL, [WATER, bridge(1, 10)])).unit.destroyed).toBe(true);
});

it('drops infantry: a die for each man on foot, each trooper of a squad', () => {
  const platoon = blow(on(RIFLES, [bridge(2, 10)]), [1, 2, 1]);
  // Three from the bridge, then half of 2 levels times 1 + 2 + 1.
  expect(damageTo(platoon)).toBe(3 + 4);
  // Two from the bridge on one trooper, then one on each of five.
  expect(damageTo(blow(on(SQUAD, [bridge(2, 10)])))).toBe(2 + 5);
  expect(blow(on(SQUAD, [WATER, bridge(1, 10)])).unit.destroyed).toBe(true);
});

// TWDamageManager.java:2444-2475: a collapse hit is not spared the air.
it('lets the air into the hit on infantry under a fallen building', () => {
  const XCT = 'infantry/foot-platoon-laser-xct';
  const losses = (taintKind?: 'poison') => {
    const battle = catalogBattle(XCT, 10, undefined, [], {
      ...(taintKind && {
        conditions: createEnvironmentalConditions({
          taint: 'tainted',
          taintKind,
        }),
      }),
    });
    const { position, combatState } =
      battle.session.getSession().currentState.units.attacker;
    if (combatState?.kind !== 'platoon') throw new Error('no platoon');
    const grid = battle.session.getGrid();
    const key = coordToKey(position);
    grid.hexes.set(key, {
      ...grid.hexes.get(key)!,
      terrain: terrainStringFromFeatures([
        {
          type: TerrainType.Building,
          level: 1,
          buildingId: 'hall',
          constructionFactor: 40,
        },
      ]),
    });
    return {
      lost: damageTo(blow(battle)),
      // Three times the collapse's 4, over what the kit divides damage by.
      clean: Math.ceil(12 / combatState.state.damageDivisor),
      doubled: Math.ceil(24 / combatState.state.damageDivisor),
    };
  };
  const clean = losses();
  expect(clean.lost).toBe(clean.clean);
  const poison = losses('poison');
  expect(poison.lost).toBe(poison.doubled);
});

it('falls on a ship below, which does not fall', () => {
  const result = blow(on(SUBMARINE, [WATER, bridge(3, 40)]));
  expect(damageTo(result)).toBe(12);
  expect(result.unit.destroyed).toBe(false);
});

it('leaves a bridge without a construction factor alone', () => {
  const battle = on(ATLAS, [bridge(1)]);
  expect(
    computeStructureDamageTerrainChange({
      grid: battle.session.getGrid(),
      coord: battle.session.getSession().currentState.units.attacker.position,
      damage: 1000,
      attackerId: 'target',
    }),
  ).toBeUndefined();
});
