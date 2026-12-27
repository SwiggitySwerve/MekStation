import {
  Facing,
  MovementType,
  type IMovementCapability,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { createRuntimeMovementStateChangedEvent } from '@/utils/gameplay/gameEvents';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { deriveMovementRangeHexForDestination } from '@/utils/gameplay/movement/reachable';
import {
  runtimeMovementAltitudeControlContext,
  runtimeMovementProjectionBlockedReason,
} from '@/utils/gameplay/movement/runtimeCapability';
import { createProtoMechCombatState } from '@/utils/gameplay/protomech/state';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

import { applyEvent } from '..';
import {
  runtimeMovementUnit,
  stateWithUnit,
} from './runtimeMovementState.helpers';

describe('runtime movement mount and altitude replay', () => {
  it('can clear stale runtime height when replaying conversion state', () => {
    const unit = runtimeMovementUnit({
      id: 'lam-1',
      conversionMode: 'mek',
      unitHeight: 1,
    });
    const event = createRuntimeMovementStateChangedEvent(
      'game-1',
      1,
      1,
      unit.id,
      {
        source: 'conversion_action',
        conversionMode: 'fighter',
        unitHeight: null,
      },
    );

    const nextState = applyEvent(stateWithUnit(unit), event);
    const converted = nextState.units[unit.id];

    expect(converted.conversionMode).toBe('fighter');
    expect(converted).not.toHaveProperty('unitHeight');
  });

  it.each([
    {
      name: 'represented vehicle',
      unitId: 'wige-1',
      combatState: {
        kind: 'vehicle' as const,
        state: createVehicleCombatState({
          unitId: 'wige-1',
          motionType: GroundMotionType.WIGE,
          originalCruiseMP: 4,
          armor: {},
          structure: {},
          altitude: 1,
        }),
      },
      change: { vehicleAltitude: 0 },
      landedState: { altitude: 0, motionType: GroundMotionType.WIGE },
      // Whether the landed unit is also asked for its controls and commits.
      commits: true,
    },
    {
      name: 'ProtoMek Glider',
      unitId: 'proto-glider-1',
      combatState: {
        kind: 'proto' as const,
        state: createProtoMechCombatState({
          unitId: 'proto-glider-1',
          chassisType: ProtoChassis.GLIDER,
          hasMainGun: false,
          armorByLocation: {},
          structureByLocation: {},
          altitude: 1,
        }),
      },
      change: { protoAltitude: 0 },
      landedState: { altitude: 0, chassisType: ProtoChassis.GLIDER },
      commits: false,
    },
  ])(
    'replays $name altitude controls into movement projection state',
    ({ unitId, combatState, change, landedState, commits }) => {
      const unit = runtimeMovementUnit({
        id: unitId,
        facing: Facing.Southeast,
        combatState,
      });
      const capability: IMovementCapability = {
        walkMP: 4,
        runMP: 6,
        jumpMP: 0,
        movementMode: 'wige',
      };

      expect(
        runtimeMovementProjectionBlockedReason(unit, capability, 'wige'),
      ).toBeUndefined();
      expect(runtimeMovementAltitudeControlContext(unit)).toMatchObject({
        altitudeControlMode: 'wige',
        altitudeControlAltitude: 1,
      });

      const event = createRuntimeMovementStateChangedEvent(
        'game-1',
        1,
        1,
        unit.id,
        {
          source: 'altitude_control_action',
          ...change,
          altitudeControlStepCount: 1,
          altitudeControlMpCost: 1,
        },
      );
      const nextState = applyEvent(stateWithUnit(unit), event);
      const landed = nextState.units[unit.id];

      expect(landed.combatState).toMatchObject({
        kind: combatState.kind,
        state: landedState,
      });
      expect(landed).toMatchObject({
        pendingAltitudeControlStepCount: 1,
        pendingAltitudeControlMpCost: 1,
      });
      expect(
        runtimeMovementProjectionBlockedReason(landed, capability, 'wige'),
      ).toBeUndefined();
      if (commits) {
        expect(runtimeMovementAltitudeControlContext(landed)).toBeUndefined();
      }

      const grid = createHexGrid({ radius: 2 });
      const destination = { q: 1, r: 0 };
      const projection = deriveMovementRangeHexForDestination(
        landed,
        MovementType.Walk,
        grid,
        capability,
        destination,
      );
      expect(projection).toMatchObject({
        reachable: true,
        mpCost: 2,
        altitudeControlStepCount: 1,
        altitudeControlMpCost: 1,
      });
      if (!commits) return;

      const committed = validateCommittedMovement({
        grid,
        unit: landed,
        to: destination,
        facing: Facing.Southeast,
        movementType: MovementType.Walk,
        capability,
        path: projection?.path,
      });
      expect(committed).toMatchObject({ valid: true, mpCost: 2 });
    },
  );
});
