/**
 * The Hull Down and Go Prone buttons and the movement composer offer an order
 * where the unit stands only when the battle accepts it, as the same walk or
 * run.
 */
import { describe, expect, it } from '@jest/globals';

import { buildTacticalActionContext } from '@/components/gameplay/GameplayLayout.actionContext';
import { MovementPostureCommands } from '@/components/gameplay/TacticalActionDock/commands/movementPostureCommands';
import { catalogBattle, changeUnit } from '@/engine/__tests__/catalogBattle';
import { destroySlot } from '@/engine/__tests__/meleeBattle';
import { recordEvent } from '@/engine/__tests__/recordEvent';
import {
  addPostureActionReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
  selectRouteCheckedBudgetOptions,
} from '@/lib/battle-session/planning/movementIntent';
import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { createUnitFellEvent } from '@/utils/gameplay/gameEvents';
import {
  getGoProneMpCost,
  getHullDownEntryCost,
} from '@/utils/gameplay/movement/hullDownExit';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D'; // walk 3, run 5
const URBAN = 'battlemechs/2-star-league/standard/UrbanMech UM-R60'; // walk 2, run 3

interface IState {
  /** 'stood': it fell, then got up with a Stand Up that leaves it to move. */
  readonly posture?: 'prone' | 'stood' | 'hullDown';
  readonly heat?: number;
  readonly gyroHits?: number;
}

function battle(file: string, { posture, heat, gyroHits = 0 }: IState) {
  const fought = catalogBattle(file, 8, undefined, ['tactical_hull_down']);
  const { session } = fought;
  const unit = () => session.getSession().currentState.units.attacker;
  const toMovement = () => {
    do session.advancePhase();
    while (session.getSession().currentState.phase !== GamePhase.Movement);
  };
  if (posture === 'prone' || posture === 'stood') {
    recordEvent(session, (game, sequence) =>
      createUnitFellEvent({
        gameId: game.id,
        sequence,
        turn: game.currentState.turn,
        phase: game.currentState.phase,
        unitId: 'attacker',
        fallDamage: 0,
        newFacing: unit().facing,
        pilotDamage: 0,
      }),
    );
  }
  toMovement();
  if (posture === 'hullDown') {
    session.applyMovement(
      'attacker',
      unit().position,
      unit().facing,
      MovementType.Walk,
      undefined,
      undefined,
      { hullDownEntryAttempt: true },
    );
    toMovement();
  }
  for (let hit = 0; hit < gyroHits; hit++) {
    destroySlot(fought, 'Gyro', 'center_torso');
  }
  if (heat) changeUnit(session, 'attacker', () => ({ heat }));
  if (posture === 'stood') {
    fought.load([6, 6]);
    session.attemptStandUp('attacker');
    expect(unit().prone).toBe(false);
  }
  return { session, unit };
}

/** What the button, the composer and then the battle say of one order. */
function ordered(
  file: string,
  action: 'HULL_DOWN' | 'GO_PRONE',
  state: IState,
) {
  const { session, unit } = battle(file, state);
  const log = session.getSession();
  const capability = session.getMovementCapability('attacker')!;
  const context = buildTacticalActionContext({
    session: log,
    grid: session.getGrid(),
    selectedUnitId: 'attacker',
    activeTargetId: null,
    focusedTargetId: null,
    commandPreviewInputs: {},
    movementProjectionByHex: {},
    physicalAttackTargetId: null,
    physicalAttackOptionsByTargetId: {},
    phase: GamePhase.Movement,
    canAct: true,
    selectedUnit: unit(),
    selectedUnitMapHex: null,
    plannedMovement: null,
    selectedStandUpImpossibleReason: undefined,
    optionalRules: log.config.optionalRules,
    selectedMovementCapability: capability,
  });
  const button = MovementPostureCommands.find(
    ({ id }) =>
      id ===
      (action === 'HULL_DOWN' ? 'movement.hullDown' : 'movement.goProne'),
  )!.availability(context);
  const composer = selectRouteCheckedBudgetOptions(
    addPostureActionReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      action,
      action === 'HULL_DOWN'
        ? getHullDownEntryCost(unit(), capability)
        : getGoProneMpCost(unit()),
    ),
    {
      capability,
      currentHeat: unit().heat,
      unit: unit(),
      unitId: 'attacker',
      session: log,
    },
    { grid: session.getGrid() },
  )
    .filter(({ affordable }) => affordable)
    .map(({ mode }) => mode);

  const from = log.events.length;
  if (action === 'GO_PRONE') session.goProne('attacker');
  else {
    session.applyMovement(
      'attacker',
      unit().position,
      unit().facing,
      MovementType.Walk,
      undefined,
      undefined,
      { hullDownEntryAttempt: true },
    );
  }
  const declared = session
    .getSession()
    .events.slice(from)
    .find(({ type }) => type === GameEventType.MovementDeclared)?.payload as
    | { readonly movementType: MovementType }
    | undefined;
  return { button, composer, battle: declared?.movementType };
}

describe('hull down and going prone where the unit stands', () => {
  it.each([
    ['hull down, standing', ATLAS, 'HULL_DOWN', {}, MovementType.Walk],
    ['going prone, standing', ATLAS, 'GO_PRONE', {}, MovementType.Walk],
    [
      'going prone from hull down',
      ATLAS,
      'GO_PRONE',
      { posture: 'hullDown' },
      MovementType.Stationary,
    ],
    [
      'hull down from the ground',
      ATLAS,
      'HULL_DOWN',
      { posture: 'prone' },
      MovementType.Walk,
    ],
    // 2 MP to stand and 2 more, past the walk of 3.
    [
      'hull down after standing up',
      ATLAS,
      'HULL_DOWN',
      { posture: 'stood' },
      MovementType.Run,
    ],
    [
      'going prone after standing up on 2 walk MP',
      URBAN,
      'GO_PRONE',
      { posture: 'stood' },
      MovementType.Run,
    ],
  ] as const)('offers %s', (_name, file, action, state, gait) => {
    const answers = ordered(file, action, state);

    expect(answers.battle).toBe(gait);
    expect(answers.button).toEqual({ available: true });
    expect(answers.composer).toEqual([gait]);
  });

  it.each([
    [
      'hull down past the run MP after standing up',
      URBAN,
      'HULL_DOWN',
      { posture: 'stood' },
    ],
    ['hull down on a destroyed gyro', ATLAS, 'HULL_DOWN', { gyroHits: 2 }],
    [
      'hull down from the ground on a destroyed gyro',
      ATLAS,
      'HULL_DOWN',
      { posture: 'prone', gyroHits: 2 },
    ],
    // Heat 25 takes all of the walk and run MP.
    ['going prone with no MP for heat', ATLAS, 'GO_PRONE', { heat: 25 }],
  ] as const)('refuses %s', (_name, file, action, state) => {
    const answers = ordered(file, action, state);

    expect(answers.battle).toBeUndefined();
    expect(answers.button.available).toBe(false);
    expect(answers.composer).toEqual([]);
  });
});
