import { describe, expect, it } from '@jest/globals';

import {
  AIRBORNE_LAM_AIRMEK_GROUND_MOVEMENT_BLOCKED_REASON,
  AIRBORNE_LAM_FIGHTER_GROUND_MOVEMENT_BLOCKED_REASON,
  lamAeroState,
  lamCapability,
  resolveRuntimeMovementCapability,
  runtimeMovementAltitudeControlContext,
  runtimeMovementProjectionBlockedReason,
  runtimeUnitHeightForMovement,
  unitState,
} from './runtimeCapability.test-helpers';

describe('runtime movement capability', () => {
  it('projects LAM AirMek conversion as WiGE motive, AirMek MP, and height zero from runtime state', () => {
    const capability = lamCapability(2);

    expect(
      resolveRuntimeMovementCapability(
        unitState({ conversionMode: 'airmek' }),
        capability,
      ),
    ).toMatchObject({
      walkMP: 6,
      runMP: 9,
      movementMode: 'wige',
      movementHeatProfile: 'airmek',
      unitHeight: 0,
    });
    expect(
      resolveRuntimeMovementCapability(
        unitState({ conversionMode: 1 }),
        capability,
      ),
    ).toMatchObject({
      walkMP: 6,
      runMP: 9,
      movementMode: 'wige',
      movementHeatProfile: 'airmek',
      unitHeight: 0,
    });
    expect(
      runtimeUnitHeightForMovement(
        unitState({ conversionMode: 'mek' }),
        capability,
      ),
    ).toBe(1);
  });

  it('projects grounded LAM Fighter conversion as wheeled aerospace taxi movement from runtime state', () => {
    const capability = lamCapability(5);

    const resolved = resolveRuntimeMovementCapability(
      unitState({ conversionMode: 'fighter' }),
      capability,
    );

    expect(resolved).toMatchObject({
      walkMP: 2,
      runMP: 2,
      jumpMP: 0,
      conversionThrustMP: 5,
      movementMode: 'wheeled',
      unitHeight: 0,
    });
    expect(
      resolveRuntimeMovementCapability(
        unitState({ conversionMode: 'fighter' }),
        resolved,
      ),
    ).toEqual(resolved);
    expect(
      resolveRuntimeMovementCapability(
        unitState({ conversionMode: 2 }),
        capability,
      ),
    ).toMatchObject({
      walkMP: 2,
      runMP: 2,
      jumpMP: 0,
      movementMode: 'wheeled',
      unitHeight: 0,
    });
  });

  it('keeps airborne LAM Fighter conversion on aerospace thrust and blocks ground projection fallback', () => {
    const capability = lamCapability(5);
    const airborneFighter = unitState({
      conversionMode: 'fighter',
      combatState: lamAeroState(5),
    });

    const resolved = resolveRuntimeMovementCapability(
      airborneFighter,
      capability,
    );

    expect(resolved).toMatchObject({
      walkMP: 5,
      runMP: 8,
      jumpMP: 0,
      conversionThrustMP: 5,
      unitHeight: 0,
    });
    expect(
      runtimeMovementProjectionBlockedReason(
        airborneFighter,
        capability,
        'walk',
      ),
    ).toBe(AIRBORNE_LAM_FIGHTER_GROUND_MOVEMENT_BLOCKED_REASON);
    expect(
      runtimeMovementProjectionBlockedReason(
        unitState({ conversionMode: 'fighter' }),
        capability,
        'wheeled',
      ),
    ).toBeUndefined();
  });

  it('keeps airborne LAM AirMek conversion on WiGE capability but blocks ground projection fallback', () => {
    const capability = lamCapability(2);
    const airborneAirMek = unitState({
      conversionMode: 'airmek',
      combatState: lamAeroState(2),
    });

    expect(
      resolveRuntimeMovementCapability(airborneAirMek, capability),
    ).toMatchObject({
      walkMP: 6,
      runMP: 9,
      movementMode: 'wige',
      movementHeatProfile: 'airmek',
      unitHeight: 0,
    });
    expect(
      runtimeMovementProjectionBlockedReason(
        airborneAirMek,
        capability,
        'wige',
      ),
    ).toBe(AIRBORNE_LAM_AIRMEK_GROUND_MOVEMENT_BLOCKED_REASON);
    expect(
      runtimeMovementProjectionBlockedReason(
        unitState({ conversionMode: 'airmek' }),
        capability,
        'wige',
      ),
    ).toBeUndefined();

    const elevatedAirMek = unitState({
      conversionMode: 'airmek',
      lamAirMekAltitude: 2,
    });

    expect(
      runtimeMovementProjectionBlockedReason(
        elevatedAirMek,
        capability,
        'wige',
      ),
    ).toBeUndefined();
    expect(runtimeMovementAltitudeControlContext(elevatedAirMek)).toMatchObject(
      {
        altitudeControlRequired: true,
        altitudeControlMode: 'wige',
        altitudeControlAltitude: 2,
        blockedReason: AIRBORNE_LAM_AIRMEK_GROUND_MOVEMENT_BLOCKED_REASON,
      },
    );
    expect(
      runtimeMovementAltitudeControlContext(
        unitState({ conversionMode: 'airmek', lamAirMekAltitude: 0 }),
      ),
    ).toBeUndefined();
    expect(
      runtimeMovementAltitudeControlContext(
        unitState({ conversionMode: 'mek', lamAirMekAltitude: 2 }),
      ),
    ).toBeUndefined();
  });
});
