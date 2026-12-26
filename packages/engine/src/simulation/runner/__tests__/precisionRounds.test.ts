/**
 * The computer and the simulator weigh precision rounds as a player's battle
 * does (MegaMek 48fcb2f64a1b ComputeTargetToHitMods.java:266-273).
 */
import {
  GameEventType,
  type IAmmoSlotState,
  type IAttackDeclaredPayload,
  type IUnitGameState,
  MovementType,
} from '@/types/gameplay';

import { estimateAIAttackToHit } from '../../ai/AITargetToHitEstimate';
import { projectAIUnit } from '../../ai/AIUnitProjection';
import {
  buildScenario,
  createAC20,
  runPhaseWithResult,
  ScriptedAttackAI,
  SequenceRandom,
} from './weaponAttackEvents.test-helpers';

const MOVED = {
  hexesMovedThisTurn: 7,
  movementThisTurn: MovementType.Run,
};

function toHit(
  munition?: IAmmoSlotState['munition'],
  damage: Partial<IUnitGameState> = {},
) {
  const standard: IAmmoSlotState = {
    binId: 'standard',
    weaponType: 'ac-20',
    location: 'left_torso',
    remainingRounds: 5,
    maxRounds: 5,
    isExplosive: true,
  };
  const bin: IAmmoSlotState = {
    ...standard,
    binId: 'bin',
    location: 'right_torso',
    ...(munition && { munition }),
  };
  const gun = { ...createAC20('gun'), name: 'AC/20', ammoWeaponType: 'ac-20' };
  const scenario = buildScenario({
    attackerWeapons: [gun],
    attackerStateOverride: { ammoState: { bin, standard }, ...damage },
    targetStateOverride: MOVED,
  });
  const [attacker, target] = Object.values(scenario.state.units);
  const estimate = estimateAIAttackToHit(
    projectAIUnit(attacker, [gun], 4, {}),
    projectAIUnit(target, [], 4, {}),
    { weapon: gun },
  ).finalToHit;
  const { events } = runPhaseWithResult({
    ...scenario,
    botPlayer: new ScriptedAttackAI('gun'),
    random: new SequenceRandom([6, 6, 3, 4]),
  });
  const declared = events.find(
    ({ type }) => type === GameEventType.AttackDeclared,
  )!.payload as IAttackDeclaredPayload;
  return { estimate, fired: declared.toHitNumber! };
}

it('are 2 easier to hit a target with that ran 7 hexes', () => {
  const standard = toHit();
  const precision = toHit('precision');
  expect(standard.fired - precision.fired).toBe(2);
  expect(standard.estimate - precision.estimate).toBe(2);
});

it('give nothing once their torso is gone', () => {
  const lost = { destroyedLocations: ['right_torso'] };
  expect(toHit('precision', lost)).toEqual(toHit(undefined, lost));
});
