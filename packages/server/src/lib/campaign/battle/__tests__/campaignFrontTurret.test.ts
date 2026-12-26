/** The computer turns a tank's front turret in a campaign battle, where the
 * battle takes the turn with the attack. */
import { expect, it } from '@jest/globals';

import vedette from '../../../../../../../public/data/units/vehicles/Vedette Medium Tank V-G7X.json';
import { playCampaignBattle } from '../campaignAutomation';
import { open, playerId } from './campaignBattleFixture';

const attacks = (sequencedTurns: boolean) =>
  playCampaignBattle(
    open({ sequencedTurns, opponentDesign: vedette, damaged: false }),
  ).commands.flatMap(({ action }) =>
    action.kind === 'Attack' && action.attackerId !== playerId ? [action] : [],
  );

it('fires with the front turret turned', () => {
  expect(attacks(true)).toContainEqual(
    expect.objectContaining({ frontTurretFacing: expect.any(Number) }),
  );
});

it('leaves the turret alone in a battle without sequenced turns', () => {
  const fired = attacks(false);
  expect(fired.length).toBeGreaterThan(0);
  for (const attack of fired)
    expect(attack).not.toHaveProperty('frontTurretFacing');
});
