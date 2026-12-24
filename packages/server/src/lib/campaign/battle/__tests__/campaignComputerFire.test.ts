/**
 * The computer's rates of fire and aimed shots in a campaign battle. A battle
 * saved before turns were taken one by one accepts neither, so there it fires
 * plainly.
 */
import { expect, it } from '@jest/globals';

import { GameStatus } from '@/types/gameplay';

import argus from '../../../../../../../public/data/units/battlemechs/4-clan-invasion/advanced/Argus AGS-4D.json';
import { playCampaignBattle } from '../campaignAutomation';
import { open } from './campaignBattleFixture';

function attacksOf(sequencedTurns: boolean) {
  const end = playCampaignBattle(
    open({ sequencedTurns, opponentDesign: argus, damaged: false }),
  );
  expect(end.session.currentState.status).toBe(GameStatus.Completed);
  return end.commands.flatMap(({ action }) =>
    action.kind === 'Attack' ? [action] : [],
  );
}

it('fires a Rotary autocannon at a rate the computer chose', () => {
  const rates = attacksOf(true).flatMap(({ modesByWeaponId }) =>
    Object.values(modesByWeaponId ?? {}),
  );
  expect(rates).toContainEqual(expect.stringMatching(/^Burst[2-6]$/));
});

it('fires plainly in a battle without sequenced turns', () => {
  const attacks = attacksOf(false);
  expect(attacks.length).toBeGreaterThan(0);
  for (const attack of attacks) {
    expect(attack).not.toHaveProperty('modesByWeaponId');
    expect(attack).not.toHaveProperty('aimedLocation');
  }
});
