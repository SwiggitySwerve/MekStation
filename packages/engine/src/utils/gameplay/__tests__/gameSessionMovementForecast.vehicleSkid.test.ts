/** The forecast of a vehicle's skid roll, before the move is locked. */
import { describe, expect, it } from '@jest/globals';

import { PSRTrigger } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  forecastMovementChecks,
  type IInteractiveMovementTerrainInput,
} from '@/utils/gameplay/gameSessionMovementTerrain';
import { createMotiveDamageState } from '@/utils/gameplay/motiveDamage';

import {
  step,
  sessionAtMovement,
  makePavedGrid,
  rotate,
  movement,
} from './gameSessionMovementForecast.test-helpers';

describe("forecast of a vehicle's skid roll", () => {
  it('shows the roll in the hex turned in, with its target number', () => {
    const session = sessionAtMovement(false);
    const { position, facing } = session.currentState.units.m1;
    const a = step(position, facing);
    const turned = rotate(facing, 1);
    const b = step(a, turned);
    const input = movement(session, makePavedGrid([a]), {
      from: position,
      to: b,
      facing: turned,
      mpUsed: 3,
      path: [position, a, b],
    });
    const tank: IInteractiveMovementTerrainInput = {
      ...input,
      mover: {
        ...input.mover,
        unitType: 'Vehicle' as typeof input.mover.unitType,
        combatState: {
          kind: 'vehicle',
          state: {
            motionType: GroundMotionType.TRACKED,
            motive: createMotiveDamageState(6),
          },
        } as unknown as typeof input.mover.combatState,
      },
      capability: { walkMP: 6, runMP: 9, jumpMP: 0, movementMode: 'tracked' },
    };

    expect(forecastMovementChecks(session, tank)).toEqual([
      expect.objectContaining({
        reasonCode: PSRTrigger.Skidding,
        hex: a,
        // Driving 5, -1 for one hex moved.
        targetNumber: 4,
      }),
    ]);
  });
});
