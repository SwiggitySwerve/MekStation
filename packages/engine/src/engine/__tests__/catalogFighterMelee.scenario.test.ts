/**
 * Only 'Mechs kick and punch (KickAttackAction.java:161,
 * PunchAttackAction.java:156), and nothing physically attacks a flying fighter
 * (PhysicalAttackAction.java toHitIsImpossible, "can't target airborne units").
 */
import {
  GameEventType,
  type IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';

import { closeQuarters, computerAttacks, playerKick } from './meleeBattle';
import { simulatedDuel } from './simulatedDuel';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const FIGHTER = 'aerospace/Ahab AHB-443';
const DEMOLISHER = 'vehicles/Demolisher Heavy Tank (Defensive)';

const physicalInDuel = (file: string) =>
  [1, 2, 3].flatMap((seed) =>
    simulatedDuel(seed, file).filter(
      ({ type, payload }) =>
        type === GameEventType.PhysicalAttackDeclared &&
        ['kick', 'punch'].includes(
          (payload as IPhysicalAttackDeclaredPayload).attackType,
        ),
    ),
  );

it.each([
  ['fighters', FIGHTER],
  ['tanks', DEMOLISHER],
])('%s do not kick or punch in a simulated battle', (_name, file) => {
  expect(physicalInDuel(file)).toEqual([]);
});

it.each([
  ['a fighter kicks an Atlas', FIGHTER, ATLAS],
  ['a tank kicks an Atlas', DEMOLISHER, ATLAS],
  ['an Atlas kicks a flying fighter', ATLAS, FIGHTER],
])('not allowed: %s', (_what, attacker, target) => {
  const battle = closeQuarters(attacker, target);
  battle.session.completePhysicalAttack('target');
  const { choice, simulated } = computerAttacks(battle);
  expect(choice).toBeUndefined();
  expect(simulated).toEqual([]);
  expect(playerKick(battle)).toEqual([]);
});
