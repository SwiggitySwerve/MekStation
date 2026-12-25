/** Aimed shots in the simulator follow the rule of a player's battle. */
import type { IAttackEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IAIUnitState } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IDamageAppliedPayload,
} from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core';
import { Facing, GameEventType } from '@/types/gameplay';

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

function computerDeclares(
  scenario: Omit<Parameters<typeof buildScenario>[0], 'attackerWeapons'>,
) {
  const { events } = runPhaseWithResult({
    ...buildScenario({
      attackerWeapons: [createMediumLaser()],
      ...scenario,
    }),
    botPlayer: new BotPlayer(new SeededRandom(1)),
    random: new SequenceRandom([6, 6, 3, 4, 5, 5]),
  });
  const declared = events.find((e) => e.type === GameEventType.AttackDeclared);
  return (declared?.payload as { aimedLocation?: string }).aimedLocation;
}

const shut = { shutdown: true };

it('the computer aims at the weakest location of an immobile target', () => {
  expect(computerDeclares({ targetStateOverride: shut })).toBe('right_torso');
  expect(
    computerDeclares({
      targetStateOverride: shut,
      targetArmorOverride: { left_leg: 0 },
    }),
  ).toBe('left_leg');
  // A lost location is not aimed at, and an arm with no big gun is left alone.
  expect(
    computerDeclares({
      targetStateOverride: { ...shut, destroyedLocations: ['left_leg'] },
      targetStructureOverride: { left_leg: 0 },
      targetArmorOverride: { left_leg: 0, right_arm: 0 },
    }),
  ).toBe('right_torso');
});

it('judges the rear armor of a torso from behind', () => {
  const targetArmorOverride = { center_torso_rear: 0 };
  expect(
    computerDeclares({ targetStateOverride: shut, targetArmorOverride }),
  ).toBe('right_torso');
  expect(
    computerDeclares({
      targetStateOverride: { ...shut, facing: Facing.Southeast },
      targetArmorOverride,
    }),
  ).toBe('center_torso');
});

it('aims at an arm that carries a big gun', () => {
  const gun = {
    ...createMediumLaser('big-gun'),
    name: 'AC/20',
    damage: 20,
    location: 'right_arm',
  };
  expect(
    computerDeclares({
      targetStateOverride: shut,
      targetArmorOverride: { right_arm: 0 },
      targetWeapons: [gun],
    }),
  ).toBe('right_arm');
});

it('aims a moving target only by computer, on a low number, at thin armor', () => {
  const computer = { targetingComputerEquipment: true, gunnery: 2 };
  const thin = { left_torso: 2 };
  expect(
    computerDeclares({
      attackerStateOverride: computer,
      targetArmorOverride: thin,
    }),
  ).toBe('left_torso');
  // No computer.
  expect(
    computerDeclares({
      attackerStateOverride: { gunnery: 2 },
      targetArmorOverride: thin,
    }),
  ).toBeUndefined();
  // Gunnery 4 less 1 is 3, and 3 more for aiming is past 5.
  expect(
    computerDeclares({
      attackerStateOverride: { ...computer, gunnery: 4 },
      targetArmorOverride: thin,
    }),
  ).toBeUndefined();
  // One medium laser does not tell on full armor.
  expect(computerDeclares({ attackerStateOverride: computer })).toBeUndefined();
});
