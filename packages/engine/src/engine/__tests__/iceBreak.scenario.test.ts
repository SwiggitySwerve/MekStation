/**
 * Shooting the ice of a hex away (MegaMek 48fcb2f64a1b,
 * TWGameManager.java:12154-12163, 31469-31493, Terrains.java:618-620).
 */
import type { ITerrainFeature, IUnitFellPayload } from '@/types/gameplay';

import { GameEventType, TerrainType } from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const LASER = /medium laser/i;

/** The target stands two hexes ahead, on ice with `factor` left over water. */
function onIce(target: string, factor: number, under = [water(2)]) {
  const battle = catalogBattle(ATLAS, 2, target);
  const { session, attacker, load } = battle;
  const hex = session.getSession().currentState.units.target.position;
  const { hexes } = session.getGrid();
  const key = `${hex.q},${hex.r}`;
  hexes.set(key, {
    ...hexes.get(key)!,
    terrain: JSON.stringify([
      ...under,
      { type: TerrainType.Ice, level: 1, terrainFactor: factor },
    ]),
  });
  const laser = attacker.weapons.find(
    ({ name, location }) => LASER.test(name) && !/rear/i.test(location ?? ''),
  );
  if (!laser) throw new Error('No laser');
  session.applyHexAttack({
    attackerId: 'attacker',
    hex,
    targetKind: 'ice',
    weaponIds: [laser.id],
  });
  load([6, 6]);
  session.advancePhase();
  const log = session.getSession();
  return {
    log,
    target: log.currentState.units.target,
    fell: log.events.find(({ type }) => type === GameEventType.UnitFell)
      ?.payload as IUnitFellPayload | undefined,
    left: terrainFeaturesFromString(hexes.get(key)!.terrain),
  };
}

function water(level: number): ITerrainFeature {
  return { type: TerrainType.Water, level };
}

it('thins the ice, which holds until its factor is gone', () => {
  const { left, target, fell } = onIce(ATLAS, 40);
  expect(left).toEqual([
    water(2),
    { type: TerrainType.Ice, level: 1, terrainFactor: 35 },
  ]);
  expect(target.prone).not.toBe(true);
  expect(fell).toBeUndefined();
});

it("drops a 'Mech into the water once the ice is gone", () => {
  const { left, target, fell, log } = onIce(ATLAS, 5);
  expect(left).toEqual([water(2)]);
  // 100 tons, two levels down: 30, halved in the water.
  expect(fell).toMatchObject({ unitId: 'target', fallDamage: 15 });
  expect(target.prone).toBe(true);
  expect(
    hydrateGameSessionFromEvents(log.id, log.events).currentState.units.target,
  ).toEqual(target);
});

it('leaves a unit standing where nothing lies under the ice', () => {
  const { left, target } = onIce(ATLAS, 5, []);
  expect(left).toEqual([{ type: TerrainType.Clear, level: 0 }]);
  expect(target.prone).not.toBe(true);
});

it('can be shot at while it stands on the ice over deep water', () => {
  const { session, attacker, fire } = catalogBattle(ATLAS, 2, ATLAS);
  const { q, r } = session.getSession().currentState.units.target.position;
  const { hexes } = session.getGrid();
  hexes.set(`${q},${r}`, {
    ...hexes.get(`${q},${r}`)!,
    terrain: JSON.stringify([water(2), { type: TerrainType.Ice, level: 1 }]),
  });
  const laser = attacker.weapons.find(({ name }) => LASER.test(name))!;
  const { events } = fire([laser.id], [6, 6]);
  expect(events.map(({ type }) => type)).toContain(
    GameEventType.AttackDeclared,
  );
});

it.each([
  ['vehicles/Demolisher II Heavy Tank', true],
  ['vehicles/Pegasus Scout Hover Tank', false],
  ['infantry/clan-foot-point-rifle', true],
])('takes what cannot float: %s', (unit, lost) => {
  expect(onIce(unit, 5).target.destroyed).toBe(lost);
});
