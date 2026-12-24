/** The simulator calls no shots, but resolves one it is given like a battle. */
import type { IAttackEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IAIUnitState } from '@/simulation/ai/types';
import type { IDamageAppliedPayload } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { CALLED_SHOTS } from '@/utils/gameplay/calledShotsId';

import {
  buildScenario,
  createMediumLaser,
  runPhaseWithResult,
  ScriptedAttackAI,
  SequenceRandom,
} from './weaponAttackEvents.test-helpers';

class CallsLow extends ScriptedAttackAI {
  override playAttackPhase(attacker: IAIUnitState): IAttackEvent | null {
    const attack = super.playAttackPhase(attacker);
    return (
      attack && {
        ...attack,
        payload: {
          ...attack.payload,
          calledShots: { [createMediumLaser().id]: 'low' },
        },
      }
    );
  }
}

function hits(optionalRules: readonly string[]) {
  const { events } = runPhaseWithResult({
    ...buildScenario({ attackerWeapons: [createMediumLaser()] }),
    botPlayer: new CallsLow(createMediumLaser().id),
    // The attack roll, then a die of 5: the right leg on the Low table.
    random: new SequenceRandom([6, 6, 5, 5, 5]),
    optionalRules,
  });
  return events
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => (payload as IDamageAppliedPayload).location);
}

it('rolls a called shot on its own table only with the rule on', () => {
  expect(hits([CALLED_SHOTS])).toEqual(['right_leg']);
  expect(hits([])).not.toEqual(['right_leg']);
});
