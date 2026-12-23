/**
 * A sequenced walk that leaves a start hex shared with a friendly unit and
 * comes back must be refused as occupied at the live interactive command,
 * before any MovementDeclared event is published. Turning in place and
 * leaving stay legal, and a friend flying clear of the Mek's height band does
 * not block the return.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 (goalPins.megamek):
 * Compute.java:567-727 (stackingViolation), MoveStep.java:901-916,1314-1329,
 * 4105-4149, VTOL.java:724-731.
 *
 * @spec openspec/changes/show-movement-consequences/specs/movement-system/spec.md
 */
import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions.movement';
import {
  Facing,
  GameEventType,
  MovementType,
  type IGameSession,
  type IHexCoordinate,
  type IMovementInvalidPayload,
} from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import {
  CAPABILITY,
  MOVER,
  RADIUS,
  returnToOriginSession,
} from './returnToOriginFixture';

const grid = createHexGrid({ radius: RADIUS });
const movementByUnit = new Map([[MOVER, CAPABILITY]]);

function freeNeighbor(session: IGameSession, from: IHexCoordinate) {
  const taken = new Set(
    Object.values(session.currentState.units).map((u) =>
      coordToKey(u.position),
    ),
  );
  const near = hexNeighbors(from).find(
    (hex) => grid.hexes.has(coordToKey(hex)) && !taken.has(coordToKey(hex)),
  );
  if (!near) throw new Error('fixture has no free neighbour');
  return near;
}

function walk(
  session: IGameSession,
  path: readonly IHexCoordinate[],
  facing: Facing,
) {
  const result = applyInteractiveSessionMovement({
    session,
    grid,
    movementByUnit,
    unitId: MOVER,
    to: path[path.length - 1],
    path,
    facing,
    movementType: MovementType.Walk,
  });
  return {
    result,
    added: result.events.slice(session.events.length),
  };
}

describe('live interactive command: return to a friendly-shared start', () => {
  it.each([1, 2])(
    'friendly VTOL at elevation %i on the start hex',
    (altitude) => {
      const session = returnToOriginSession({ altitude });
      const from = session.currentState.units[MOVER].position;
      const startFacing = session.currentState.units[MOVER].facing;
      const turned =
        startFacing === Facing.Southeast ? Facing.Northeast : Facing.Southeast;
      const near = freeNeighbor(session, from);

      const inPlace = walk(session, [from], turned);
      expect(inPlace.added.map((e) => e.type)).toContain(
        GameEventType.MovementDeclared,
      );
      expect(inPlace.result.currentState.units[MOVER].position).toEqual(from);

      const leaving = walk(session, [from, near], startFacing);
      expect(leaving.added.map((e) => e.type)).toContain(
        GameEventType.MovementDeclared,
      );
      expect(leaving.result.currentState.units[MOVER].position).toEqual(near);

      const loop = walk(session, [from, near, from], startFacing);
      const types = loop.added.map((e) => e.type);
      if (altitude === 1) {
        // The hovering friend overlaps the Mek's band, so arrival stacks.
        expect(types).toEqual([GameEventType.MovementInvalid]);
        expect((loop.added[0].payload as IMovementInvalidPayload).reason).toBe(
          'DestinationOccupied',
        );
        expect(loop.result.currentState.units[MOVER].position).toEqual(from);
      } else {
        // Clear of the Mek's height, the friend does not share its space.
        expect(types).toContain(GameEventType.MovementDeclared);
        expect(types).not.toContain(GameEventType.MovementInvalid);
        expect(loop.result.currentState.units[MOVER].position).toEqual(from);
      }
    },
  );
});
