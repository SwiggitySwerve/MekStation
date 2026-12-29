import { duel, strike } from '@/engine/__tests__/meleeBattle';

import { attackChoices } from '../TacticalActionDock/gmAttackChoices';

it('names the attack in a GM ruling the same way as the melee order', () => {
  const battle = duel('battlemechs/2-star-league/standard/Atlas AS7-D');
  strike(battle, 'kick', [6, 6], 'rightLeg');
  expect(attackChoices(battle.session.getSession())[0].label).toContain(
    '\nKick · hit',
  );
});
