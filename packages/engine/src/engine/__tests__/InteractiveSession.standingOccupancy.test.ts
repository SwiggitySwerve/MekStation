/**
 * Sequenced ground orders must validate the space a Mek will occupy after
 * standing before attempting a roll. MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587,
 * Compute.java:567-727, MoveStep.java:2441-2446,3180-3182, VTOL.java:724-731.
 */
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import {
  createMovementDeclaredEvent,
  createUnitFellEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import { SAMPLE_VEHICLE_INIT } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import {
  chooseFirstMover,
  rollInitiative,
} from '@/utils/gameplay/turnSequence';

import { applyInteractiveSessionMovement } from '../InteractiveSession.actions.movement';

it.each([1, 2])(
  'checks the standing actor before rolling under two VTOLs at elevation %i',
  (altitude) => {
    const unitId = 'p-mek';
    const vtol = (id: string) =>
      turnUnit(id, {
        unitType: UnitType.VTOL,
        tonnage: 20,
        motionType: GroundMotionType.VTOL,
        vehicleInit: {
          ...SAMPLE_VEHICLE_INIT,
          motionType: GroundMotionType.VTOL,
          altitude,
        },
      });
    const initial = createGameSession(
      {
        mapRadius: 8,
        turnLimit: 10,
        optionalRules: [],
        victoryConditions: ['elimination'],
      },
      [
        turnUnit(unitId, { unitType: UnitType.BATTLEMECH }),
        vtol('p-vtol'),
        vtol('p-wingman'),
        turnUnit('enemy'),
      ],
      { id: 'stand-clearance', sequencedTurns: true },
    );
    const rolled = rollInitiative(
      startGame(initial, GameSide.Player),
      undefined,
      () => 4,
    );
    const moving = advancePhase(
      chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
    );
    const fallen = appendEvent(
      moving,
      createUnitFellEvent(
        moving.id,
        moving.events.length,
        moving.currentState.turn,
        GamePhase.Movement,
        unitId,
        0,
        Facing.Southeast,
        0,
      ),
    );
    const { units } = fallen.currentState;
    const from = units[unitId].position;
    const to = units['p-vtol'].position;
    // A side may have two units in a hex, so the two VTOLs fill this one.
    const session = appendEvent(
      fallen,
      createMovementDeclaredEvent({
        gameId: fallen.id,
        sequence: fallen.events.length,
        turn: fallen.currentState.turn,
        unitId: 'p-wingman',
        from: units['p-wingman'].position,
        to,
        facing: Facing.Southeast,
        movementType: MovementType.Stationary,
        mpUsed: 0,
        heatGenerated: 0,
      }),
    );
    expect(session.currentState.units[unitId].prone).toBe(true);
    const d6 = jest.fn(() => 6);
    const result = applyInteractiveSessionMovement({
      session,
      unitId,
      to,
      path: [from, to],
      facing: Facing.Southeast,
      movementType: MovementType.Walk,
      grid: createHexGrid({ radius: 8 }),
      movementByUnit: new Map([[unitId, { walkMP: 6, runMP: 9, jumpMP: 0 }]]),
      diceRoller: diceRollerFromD6(d6),
    });
    const events = result.events
      .slice(session.events.length)
      .map((event) => event.type);
    if (altitude === 1) {
      expect(events).toEqual([GameEventType.MovementInvalid]);
      expect(d6).not.toHaveBeenCalled();
      expect(result.currentState.units[unitId]).toMatchObject({
        position: from,
        prone: true,
      });
    } else {
      expect(events).toContain(GameEventType.UnitStood);
      expect(events).toContain(GameEventType.MovementDeclared);
      expect(d6).toHaveBeenCalledTimes(2);
      expect(result.currentState.units[unitId]).toMatchObject({
        position: to,
        prone: false,
      });
    }
  },
);
