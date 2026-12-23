/**
 * A recovered match can open a movement phase with two units sharing a hex.
 * Reproduce that recorded placement through the event fold. A new ground
 * order cannot put the second Mek there.
 * @spec openspec/changes/show-movement-consequences/specs/movement-system/spec.md
 */
import { GameSide, MovementType, type IGameSession } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import { createMovementDeclaredEvent } from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  getActivePhaseUnitId,
  startGame,
} from '@/utils/gameplay/gameSession';
import { SAMPLE_VEHICLE_INIT } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import {
  chooseFirstMover,
  rollInitiative,
} from '@/utils/gameplay/turnSequence';

export const MOVER = 'p-mover';
export const FRIEND = 'p-friend';
export const RADIUS = 8;
export const CAPABILITY = { walkMP: 12, runMP: 18, jumpMP: 0 };

export function returnToOriginSession(
  occupant: 'none' | 'mek' | { altitude: number },
): IGameSession {
  const friend =
    typeof occupant === 'object'
      ? turnUnit(FRIEND, {
          unitType: UnitType.VTOL,
          tonnage: 20,
          motionType: GroundMotionType.VTOL,
          vehicleInit: {
            ...SAMPLE_VEHICLE_INIT,
            motionType: GroundMotionType.VTOL,
            altitude: occupant.altitude,
          },
        })
      : turnUnit(FRIEND, { unitType: UnitType.BATTLEMECH });
  const initial = createGameSession(
    {
      mapRadius: RADIUS,
      turnLimit: 10,
      optionalRules: [],
      victoryConditions: ['elimination'],
      seed: 19,
    },
    [
      turnUnit(MOVER, { unitType: UnitType.BATTLEMECH }),
      friend,
      turnUnit('enemy'),
    ],
    { id: 'shared-return', sequencedTurns: true },
  );
  const rolled = rollInitiative(
    startGame(initial, GameSide.Player),
    undefined,
    () => 4,
  );
  const session = advancePhase(
    chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
  );
  const { units, turn } = session.currentState;
  const from = units[FRIEND].position;
  const to = units[MOVER].position;
  const moving =
    occupant === 'none'
      ? session
      : appendEvent(
          session,
          createMovementDeclaredEvent({
            gameId: session.id,
            sequence: session.events.length,
            turn,
            unitId: FRIEND,
            from,
            to,
            facing: units[FRIEND].facing,
            movementType: MovementType.Walk,
            mpUsed: 1,
            heatGenerated: 1,
            path: [from, to],
          }),
        );
  expect(getActivePhaseUnitId(moving)).toBe(MOVER);
  return moving;
}
