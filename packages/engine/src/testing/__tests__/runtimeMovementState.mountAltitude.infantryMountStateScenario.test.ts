import {
  tacticalMapInfantryMountStateCapability,
  tacticalMapInfantryMountStateDestination,
  tacticalMapInfantryMountStateGrid,
  tacticalMapInfantryMountStateUnit,
} from '@/testing/tactical-map.infantry-mount-state-scenario';
import { Facing, GameEventType, MovementType } from '@/types/gameplay';
import { createRuntimeMovementStateChangedEvent } from '@/utils/gameplay/gameEvents';
import { applyEvent } from '@/utils/gameplay/gameState';
import { stateWithUnit } from '@/utils/gameplay/gameState/__tests__/runtimeMovementState.helpers';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { deriveMovementRangeHexForDestination } from '@/utils/gameplay/movement/reachable';

describe('runtime movement mount and altitude replay', () => {
  it('replays infantry dismount state into projection and commit validation', () => {
    const mountedUnit = {
      ...tacticalMapInfantryMountStateUnit(true),
      unitHeight: 1,
    };
    const event = createRuntimeMovementStateChangedEvent(
      'game-1',
      1,
      1,
      mountedUnit.id,
      { source: 'infantry_mount_action', infantryMounted: false },
    );

    const nextState = applyEvent(stateWithUnit(mountedUnit), event);
    const dismounted = nextState.units[mountedUnit.id];
    const capability = tacticalMapInfantryMountStateCapability();
    const grid = tacticalMapInfantryMountStateGrid();
    const destination = tacticalMapInfantryMountStateDestination;
    const projection = deriveMovementRangeHexForDestination(
      dismounted,
      MovementType.Walk,
      grid,
      capability,
      destination,
    );

    expect(event.type).toBe(GameEventType.RuntimeMovementStateChanged);
    expect(dismounted).toMatchObject({ infantryMounted: false, unitHeight: 1 });
    expect(projection).toMatchObject({
      reachable: true,
      movementType: 'walk',
      movementMode: 'naval',
      mpCost: 1,
    });

    const committed = validateCommittedMovement({
      grid,
      unit: dismounted,
      to: destination,
      facing: Facing.Southeast,
      movementType: MovementType.Walk,
      capability,
      path: projection?.path,
    });

    expect(committed.valid).toBe(true);
    if (!committed.valid) {
      throw new Error(committed.details);
    }
    expect(committed.mpCost).toBe(projection?.mpCost);
    expect(committed.path).toEqual(projection?.path);
  });
});
