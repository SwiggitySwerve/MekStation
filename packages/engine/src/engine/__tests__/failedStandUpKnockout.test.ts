import {
  Facing,
  GameEventType as Event,
  GamePhase,
  GameSide,
  MovementType,
  type IGameSession,
  type IMovementCapability,
} from '@/types/gameplay';
/**
 * A failed attempt to stand is a fall, and a fall can knock the pilot out.
 * The attempt is still recorded, and the battle goes on with the next unit.
 */
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import { createUnitFellEvent } from '@/utils/gameplay/gameEvents';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { createDiceRoll } from '@/utils/gameplay/hitLocation';
import { chooseFirstMover } from '@/utils/gameplay/turnSequence';

import { InteractiveSession } from '../InteractiveSession';
import { applyInteractiveSessionMovement } from '../InteractiveSession.actions.movement';

const WALKER: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

/** Unit `p` is prone and next to move. */
function proneAndActive(): IGameSession {
  const started = startGame(
    createGameSession(
      {
        mapRadius: 6,
        turnLimit: 10,
        optionalRules: [],
        victoryConditions: ['elimination'],
        seed: 5,
      },
      [turnUnit('p'), turnUnit('o')],
      { id: 'failed-stand-knockout', sequencedTurns: true },
    ),
    GameSide.Player,
  );
  const session = advancePhase(
    chooseFirstMover(
      rollInitiative(started, undefined, () => 4),
      GameSide.Player,
      GameSide.Player,
    ),
  );
  const down = appendEvent(
    session,
    createUnitFellEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      GamePhase.Movement,
      'p',
      0,
      session.currentState.units.p.facing,
      0,
    ),
  );
  expect(getActivePhaseUnitId(down)).toBe('p');
  return down;
}

// Every die is a 1: the unit fails to stand, the pilot is hurt and blacks out.
const PATHS: Record<string, (session: IGameSession) => IGameSession> = {
  'a player': (session) =>
    applyInteractiveSessionMovement({
      session,
      grid: createHexGrid({ radius: 6 }),
      movementByUnit: new Map([['p', WALKER]]),
      unitId: 'p',
      to: session.currentState.units.p.position,
      facing: Facing.North,
      movementType: MovementType.Walk,
      diceRoller: () => createDiceRoll(1, 1),
    }),
  'a bot': (session) => {
    const live = InteractiveSession.fromSession(session, () => 1);
    live.runAITurn(GameSide.Player, 'p');
    return live.getSession();
  },
};

it.each(Object.entries(PATHS))(
  'records the attempt of %s whose pilot is knocked out by it',
  (_who, act) => {
    const before = proneAndActive();
    const after = act(before);

    expect(
      after.events.slice(before.events.length).map((event) => event.type),
    ).toEqual([
      Event.PSRTriggered,
      Event.PSRResolved,
      Event.MovementDeclared,
      Event.MovementLocked,
      Event.UnitFell,
      Event.DamageApplied,
      Event.PilotHit,
    ]);
    expect(after.currentState.units.p).toMatchObject({
      pilotConscious: false,
      pilotWounds: 1,
      prone: true,
    });
    expect(getActivePhaseUnitId(after)).toBe('o');
  },
);
