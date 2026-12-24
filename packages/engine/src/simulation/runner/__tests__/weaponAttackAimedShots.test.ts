/** Aimed shots in the simulator follow the rule of a player's battle. */
import type { IAttackEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IAIUnitState } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IDamageAppliedPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import {
  buildScenario,
  createLRM10,
  createMediumLaser,
  runPhaseWithResult,
  ScriptedAttackAI,
  SequenceRandom,
} from './weaponAttackEvents.test-helpers';

class AimsAtTheLeg extends ScriptedAttackAI {
  override playAttackPhase(attacker: IAIUnitState): IAttackEvent | null {
    const attack = super.playAttackPhase(attacker);
    return (
      attack && {
        ...attack,
        payload: {
          ...attack.payload,
          aimedLocations: { 'opponent-1': 'left_leg' },
        },
      }
    );
  }
}

function shoot(weapon = createMediumLaser(), aimRoll = [3, 4]) {
  const { events } = runPhaseWithResult({
    ...buildScenario({
      attackerWeapons: [weapon],
      targetStateOverride: { shutdown: true },
    }),
    botPlayer: new AimsAtTheLeg(weapon.id),
    // The attack roll, the aim roll, then an ordinary location roll of 10.
    random: new SequenceRandom([6, 6, ...aimRoll, 5, 5]),
  });
  const payloads = <T>(type: GameEventType) =>
    events.filter((e) => e.type === type).map((e) => e.payload as T);
  const [declared] = payloads<
    IAttackDeclaredPayload & { aimedLocation?: string }
  >(GameEventType.AttackDeclared);
  return {
    aimed: declared.aimedLocation,
    hits: payloads<IDamageAppliedPayload>(GameEventType.DamageApplied).map(
      ({ location }) => location,
    ),
  };
}

it('hits the aimed leg, or an ordinary location when the aim fails', () => {
  expect(shoot()).toEqual({ aimed: 'left_leg', hits: ['left_leg'] });
  expect(shoot(createMediumLaser(), [1, 1])).toEqual({
    aimed: 'left_leg',
    hits: ['left_arm'],
  });
});

it('does not aim missiles', () => {
  expect(shoot(createLRM10()).aimed).toBeUndefined();
});
