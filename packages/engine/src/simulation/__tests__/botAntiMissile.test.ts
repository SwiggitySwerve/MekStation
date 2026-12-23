import { makeMediumLaser } from '@/engine/__tests__/attackSessionFixtures';
import { toAIUnitState } from '@/engine/GameEngine.helpers';
import { Facing, GameSide } from '@/types/gameplay';

import type { IWeapon } from '../ai/types';

import { BotPlayer } from '../ai/BotPlayer';
import { SeededRandom } from '../core/SeededRandom';
import { createMinimalUnitState } from '../runner/SimulationRunnerSupport';

function shots(weapons: IWeapon[]) {
  const attacker = {
    ...createMinimalUnitState('a', GameSide.Player, { q: 0, r: 0 }),
    facing: Facing.South,
    secondaryFacing: Facing.South,
  };
  const target = createMinimalUnitState('t', GameSide.Opponent, {
    q: 0,
    r: 3,
  });
  return (
    new BotPlayer(new SeededRandom(1)).playAttackPhase(
      toAIUnitState(attacker, weapons, 4),
      [toAIUnitState(target, [], 4)],
    )?.payload.weapons ?? []
  );
}

describe('anti-missile systems', () => {
  const ams = makeMediumLaser('ams-1', {
    name: 'Anti-Missile System',
    damage: 2,
    heat: 1,
  });

  it('are never fired at an enemy unit', () => {
    expect(shots([makeMediumLaser('laser'), ams])).toEqual(['laser']);
    expect(shots([ams])).toEqual([]);
  });
});
