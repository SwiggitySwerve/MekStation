/** The simulator punches with the arm that reaches its target. */
import { GameSide } from '@/types/gameplay';
import { unitWith } from '@/utils/gameplay/__tests__/unitFlagDomain.test-helpers';
import { calculatePhysicalToHit } from '@/utils/gameplay/physicalAttacks';

import { BotPlayer } from '../../ai/BotPlayer';
import { DEFAULT_BEHAVIOR } from '../../ai/types';
import { SeededRandom } from '../../core/SeededRandom';
import { buildPhysicalAttackInput } from '../phases/physicalAttackInput';
import { selectPhysicalAttack } from '../phases/physicalAttackSelection';

it('punches a target on its left with the left arm', () => {
  const unit = unitWith('a', GameSide.Player, {});
  // South west of a unit facing north: the left side arc.
  const target = unitWith('t', GameSide.Opponent, {}, { q: -1, r: 1 });
  const state = { units: { a: unit, t: target } } as unknown as Parameters<
    typeof buildPhysicalAttackInput
  >[0]['state'];
  const toHit: NonNullable<
    Parameters<typeof selectPhysicalAttack>[0]['toHitFor']
  > = ({ declaredLimb, ...rest }) => {
    if (declaredLimb === 'bothArms') return null;
    const selection = { ...rest, declaredLimb };
    const found = calculatePhysicalToHit(
      buildPhysicalAttackInput({ state, unit, selection }).attackInput,
    );
    return found.allowed ? found.finalToHit : null;
  };

  const selection = selectPhysicalAttack({
    unit,
    enemies: [target],
    botPlayer: new BotPlayer(new SeededRandom(1), DEFAULT_BEHAVIOR),
    toHitFor: toHit,
  });

  expect(selection).toMatchObject({
    attackType: 'punch',
    declaredLimb: 'leftArm',
  });
});
