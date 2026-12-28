import { Facing, GameSide, type IUnitGameState } from '@/types/gameplay';

import { unitStateToToken } from '../unitStateToToken';
import { opponentUnitState } from './opponentUnitState.test-helpers';

const INFO = { name: 'Wasp WSP-1A', side: GameSide.Opponent };

describe('unitStateToToken board status flags', () => {
  it('projects live-play posture so the board can show a prone unit', () => {
    expect(
      unitStateToToken('unit-1', opponentUnitState({ prone: true }), INFO)
        .isProne,
    ).toBe(true);
    expect(
      unitStateToToken('unit-1', opponentUnitState(), INFO),
    ).not.toHaveProperty('isProne');
  });

  it('keeps a hidden contact free of posture', () => {
    const token = unitStateToToken(
      'unit-1',
      opponentUnitState({ prone: true }),
      INFO,
      {},
      { fogStatus: 'hidden' },
      true,
    );
    expect(token).not.toHaveProperty('isProne');
  });

  it('shows a unit whose pilot ejected as out of the battle', () => {
    expect(
      unitStateToToken('unit-1', opponentUnitState({ hasEjected: true }), INFO)
        .isDestroyed,
    ).toBe(true);
    expect(
      unitStateToToken('unit-1', opponentUnitState(), INFO).isDestroyed,
    ).toBe(false);
  });

  it('carries the active-unit flag only when set', () => {
    expect(
      unitStateToToken('unit-1', opponentUnitState(), INFO, {
        isActiveUnit: true,
      }).isActiveUnit,
    ).toBe(true);
    expect(
      unitStateToToken('unit-1', opponentUnitState(), INFO, {}),
    ).not.toHaveProperty('isActiveUnit');
  });
});
