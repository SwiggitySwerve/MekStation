import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import {
  appendMaxTechHeatCritical,
  getMaxTechHeatCriticalLocation,
} from '@/utils/gameplay/heatCriticalDamage';

describe('MaxTech heat critical damage', () => {
  it('maps MegaMek random Mek location indexes to BattleMech locations', () => {
    expect(getMaxTechHeatCriticalLocation(0)).toBe('head');
    expect(getMaxTechHeatCriticalLocation(1)).toBe('center_torso');
    expect(getMaxTechHeatCriticalLocation(2)).toBe('right_torso');
    expect(getMaxTechHeatCriticalLocation(3)).toBe('left_torso');
    expect(getMaxTechHeatCriticalLocation(4)).toBe('right_arm');
    expect(getMaxTechHeatCriticalLocation(5)).toBe('left_arm');
    expect(getMaxTechHeatCriticalLocation(6)).toBe('right_leg');
    expect(getMaxTechHeatCriticalLocation(7)).toBe('left_leg');
  });

  it('lets Hot Dog avoid the critical with a roll one lower', () => {
    const avoidWith = (targetNumberModifier: number) => {
      const dice = [3, 4];
      const locationIndexRoller = jest.fn(() => 2);
      const log = { currentState: { units: {} } } as ICombatLog;
      appendMaxTechHeatCritical(log, {
        unitId: 'player-1',
        heat: 36,
        d6Roller: () => dice.shift() ?? 1,
        locationIndexRoller,
        targetNumberModifier,
      });
      return locationIndexRoller.mock.calls.length === 0;
    };
    expect(avoidWith(0)).toBe(false);
    expect(avoidWith(-1)).toBe(true);
  });
});
