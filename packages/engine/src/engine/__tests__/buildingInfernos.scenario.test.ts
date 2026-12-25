/**
 * Inferno missiles on a building burn everyone in its hex (MegaMek 48fcb2f64
 * InfernoBuildingHexResolver.java, TWGameManager.java:7490-7495).
 */
import type { IAttackResolvedPayload } from '@/types/gameplay';

import { GameEventType, TerrainType } from '@/types/gameplay';
import { averageBurnInside } from '@/utils/gameplay/buildingInfernos';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { catalogBattle, withInfernos } from './catalogBattle';
import { expectReloads } from './expectReloads';

const GUILLOTINE = 'battlemechs/1-age-of-war/advanced/Guillotine GLT-3N';
const GRIFFIN = 'battlemechs/2-star-league/advanced/Griffin GRF-2N';
const PLATOON = 'infantry/foot-platoon-rifle';
const SQUAD = 'battlearmor/Achileus Light Battle Armor [Flamer](Sqd4)';
const TANK = 'vehicles/Demolisher Heavy Tank (Defensive)';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/**
 * Six missiles of each rack hit the building next door; each die for a missile
 * is `die`.
 */
function burn(
  target: string,
  constructionFactor: number,
  die: number,
  shooter = GUILLOTINE,
) {
  const battle = catalogBattle(withInfernos(shooter), 1, target);
  const { session, attacker, load } = battle;
  const before = session.getSession().currentState.units.target;
  const grid = session.getGrid();
  const key = coordToKey(before.position);
  grid.hexes.set(key, {
    ...grid.hexes.get(key)!,
    terrain: terrainStringFromFeatures([
      { type: TerrainType.Building, level: 1, constructionFactor },
    ]),
  });
  const from = session.getSession().events.length;
  session.applyHexAttack({
    attackerId: 'attacker',
    hex: before.position,
    targetKind: 'building',
    weaponIds: attacker.weapons
      .filter(({ name }) => /srm 6/i.test(name))
      .map(({ id }) => id),
  });
  load([6, 6, ...Array.from({ length: 60 }, () => die)]);
  session.advancePhase();
  const log = session.getSession();
  expectReloads(log);
  const events = log.events.slice(from);
  return {
    before,
    log,
    after: log.currentState.units.target,
    events,
    burned: events
      .filter(({ type }) => type === GameEventType.AttackResolved)
      .map(({ payload }) => payload as IAttackResolvedPayload),
    grid,
  };
}

// Three troopers a missile, of the 6 the class lets 75, 50, 25 or 0 percent in.
it.each([
  [15, 5 * 3],
  [40, 3 * 3],
  [90, 2 * 3],
  [150, 0],
])('burns a platoon in a building of factor %i', (factor, troopers) => {
  const { before, after } = burn(PLATOON, factor, 5);
  expect(before.structure.platoon! - after.structure.platoon!).toBe(troopers);
});

it('shields them until the phase ends, whatever the first rack did', () => {
  // The first rack brings a factor of 12 down, but not one of 15.
  const [fallen, standing] = [12, 15].map((factor) => {
    const { burned } = burn(PLATOON, factor, 5, GRIFFIN);
    return burned.map(({ damage }) => damage);
  });
  expect(fallen).toHaveLength(2);
  expect(fallen).toEqual(standing);
});

it('strikes nobody on a 4', () => {
  for (const target of [PLATOON, ATLAS]) {
    const { burned } = burn(target, 40, 4);
    expect(burned).toEqual([]);
  }
});

it('kills a trooper of battle armor for every third missile', () => {
  const { before, after } = burn(SQUAD, 40, 5);
  const alive = ({ structure }: typeof before) =>
    Object.values(structure).filter((points) => points > 0).length;
  expect(alive(before) - alive(after)).toBe(2);
});

it("heats a 'Mech by two points a missile and hurts nothing", () => {
  const { burned, before, after } = burn(ATLAS, 40, 5);
  expect(burned).toEqual([
    expect.objectContaining({ damage: 0, targetHeat: 12, hit: true }),
  ]);
  expect(after.armor).toEqual(before.armor);
});

it('burns a vehicle missile by missile, in one line of the log', () => {
  const { burned } = burn(TANK, 40, 5);
  expect(burned).toHaveLength(1);
  expect(burned[0].damage).toBe(0);
  expect(burned[0].hitGroups?.length).toBeGreaterThan(1);
});

it('tells the computer what to expect', () => {
  const { before, grid, log } = burn(PLATOON, 40, 4);
  const expected = averageBurnInside(
    { events: [], currentState: log.currentState },
    { board: grid, damage: 12, hex: before.position },
    before,
  );
  // A third of six missiles, half of them kept out, three troopers each.
  expect(expected).toBeCloseTo(3);
});
