/** The buildings of the ready-made Urban map can be shot at, mined and hidden in. */
import type {
  IDamageAppliedPayload,
  IHexTerrain,
  ITerrainFeature,
} from '@/types/gameplay';

import { TerrainPreset } from '@/types/encounter';
import { GameEventType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexTargetKinds } from '@/utils/gameplay/hexTarget';
import {
  createGridFromHexTerrain,
  createGridFromTerrainPreset,
  hexTerrainFromGrid,
  seedHexTerrainFromGrid,
  terrainFeaturesAt,
} from '@/utils/gameplay/sessionTerrain';
import { availableUnitOrders } from '@/utils/gameplay/unitOrders';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const RADIUS = 8;
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';
const SAPPERS = 'infantry/foot-platoon-fwlm-sappers-2315+';

const town = createGridFromTerrainPreset(RADIUS, TerrainPreset.Urban);
const isBuilding = ({ features }: IHexTerrain) =>
  features.some(({ type }) => type === TerrainType.Building);
/** A building of the town as a battle records it. */
const { features } = seedHexTerrainFromGrid(town).find(isBuilding)!;

const standing = (battle: ICatalogBattle, id: 'attacker' | 'target') =>
  battle.session.getSession().currentState.units[id].position;

/** The same battle, but a unit stands on the given ground. */
function battleOn(
  ground: readonly ITerrainFeature[],
  inside: 'attacker' | 'target',
  attacker: string,
  target: string,
  distance: number,
): ICatalogBattle {
  const at = standing(catalogBattle(attacker, distance, target), inside);
  return catalogBattle(attacker, distance, target, [], {
    terrain: [{ ...at, features: ground }],
  });
}

const laser = ({ attacker }: ICatalogBattle) =>
  attacker.weapons.find(({ id }) => id.includes('medium-laser-1'))!.id;

const factorAt = (battle: ICatalogBattle, id: 'attacker' | 'target') =>
  terrainFeaturesAt(battle.session.getGrid(), standing(battle, id)).find(
    ({ type }) => type === TerrainType.Building,
  )?.constructionFactor;

const damageTaken = ({ session }: ICatalogBattle) =>
  session
    .getSession()
    .events.filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => payload as IDamageAppliedPayload)
    .filter(({ unitId }) => unitId === 'target')
    .reduce((sum, { damage }) => sum + damage, 0);

it('can be aimed at, each of them', () => {
  const buildings = hexTerrainFromGrid(town).filter(isBuilding);
  expect(buildings.length).toBeGreaterThan(10);
  for (const {
    coordinate: { q, r },
  } of buildings)
    expect(hexTargetKinds(town.hexes.get(`${q},${r}`), [])).toEqual([
      'building',
    ]);
});

it('lose construction factor to a shot', () => {
  const battle = battleOn(features, 'target', ATLAS, SQUAD, 3);
  battle.session.applyHexAttack({
    attackerId: 'attacker',
    hex: standing(battle, 'target'),
    targetKind: 'building',
    weaponIds: [laser(battle)],
  });
  battle.load([6, 6]);
  battle.session.advancePhase();
  expect(factorAt(battle, 'target')).toBe(35);
});

it('shelter a squad from a shot that hurts it in the open', () => {
  const [inside, outside] = [
    features,
    [{ type: TerrainType.Pavement, level: 0 }],
  ].map((ground) => {
    const battle = battleOn(ground, 'target', ATLAS, SQUAD, 3);
    battle.fire([laser(battle)], [6, 6]);
    return battle;
  });
  expect(damageTaken(outside!)).toBe(5);
  // From outside it is no target at all (`infantryInBuilding.scenario.test.ts`).
  expect(damageTaken(inside!)).toBe(0);
  expect(factorAt(inside!, 'target')).toBe(40);
});

it('are damaged by the charges of a platoon', () => {
  const battle = battleOn(features, 'attacker', SAPPERS, ATLAS, 10);
  const orders = () =>
    availableUnitOrders(battle.session.getSession(), 'attacker');
  expect(orders()).toContain('lay-charges');
  battle.session.giveUnitOrder('attacker', 'lay-charges');
  battle.nextWeaponPhase();
  battle.session.giveUnitOrder('attacker', 'set-charges');
  battle.nextWeaponPhase();
  battle.session.giveUnitOrder('attacker', 'detonate-charges');
  battle.nextWeaponPhase();
  // 14 troopers work one turn at 1.14 each, which is 16.
  expect(factorAt(battle, 'attacker')).toBe(24);
});

it('stay as they were in a battle that opened on an older map', () => {
  const old: readonly IHexTerrain[] = [
    {
      coordinate: { q: 1, r: 1 },
      elevation: 1,
      features: [{ type: TerrainType.Building, level: 1 }],
    },
    {
      coordinate: { q: 3, r: 1 },
      elevation: 1,
      features: [{ ...features[0]!, level: 1 }],
    },
  ];
  const grid = createGridFromHexTerrain(RADIUS, old);
  expect(grid.hexes.get('1,1')?.terrain).toBe(TerrainType.Building);
  expect(seedHexTerrainFromGrid(grid)).toEqual(old);
});
