import * as H from '../useGameMovementPlanning.test-helpers';

const { Facing, MovementType, describe, expect, it, movementPathFromRangeHex } =
  H;

type IGameSession = H.IGameSession;
type IMovementRangeHex = H.IMovementRangeHex;
describe('movement projection path planning', () => {
  const selectedUnitState = {
    id: 'unit-a',
    position: { q: 0, r: 0 },
    facing: Facing.North,
  } as IGameSession['currentState']['units'][string];

  const projectedRangeHex: IMovementRangeHex = {
    hex: { q: 1, r: 0 },
    mpCost: 3,
    terrainCost: 1,
    elevationDelta: 1,
    elevationCost: 1,
    path: [
      { q: 0, r: 0 },
      { q: 0, r: 1 },
      { q: 1, r: 0 },
    ],
    heatGenerated: 2,
    movementMode: 'tracked',
    reachable: true,
    movementType: MovementType.Run,
  };

  it('uses the projected range path', () => {
    expect(
      movementPathFromRangeHex(projectedRangeHex, selectedUnitState.position),
    ).toBe(projectedRangeHex.path);
  });
});
