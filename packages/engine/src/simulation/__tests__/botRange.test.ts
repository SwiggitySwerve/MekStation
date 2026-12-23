import {
  makeLrm10,
  makeMediumLaser,
} from '@/engine/__tests__/attackSessionFixtures';
import { toAIUnitState } from '@/engine/GameEngine.helpers';
import { Facing, GameSide } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { hexDistance } from '@/utils/gameplay/hexMath';

import type { IWeapon } from '../ai/types';

import { BotPlayer } from '../ai/BotPlayer';
import { SeededRandom } from '../core/SeededRandom';
import { createMinimalUnitState } from '../runner/SimulationRunnerSupport';

const enemyAt = { q: 0, r: 0 };

/** The distances the unit ends at, over ten seeds, starting from `from`. */
function distances(weapons: IWeapon[], from: number, rounds = 12): number[] {
  const unit = {
    ...toAIUnitState(
      {
        ...createMinimalUnitState('a', GameSide.Player, { q: 0, r: from }),
        facing: Facing.North,
      },
      weapons,
      4,
    ),
    ammo: Object.fromEntries(weapons.map(({ id }) => [id, rounds])),
  };
  const enemy = toAIUnitState(
    createMinimalUnitState('t', GameSide.Opponent, enemyAt),
    [makeMediumLaser('laser')],
    4,
  );
  return Array.from({ length: 10 }, (_, seed) => {
    const move = new BotPlayer(new SeededRandom(seed)).playMovementPhase(
      unit,
      createHexGrid({ radius: 20 }),
      { walkMP: 6, runMP: 9, jumpMP: 0 },
      [enemy],
    );
    return hexDistance(move?.payload.to ?? unit.position, enemyAt);
  });
}

const missiles = ['1', '2', '3'].map((id) => makeLrm10(id));
const lasers = ['1', '2', '3'].map((id) => makeMediumLaser(id));

describe('the distance the computer player fights at', () => {
  it('keeps a missile carrier outside its minimum range', () => {
    for (const distance of distances(missiles, 7)) {
      expect(distance).toBeGreaterThan(6);
      expect(distance).toBeLessThanOrEqual(8);
    }
    for (const distance of distances(missiles, 2))
      expect(distance).toBeGreaterThan(4);
  });

  it('brings short-range weapons close', () => {
    for (const distance of distances(lasers, 7))
      expect(distance).toBeLessThanOrEqual(3);
  });

  it('closes from beyond the range of every weapon', () => {
    for (const distance of distances(lasers, 18))
      expect(distance).toBeLessThanOrEqual(14);
  });

  it('closes when it can no longer shoot', () => {
    for (const distance of distances(missiles, 7, 0))
      expect(distance).toBeLessThanOrEqual(3);
  });
});
