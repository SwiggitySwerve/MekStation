/**
 * To-hit modifiers of melee attacks (PhysicalAttackAction.java:176-305,
 * ChargeAttackAction.java:296-310, DfaAttackAction.java:336-358).
 */
import { MovementType } from '@/types/gameplay';
import { buildDefaultComponentDamageState } from '@/utils/gameplay/gameSessionAttackResolutionHelpers';
import {
  calculateChargeToHit,
  calculateDFAToHit,
  calculateKickToHit,
  calculatePushToHit,
} from '@/utils/gameplay/physicalAttacks';

import { closeQuarters, computerAttacks, playerKick } from './meleeBattle';
import { hasMoved } from './unitCircumstances';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const SUPERHEAVY = 'battlemechs/5-civil-war/standard/Omega SHP-4X';
const INDUSTRIAL_TSM =
  'battlemechs/4-clan-invasion/advanced/Buster BC XXI HaulerMech';
const MODULAR_ARMOR = 'battlemechs/5-civil-war/standard/Banshee BNC-11X';

/** The declared number of the player's kick, and of the simulator's attack. */
function kickNumbers(attacker: string, target: string) {
  const battle = closeQuarters(attacker, target);
  for (const id of ['target', 'attacker']) {
    hasMoved(battle.session, id, MovementType.Stationary, 0);
  }
  battle.session.completePhysicalAttack('target');
  const { simulated } = computerAttacks(battle);
  return {
    player: playerKick(battle)[0]?.toHitNumber,
    simulator: simulated.find(({ attackType }) => attackType === 'kick')
      ?.toHitNumber,
  };
}

describe('a kick on piloting 5 between standing units', () => {
  // Piloting 5 - 2 for the kick.
  it.each([
    ['with nothing special', ATLAS, ATLAS, 3],
    ['by a superheavy', SUPERHEAVY, ATLAS, 4],
    ['with industrial TSM', INDUSTRIAL_TSM, ATLAS, 5],
    ['with modular armor', MODULAR_ARMOR, ATLAS, 4],
  ])('%s', (_what, attacker, target, number) => {
    const { player, simulator } = kickNumbers(attacker, target);
    expect(player).toBe(number);
    expect(simulator).toBe(number);
  });
});

const input = {
  attackerTonnage: 100,
  pilotingSkill: 5,
  targetPilotingSkill: 3,
  componentDamage: buildDefaultComponentDamageState(),
};

it('adds the piloting difference to a charge', () => {
  const charge = calculateChargeToHit({
    ...input,
    attackType: 'charge',
    attackerRanThisTurn: true,
  });
  expect(charge.finalToHit).toBe(7);
});

// A player's battle cannot field battle armor yet, so these ask the rule.
it('adds 1 to a kick at battle armor', () => {
  const kick = calculateKickToHit({
    ...input,
    attackType: 'kick',
    targetUnitType: 'BattleArmor',
  });
  expect(kick.finalToHit).toBe(4);
});

it('counts battle armor as infantry too in a Death from Above', () => {
  const dfa = calculateDFAToHit({
    ...input,
    targetPilotingSkill: 5,
    attackType: 'dfa',
    attackerJumpedThisTurn: true,
    targetUnitType: 'BattleArmor',
  });
  expect(dfa.finalToHit).toBe(9);
});

it('leaves a push alone for a superheavy, which gets +2 for industrial TSM', () => {
  const push = calculatePushToHit({
    ...input,
    attackerTonnage: 150,
    hasIndustrialTSM: true,
    attackType: 'push',
  });
  expect(push.finalToHit).toBe(6);
});
