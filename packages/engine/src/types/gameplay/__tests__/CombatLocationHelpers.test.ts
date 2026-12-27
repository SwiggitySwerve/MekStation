import type { CombatLocation } from '@/types/gameplay/CombatLocationTypes';

import {
  getFrontCombatLocation,
  getTransferCombatLocation,
  isRearCombatLocation,
} from '@/types/gameplay/CombatLocationHelpers';

describe('combat location helpers', () => {
  it('identifies rear combat locations', () => {
    expect(isRearCombatLocation('center_torso_rear')).toBe(true);
    expect(isRearCombatLocation('left_torso_rear')).toBe(true);
    expect(isRearCombatLocation('right_torso_rear')).toBe(true);
    expect(isRearCombatLocation('center_torso')).toBe(false);
  });

  it.each<readonly [CombatLocation, CombatLocation]>([
    ['center_torso_rear', 'center_torso'],
    ['left_torso_rear', 'left_torso'],
    ['right_torso_rear', 'right_torso'],
    ['head', 'head'],
  ])('maps %s to front combat location %s', (input, expected) => {
    expect(getFrontCombatLocation(input)).toBe(expected);
  });

  it.each<readonly [CombatLocation, CombatLocation | null]>([
    ['left_arm', 'left_torso'],
    ['right_arm', 'right_torso'],
    ['left_leg', 'left_torso'],
    ['right_leg', 'right_torso'],
    ['left_torso', 'center_torso'],
    ['left_torso_rear', 'center_torso_rear'],
    ['right_torso', 'center_torso'],
    ['right_torso_rear', 'center_torso_rear'],
    ['head', null],
    ['center_torso', null],
    ['center_torso_rear', null],
  ])('maps %s to combat transfer location %s', (input, expected) => {
    expect(getTransferCombatLocation(input)).toBe(expected);
  });
});
