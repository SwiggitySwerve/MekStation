/** A bogged-down 'Mech may not kick (KickAttackAction.java:165). */
import { createUnitStuckEvent } from '@/utils/gameplay/gameEvents';

import { closeQuarters, computerAttacks, playerKick } from './meleeBattle';
import { recordEvent } from './recordEvent';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

function boggedDown() {
  const battle = closeQuarters(ATLAS, ATLAS);
  recordEvent(
    battle.session,
    ({ id, currentState: { turn, phase } }, sequence) =>
      createUnitStuckEvent({
        gameId: id,
        sequence,
        turn,
        phase,
        unitId: 'attacker',
      }),
  );
  battle.session.completePhysicalAttack('target');
  return battle;
}

describe('a bogged-down Atlas', () => {
  it('cannot be ordered to kick', () => {
    expect(playerKick(boggedDown())).toEqual([]);
  });

  it('is not made to kick by the computer, here or in the simulator', () => {
    const { choice, simulated } = computerAttacks(boggedDown());
    expect(choice?.attackType).not.toBe('kick');
    expect(simulated.map(({ attackType }) => attackType)).not.toContain('kick');
  });
});
