/**
 * The computer holds a shot that needs 13 or more on two dice: it cannot hit
 * and only makes heat.
 */
import {
  estimateAIAttackToHit,
  hasEngageablePlannedWeapons,
} from '@/simulation/ai/AITargetToHitEstimate';
import { INERT_RESOURCE_PARAMETERS } from '@/simulation/ai/AITierRegistry';
import { AttackAI } from '@/simulation/ai/AttackAI';
import { planVolley } from '@/simulation/ai/BotPlayerVolley';
import { DEFAULT_BEHAVIOR } from '@/simulation/ai/types';
import { MovementType } from '@/types/gameplay';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle } from './catalogBattle';

const MARAUDER = 'battlemechs/3-succession-wars/standard/Marauder MAD-3R';

/** A Marauder that ran, and an Atlas `distance` hexes away that ran past. */
function running(distance: number, gunnery: number, hexes: number) {
  const { attacker, session, target } = catalogBattle(MARAUDER, distance);
  const { units } = session.getSession().currentState;
  const ran = (id: string, hexesMovedThisTurn: number) => ({
    ...units[id]!,
    movementThisTurn: MovementType.Run,
    hexesMovedThisTurn,
  });
  return {
    marauder: toAIUnitState(ran(attacker.id, 4), attacker.weapons, gunnery),
    enemy: toAIUnitState(ran(target.id, hexes), target.weapons, 4),
  };
}

const volley = ({ enemy, marauder }: ReturnType<typeof running>) =>
  planVolley(marauder, enemy, {
    attackAI: new AttackAI(),
    behavior: DEFAULT_BEHAVIOR,
    resource: INERT_RESOURCE_PARAMETERS,
  }).weapons;

it('fires nothing when every shot is impossible', () => {
  const scene = running(8, 7, 5);

  expect(volley(scene)).toEqual([]);
  expect(hasEngageablePlannedWeapons(scene.marauder, scene.enemy)).toBe(false);
});

it('leaves out the weapons that cannot hit and fires the rest', () => {
  const scene = running(8, 5, 5);
  const fired = volley(scene);
  const needs = (weapon: (typeof fired)[number]) =>
    estimateAIAttackToHit(scene.marauder, scene.enemy, { weapon }).finalToHit;

  expect(Math.max(...scene.marauder.weapons.map(needs))).toBeGreaterThan(12);
  expect(fired.length).toBeGreaterThan(0);
  expect(Math.max(...fired.map(needs))).toBeLessThanOrEqual(12);
});
