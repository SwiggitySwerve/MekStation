/**
 * The computer counts what plasma does to a target that does not heat up: 3D6
 * from a Clan Plasma Cannon, 2D6 more from a Plasma Rifle (MegaMek
 * 48fcb2f64a1b PlasmaCannonHandler.java:256-309, PlasmaRifleHandler.java:
 * 147-206).
 */
import { expectedDamage } from '@/simulation/ai/AIFireCoordinator';
import { INERT_RESOURCE_PARAMETERS } from '@/simulation/ai/AITierRegistry';
import { AttackAI } from '@/simulation/ai/AttackAI';
import { planVolley } from '@/simulation/ai/BotPlayerVolley';
import { DEFAULT_BEHAVIOR } from '@/simulation/ai/types';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle, catalogUnitFiles } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const TANK = 'vehicles/Demolisher Heavy Tank (Defensive)';
const WOLF = catalogUnitFiles('battlemechs').find((path) =>
  path.endsWith('/Arctic Wolf J'),
)!;

/** The Arctic Wolf's plasma cannon alone, against `targetFile`. */
function face(targetFile: string) {
  const { attacker, session, target } = catalogBattle(WOLF, 6, targetFile);
  const { units } = session.getSession().currentState;
  const cannon = attacker.weapons.filter((w) => /plasma/i.test(w.name));
  return {
    wolf: toAIUnitState(units[attacker.id], cannon, 4),
    enemy: toAIUnitState(units[target.id], target.weapons, 4),
  };
}

it('expects damage from a plasma cannon on a tank and none on a Mech', () => {
  const tank = face(TANK);
  const mech = face(ATLAS);

  expect(expectedDamage(tank.wolf, tank.enemy)).toBeGreaterThan(0);
  expect(expectedDamage(mech.wolf, mech.enemy)).toBe(0);
});

it('plans its volley with that damage', () => {
  const { enemy, wolf } = face(TANK);
  const { weapons } = planVolley(wolf, enemy, {
    attackAI: new AttackAI(),
    behavior: DEFAULT_BEHAVIOR,
    resource: INERT_RESOURCE_PARAMETERS,
  });

  expect(weapons.map(({ damage }) => damage)).toContain(10.5);
});
