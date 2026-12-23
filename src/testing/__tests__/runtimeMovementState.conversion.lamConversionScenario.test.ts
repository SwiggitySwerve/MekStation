import { tacticalMapLamAirMekCommitInput } from '@/testing/tactical-map.lam-conversion-scenario';
import { createRuntimeMovementStateChangedEvent } from '@/utils/gameplay/gameEvents';
import { applyEvent } from '@/utils/gameplay/gameState';
import { stateWithUnit } from '@/utils/gameplay/gameState/__tests__/runtimeMovementState.helpers';
import { deriveMovementRangeHexForDestination } from '@/utils/gameplay/movement/reachable';
import {
  AIRBORNE_LAM_AIRMEK_GROUND_MOVEMENT_BLOCKED_REASON,
  runtimeMovementAltitudeControlContext,
  runtimeMovementProjectionBlockedReason,
} from '@/utils/gameplay/movement/runtimeCapability';

describe('runtime movement conversion replay', () => {
  it('replays LAM AirMek WiGE altitude controls into movement projection state', () => {
    const lamInput = tacticalMapLamAirMekCommitInput();
    const capability = lamInput.capability;
    if (!capability) {
      throw new Error('LAM AirMek fixture must provide movement capability');
    }
    const unit = {
      ...lamInput.unit,
      lamAirMekAltitude: 1,
    };

    expect(
      runtimeMovementProjectionBlockedReason(unit, capability, 'wige'),
    ).toBeUndefined();
    expect(runtimeMovementAltitudeControlContext(unit)).toMatchObject({
      altitudeControlMode: 'wige',
      altitudeControlAltitude: 1,
      blockedReason: AIRBORNE_LAM_AIRMEK_GROUND_MOVEMENT_BLOCKED_REASON,
    });

    const event = createRuntimeMovementStateChangedEvent(
      'game-1',
      1,
      1,
      unit.id,
      {
        source: 'altitude_control_action',
        lamAirMekAltitude: 0,
        altitudeControlStepCount: 1,
        altitudeControlMpCost: 1,
        lamAirMekLandingControlRequired: true,
        lamAirMekLandingControlReason: 'landing with gyro or leg damage',
        lamAirMekLandingControlModifier: 1,
        lamAirMekLandingControlModifierDetails: [
          'Left Leg Foot Actuator destroyed +1',
        ],
      },
    );
    const nextState = applyEvent(stateWithUnit(unit), event);
    const landed = nextState.units[unit.id];

    expect(event.payload).toMatchObject({
      lamAirMekLandingControlRequired: true,
      lamAirMekLandingControlReason: 'landing with gyro or leg damage',
      lamAirMekLandingControlModifier: 1,
      lamAirMekLandingControlModifierDetails: [
        'Left Leg Foot Actuator destroyed +1',
      ],
    });

    expect(landed).toMatchObject({
      conversionMode: 'airmek',
      lamAirMekAltitude: 0,
      pendingAltitudeControlStepCount: 1,
      pendingAltitudeControlMpCost: 1,
    });
    expect(
      runtimeMovementProjectionBlockedReason(landed, capability, 'wige'),
    ).toBeUndefined();
    expect(runtimeMovementAltitudeControlContext(landed)).toBeUndefined();

    const projection = deriveMovementRangeHexForDestination(
      landed,
      lamInput.movementType,
      lamInput.grid,
      capability,
      lamInput.to,
    );

    expect(projection).toMatchObject({
      reachable: true,
      mpCost: 4,
      altitudeControlStepCount: 1,
      altitudeControlMpCost: 1,
    });
  });
});
