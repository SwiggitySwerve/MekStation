/**
 * One punch order for both arms: one attack, a roll for each arm
 * (MegaMek 48fcb2f64 PunchAttackAction.java BOTH).
 */
import type { IPhysicalAttackResolvedPayload } from '@/types/gameplay';

import { GameEventType, GamePhase } from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';
import { declared } from './meleeBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

function melee(abilities: readonly string[] = []) {
  const { session } = catalogBattle(ATLAS, 1, ATLAS, [], {
    abilities: { attacker: abilities },
  });
  while (session.getSession().currentState.phase !== GamePhase.PhysicalAttack)
    session.advancePhase();
  // The target's side strikes first and passes.
  session.completePhysicalAttack('target');
  const blows = () =>
    declared(session.getSession().events).map(({ attackType, limb }) => [
      attackType,
      limb,
    ]);
  return { session, blows };
}

const BOTH = [
  ['punch', 'leftArm'],
  ['punch', 'rightArm'],
];

it('records a punch for each arm, rolls both and ends the melee', () => {
  const { session, blows } = melee();
  session.applyPhysicalAttack('attacker', 'target', 'punch', 'bothArms');
  expect(blows()).toEqual(BOTH);
  session.applyPhysicalAttack('attacker', 'target', 'kick', 'rightLeg');
  expect(blows()).toEqual(BOTH);

  session.advancePhase();
  const rolled = session
    .getSession()
    .events.filter(({ type }) => type === GameEventType.PhysicalAttackResolved)
    .map(({ payload }) => payload as IPhysicalAttackResolvedPayload);
  expect(rolled).toHaveLength(2);
  expect(rolled.every(({ roll }) => roll >= 2)).toBe(true);
});

it('counts as one of the two attacks of a Melee Master', () => {
  const { session, blows } = melee(['melee_master']);
  session.applyPhysicalAttack('attacker', 'target', 'punch', 'bothArms');
  session.applyPhysicalAttack('attacker', 'target', 'kick', 'rightLeg');
  expect(blows()).toEqual([...BOTH, ['kick', 'rightLeg']]);
  session.applyPhysicalAttack('attacker', 'target', 'kick', 'leftLeg');
  expect(blows()).toHaveLength(3);
});

it('declares neither arm when one of them may not punch', () => {
  const { session, blows } = melee(['melee_master']);
  session.applyPhysicalAttack('attacker', 'target', 'punch', 'rightArm');
  session.applyPhysicalAttack('attacker', 'target', 'punch', 'bothArms');
  expect(blows()).toEqual([['punch', 'rightArm']]);
});

it('is an order for a punch only', () => {
  const { session, blows } = melee();
  session.applyPhysicalAttack('attacker', 'target', 'kick', 'bothArms');
  expect(blows()).toEqual([]);
});
