import { describe, expect, it } from '@jest/globals';

import type { IMovementCapability } from './reachable.test-helpers';

import {
  Facing,
  MovementType,
  TerrainType,
  createHexGrid,
  deriveMovementRangeHexForDestination,
  makeUnitAtOrigin,
  setHex,
} from './reachable.test-helpers';

describe('deriveMovementRangeHexForDestination', () => {
  it('uses infantry terrain profile for woods and elevation costs', () => {
    let grid = createHexGrid({ radius: 5 });
    grid = setHex(grid, { q: 1, r: 0 }, TerrainType.LightWoods, 0);
    grid = setHex(grid, { q: 0, r: 1 }, TerrainType.Clear, 1);
    const southeastFacingUnit = {
      ...makeUnitAtOrigin(),
      facing: Facing.Southeast,
    };
    const southFacingUnit = {
      ...makeUnitAtOrigin(),
      facing: Facing.South,
    };
    const cap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementMode: 'walk',
      movementTerrainProfile: 'infantry',
    };

    const woodsProjection = deriveMovementRangeHexForDestination(
      southeastFacingUnit,
      MovementType.Walk,
      grid,
      cap,
      { q: 1, r: 0 },
    );
    const elevationProjection = deriveMovementRangeHexForDestination(
      southFacingUnit,
      MovementType.Walk,
      grid,
      cap,
      { q: 0, r: 1 },
    );

    expect(woodsProjection).toMatchObject({
      reachable: true,
      mpCost: 1,
      terrainCost: 0,
      elevationCost: 0,
      movementMode: 'walk',
    });
    expect(elevationProjection).toMatchObject({
      reachable: true,
      mpCost: 1,
      elevationDelta: 1,
    });

    // The next hex has its full price: 1 and 2 for the level.
    const further = deriveMovementRangeHexForDestination(
      southFacingUnit,
      MovementType.Walk,
      setHex(
        createHexGrid({ radius: 5 }),
        { q: 0, r: 2 },
        TerrainType.Clear,
        1,
      ),
      { ...cap, walkMP: 3, runMP: 3 },
      { q: 0, r: 2 },
    );
    expect(further).toMatchObject({
      reachable: false,
      mpCost: 4,
      elevationCost: 2,
      movementInvalidReason: 'InsufficientMP',
    });
  });
});
