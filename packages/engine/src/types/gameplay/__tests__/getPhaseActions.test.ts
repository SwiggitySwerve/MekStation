import { GamePhase } from '@/types/gameplay';

import { getPhaseActions } from '../GameplayUIPanelStateTypes';

const ids = (phase: GamePhase): string[] =>
  getPhaseActions(phase).map((action) => action.id);

describe('getPhaseActions', () => {
  it.each([
    [GamePhase.Initiative, []],
    [GamePhase.Movement, ['lock', 'skip']],
    [GamePhase.WeaponAttack, ['lock', 'clear', 'skip']],
    [GamePhase.PhysicalAttack, []],
    [GamePhase.Heat, ['continue']],
    [GamePhase.End, ['next-turn', 'concede']],
  ])('%s offers %j', (phase, expected) => {
    expect(ids(phase)).toEqual(expected);
  });
});
