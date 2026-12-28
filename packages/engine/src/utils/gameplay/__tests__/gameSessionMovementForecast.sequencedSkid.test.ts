/**
 * The interactive movement planner applies the producer-4 skid rules to the
 * canonical decomposition of a declared move: a multi-hexside turn in one
 * hex is one check, and rotations made right after standing up do not skid.
 * Producers 1-3 keep one check per hexside. Pinned MegaMek
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `megamek/src/megamek/server/totalWarfare/MovePathHandler.java:5164-5167`
 *   (`prevFacing` changes only when the unit changes hex)
 * - `megamek/src/megamek/common/units/Entity.java:9478-9480` (no skid after
 *   `hasJustStood`), `megamek/src/megamek/common/moves/GetUpStep.java:63`,
 *   `megamek/src/megamek/common/moves/MoveStep.java:575,1002`
 */

import { describe, expect, it } from '@jest/globals';

import { PSRTrigger, type IGameSession } from '@/types/gameplay';
import {
  buildInteractiveMovementTerrainEvents,
  forecastMovementChecks,
  type IInteractiveMovementTerrainInput,
} from '@/utils/gameplay/gameSessionMovementTerrain';

import {
  step,
  sessionAtMovement,
  makePavedGrid,
  rotate,
  movement,
} from './gameSessionMovementForecast.test-helpers';

function skidSteps(
  session: IGameSession,
  input: IInteractiveMovementTerrainInput,
) {
  return forecastMovementChecks(session, input)
    .filter((check) => check.reasonCode === PSRTrigger.Skidding)
    .map(({ hex, step: n }) => ({ hex, step: n }));
}

function committedSkidCount(
  session: IGameSession,
  input: IInteractiveMovementTerrainInput,
): number {
  return buildInteractiveMovementTerrainEvents(
    session,
    input,
    session.events.length,
  ).filter(
    (event) =>
      (event.payload as { reasonCode?: string }).reasonCode ===
      PSRTrigger.Skidding,
  ).length;
}

describe('forecastMovementChecks: producer-4 skid grouping', () => {
  it('forecasts and commits one skid for a two-hexside turn on pavement', () => {
    for (const sequenced of [true, false]) {
      const session = sessionAtMovement(sequenced);
      const { position, facing } = session.currentState.units.m1;
      const a = step(position, facing);
      const turned = rotate(facing, 2);
      const b = step(a, turned);
      const input = movement(session, makePavedGrid([a]), {
        from: position,
        to: b,
        facing: turned,
        mpUsed: 4,
        path: [position, a, b],
      });

      const expected = sequenced ? 1 : 2;
      expect(skidSteps(session, input)).toHaveLength(expected);
      expect(committedSkidCount(session, input)).toBe(expected);
      if (sequenced) {
        expect(skidSteps(session, input)).toEqual([{ hex: a, step: 2 }]);
      }
    }
  });

  it('does not skid on rotations made right after standing up', () => {
    for (const sequenced of [true, false]) {
      const session = sessionAtMovement(sequenced);
      const { position, facing } = session.currentState.units.m1;
      const turned = rotate(facing, 1);
      const a = step(position, turned);
      const input = movement(session, makePavedGrid([position]), {
        from: position,
        to: a,
        facing: turned,
        mpUsed: 3,
        path: [position, a],
        standUpAttempt: true,
        standUpSucceeded: true,
      });

      expect(skidSteps(session, input)).toEqual([]);
      expect(committedSkidCount(session, input)).toBe(0);
    }
  });
});
