/** A fuel tank that is blown up explodes. */
import type { ITerrainFeature } from '@/types/gameplay';

import { GameEventType, TerrainType } from '@/types/gameplay';
import { damageStructure } from '@/utils/gameplay/fuelTankBlast';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '@/utils/gameplay/terrainEncoding';
import { availableUnitOrders } from '@/utils/gameplay/unitOrders';

import { catalogBattle } from './catalogBattle';
import { expectReloads } from './expectReloads';

const SAPPERS = 'infantry/foot-platoon-fwlm-sappers-2315+';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';

const tank = (fuelTankMagnitude?: number): ITerrainFeature => ({
  type: TerrainType.Building,
  level: 1,
  constructionFactor: 15,
  fuelTankElevation: 1,
  fuelTankMagnitude,
});

interface IScene {
  readonly target?: string;
  readonly strength?: number;
  /** What every die shows. */
  readonly die?: number;
  /** Terrain by its distance from the attacker, toward the target. */
  readonly between?: Readonly<Record<number, ITerrainFeature>>;
}

/** Blow up the tank under the attacker, three hexes from the target. */
function blow({ target = ATLAS, strength, die = 3, between = {} }: IScene) {
  const { session } = catalogBattle(ATLAS, 3, target);
  const log = session.getSession();
  const grid = session.getGrid();
  const { units } = log.currentState;
  const at = units.attacker.position;
  const step = Math.sign(units.target.position.r - at.r);
  const place = (distance: number, feature: ITerrainFeature) => {
    const key = coordToKey({ q: at.q, r: at.r + step * distance });
    grid.hexes.set(key, {
      ...grid.hexes.get(key)!,
      terrain: terrainStringFromFeatures([feature]),
    });
  };
  place(0, tank(strength));
  for (const [distance, feature] of Object.entries(between))
    place(Number(distance), feature);
  const after = damageStructure(
    log,
    { hex: at, damage: 15, attackerId: 'attacker' },
    { d6Roller: () => die, grid },
  );
  const events = after.events.slice(log.events.length);
  const taken = (id: string) =>
    events
      .filter(({ type }) => type === GameEventType.DamageApplied)
      .map(({ payload }) => payload as { unitId: string; damage: number })
      .filter(({ unitId }) => unitId === id)
      .map(({ damage }) => damage);
  const terrainAt = (distance: number) =>
    terrainFeaturesFromString(
      after.currentState.terrainOverrides?.[
        coordToKey({ q: at.q, r: at.r + step * distance })
      ]?.terrain ?? '',
    );
  return {
    taken,
    terrainAt,
    blasts: events.filter(
      ({ type }) => type === GameEventType.HexAttackResolved,
    ),
  };
}

it('hurts everyone around, 10 less for each hex', () => {
  const { taken } = blow({ strength: 45 });
  expect(taken('attacker')).toEqual(Array(9).fill(5));
  expect(taken('target')).toEqual([5, 5, 5]);
});

it('ends where a tenth of its strength does', () => {
  const { taken } = blow({ strength: 39 });
  expect(taken('attacker')).toEqual([5, 5, 5, 5, 5, 5, 5, 4]);
  expect(taken('target')).toEqual([]);
});

it('strikes every trooper of a squad', () => {
  const { taken } = blow({ target: SQUAD, strength: 40 });
  expect(taken('target')).toEqual([10, 10, 10, 10, 10]);
});

it('does nothing to anyone when the board gives the tank no strength', () => {
  const { blasts, taken, terrainAt } = blow({});
  expect(blasts).toEqual([]);
  expect(taken('attacker')).toEqual([]);
  expect(terrainAt(0)).toEqual([
    expect.objectContaining({ type: TerrainType.Rubble }),
  ]);
});

it('sets off the next tank and damages what else stands there', () => {
  const { blasts, terrainAt } = blow({
    strength: 40,
    between: {
      1: tank(20),
      2: { type: TerrainType.Bridge, level: 1, constructionFactor: 40 },
    },
  });
  expect(blasts).toHaveLength(2);
  // 10 of the second tank and 20 of the first.
  expect(terrainAt(2)).toEqual([
    expect.objectContaining({ constructionFactor: 10 }),
  ]);
});

it('spares a unit behind a higher building on 9 or more', () => {
  const between = {
    2: { type: TerrainType.Building, level: 3, constructionFactor: 90 },
  };
  const { taken: hit } = blow({ strength: 40, between });
  expect(hit('target')).toEqual([5, 5]);
  const { taken: safe } = blow({ strength: 40, between, die: 5 });
  expect(safe('target')).toEqual([]);
});

it('is laid and set off by sappers', () => {
  const { attacker } = catalogBattle(SAPPERS, 10).session.getSession()
    .currentState.units;
  const { q, r } = attacker.position;
  const battle = catalogBattle(SAPPERS, 10, undefined, [], {
    terrain: [{ q, r, features: [tank(20)] }],
  });
  const { session } = battle;
  expect(availableUnitOrders(session.getSession(), 'attacker')).toContain(
    'lay-charges',
  );
  session.giveUnitOrder('attacker', 'lay-charges');
  battle.nextWeaponPhase();
  session.giveUnitOrder('attacker', 'set-charges');
  battle.nextWeaponPhase();
  session.giveUnitOrder('attacker', 'detonate-charges');
  for (let phase = 0; phase < 6; phase++) session.advancePhase();
  const log = session.getSession();
  expect(
    log.events
      .filter(({ type }) => type === GameEventType.HexAttackResolved)
      .map(({ payload }) => payload),
  ).toEqual([
    expect.objectContaining({
      targetKind: 'fuel-tank',
      weaponName: 'Demolition Charge',
    }),
    expect.objectContaining({
      targetKind: 'fuel-tank',
      weaponName: 'Fuel Tank Explosion',
      damage: 20,
    }),
  ]);
  expect(log.currentState.units.attacker.destroyed).toBe(true);
  expectReloads(log);
});
