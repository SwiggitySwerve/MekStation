import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  type IUnitGameState,
} from '@/types/gameplay';

import { unitStateToToken } from '../unitStateToToken';

function state(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
  return {
    id: 'unit-1',
    side: GameSide.Opponent,
    position: { q: 1, r: 1 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    ...overrides,
  };
}

const INFO = { name: 'Wasp WSP-1A', side: GameSide.Opponent };

describe('unitStateToToken board status flags', () => {
  it('projects live-play posture so the board can show a prone unit', () => {
    expect(
      unitStateToToken('unit-1', state({ prone: true }), INFO).isProne,
    ).toBe(true);
    expect(unitStateToToken('unit-1', state(), INFO)).not.toHaveProperty(
      'isProne',
    );
  });

  it('keeps a hidden contact free of posture', () => {
    const token = unitStateToToken(
      'unit-1',
      state({ prone: true }),
      INFO,
      {},
      { fogStatus: 'hidden' },
      true,
    );
    expect(token).not.toHaveProperty('isProne');
  });

  it('shows a unit whose pilot ejected as out of the battle', () => {
    expect(
      unitStateToToken('unit-1', state({ hasEjected: true }), INFO).isDestroyed,
    ).toBe(true);
    expect(unitStateToToken('unit-1', state(), INFO).isDestroyed).toBe(false);
  });

  it('carries the active-unit flag only when set', () => {
    expect(
      unitStateToToken('unit-1', state(), INFO, { isActiveUnit: true })
        .isActiveUnit,
    ).toBe(true);
    expect(unitStateToToken('unit-1', state(), INFO, {})).not.toHaveProperty(
      'isActiveUnit',
    );
  });
});
