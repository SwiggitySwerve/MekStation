/**
 * Capability-derived unit height must reach the declaration guard as well as
 * the planner map. Mounted infantry takes its height from the movement
 * capability (`unitHeight` / `infantry_mount` profile) before any mount
 * command writes `infantryMounted` or `infantryMountHeight` onto the unit.
 * The map (`gridWithUnitOccupants` with the capability lookup) then sees a
 * [0,1] band that overlaps an elevation-1 VTOL's [1,1] band, so a stop with a
 * second such VTOL is one unit too many. The guard must reach the same verdict from the same map of
 * capabilities, in both directions.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 (goalPins.megamek):
 * Compute.java:567-727 (stackingViolation), VTOL.java:724-731,
 * ConvInfantry.java:2025-2027 (unit height and elevation bands).
 */
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import { createMovementDeclaredEvent } from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import {
  SAMPLE_VEHICLE_INIT,
  makeInfantryUnit,
} from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import {
  chooseFirstMover,
  rollInitiative,
} from '@/utils/gameplay/turnSequence';

import { canDeclareGroundRoute, gridWithUnitOccupants } from '../occupancy';
import {
  Facing,
  GameSide,
  type IMovementCapability,
  GroundMotionType,
  MovementType,
  coordToKey,
  createHexGrid,
  validateCommittedMovement,
} from './reachable.test-helpers';

const mountedCap: IMovementCapability = {
  walkMP: 3,
  runMP: 5,
  jumpMP: 0,
  unitHeight: 1,
  unitHeightProfile: { kind: 'infantry_mount', mountedHeight: 1 },
};
const footCap: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };
const vtolCap: IMovementCapability = {
  walkMP: 6,
  runMP: 9,
  jumpMP: 0,
  movementMode: 'vtol',
};

/** One of the pair is to join the other and a second VTOL in its hex. */
function deployment(infantryMoves: boolean, altitude: number) {
  const infantry = turnUnit('p-inf', {
    unitType: UnitType.INFANTRY,
    infantryInit: makeInfantryUnit(),
    tonnage: 3,
  });
  const vtol = turnUnit('p-vtol', {
    unitType: UnitType.VTOL,
    tonnage: 20,
    motionType: GroundMotionType.VTOL,
    vehicleInit: {
      ...SAMPLE_VEHICLE_INIT,
      motionType: GroundMotionType.VTOL,
      altitude,
    },
  });
  const second = { ...vtol, id: 'p-second', unitRef: 'p-second' };
  const pair = infantryMoves ? [infantry, vtol] : [vtol, infantry];
  const initial = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 10,
      optionalRules: [],
      victoryConditions: ['elimination'],
    },
    [...pair, second, turnUnit('enemy')],
    { id: 'height', sequencedTurns: true },
  );
  const rolled = rollInitiative(
    startGame(initial, GameSide.Player),
    undefined,
    () => 4,
  );
  const session = advancePhase(
    chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
  );
  const { units } = session.currentState;
  const near = units[pair[1].id].position;
  return {
    session: appendEvent(
      session,
      createMovementDeclaredEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        second.id,
        units[second.id].position,
        near,
        Facing.North,
        MovementType.Walk,
        1,
        0,
      ),
    ),
    mover: units[pair[0].id],
    near,
  };
}
// Intersecting bands forbid a stop. An unhindered second level, unmounted
// infantry, and previous releases still allow this mixed pair.
it.each([
  { name: 'mounted', cap: mountedCap, altitude: 1, allowed: false },
  { name: 'foot', cap: footCap, altitude: 1, allowed: true },
  { name: 'above mount', cap: mountedCap, altitude: 2, allowed: true },
  { name: 'no capability', altitude: 1, allowed: true },
])(
  'agrees at preview and declaration in both directions ($name)',
  ({ cap, altitude, allowed }) => {
    const capabilities = cap
      ? new Map([
          ['p-inf', cap],
          ['p-vtol', vtolCap],
        ])
      : undefined;
    for (const infantryMoves of [true, false]) {
      const { session, mover, near } = deployment(infantryMoves, altitude);
      const state = session.currentState;
      const origin = mover.position;
      const path = [origin, near];
      const grid = gridWithUnitOccupants(
        createHexGrid({ radius: 8 }),
        state.units,
        mover,
        capabilities,
        state,
      );
      expect(
        grid.movementOccupancy?.byHex.get(coordToKey(near))?.canEndGround,
      ).toBe(allowed);
      // An airborne VTOL cannot use the ground planner itself.
      if (infantryMoves && cap) {
        expect(
          validateCommittedMovement({
            grid,
            unit: mover,
            to: near,
            facing: Facing.Southeast,
            movementType: MovementType.Walk,
            capability: cap,
            path,
          }),
        ).toMatchObject({ valid: allowed });
      }
      expect(
        canDeclareGroundRoute(state, mover, near, false, path, capabilities),
      ).toBe(allowed);
      const commit = () =>
        declareMovement(
          session,
          mover.id,
          origin,
          near,
          Facing.Southeast,
          MovementType.Walk,
          1,
          1,
          path,
          { movementByUnit: capabilities, hexesMoved: 1 },
        );
      if (!allowed) expect(commit).toThrow('Movement route is occupied');
      else {
        const payload = commit().events.at(-1)?.payload;
        expect(payload).toMatchObject({ to: near, hexesMoved: 1 });
        expect(payload).not.toHaveProperty('movementByUnit');
      }
    }
  },
);
