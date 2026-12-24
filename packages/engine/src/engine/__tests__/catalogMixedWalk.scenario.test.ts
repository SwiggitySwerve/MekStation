/**
 * One walk that goes backwards and forwards. MegaMek 48fcb2f64a1b
 * MoveStep.java:576-580 (the hexes counted start over at each change), :777 and
 * BackwardStep.java:65 (no running without Power Reverse), :4050-4062 (no
 * backward step to another level).
 */
import {
  Facing,
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IHexCoordinate,
  type IMovementDeclaredPayload,
  type IMovementInvalidPayload,
  MovementType,
} from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { WALK_BACKWARDS_LEVELS } from '@/utils/gameplay/movement/movementRuleIds';

import {
  catalogBattle,
  type ICatalogBattle,
  type ICatalogBattleSetting,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

const unit = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units.attacker;

/** The attacker faces north, ten hexes short of the target. */
function mover(
  setting: ICatalogBattleSetting = {},
  rules: readonly string[] = [],
  source: string = ATLAS,
): ICatalogBattle {
  const battle = catalogBattle(source, 10, undefined, rules, setting);
  do battle.session.advancePhase();
  while (battle.session.getSession().currentState.phase !== GamePhase.Movement);
  return battle;
}

type Offset = readonly [dq: number, dr: number];

/** Order the attacker along `offsets` from its hex, ending on `facing`. */
function walk(
  battle: ICatalogBattle,
  offsets: readonly Offset[],
  backwardHexes: readonly number[],
  facing: Facing,
  movementType = MovementType.Walk,
): IGameEvent {
  const { position } = unit(battle);
  const path: IHexCoordinate[] = [
    position,
    ...offsets.map(([dq, dr]) => ({ q: position.q + dq, r: position.r + dr })),
  ];
  const before = battle.session.getSession().events.length;
  battle.session.applyMovement(
    'attacker',
    path[path.length - 1]!,
    facing,
    movementType,
    path,
    undefined,
    { backwardHexes },
  );
  return battle.session.getSession().events[before];
}

const declared = (event: IGameEvent) => {
  expect(event.type).toBe(GameEventType.MovementDeclared);
  return event.payload as IMovementDeclaredPayload;
};
const refused = (event: IGameEvent) => {
  expect(event.type).toBe(GameEventType.MovementInvalid);
  return event.payload as IMovementInvalidPayload;
};

/** Back out one hex, turn right, walk on. */
const BACK_THEN_ON: readonly Offset[] = [
  [0, 1],
  [1, 0],
];

describe('an Atlas AS7-D (walk 3) mixing backward and forward steps', () => {
  it('pays for each step and the turn, and counts only the last gear', () => {
    const battle = mover();
    const start = unit(battle).position;
    const move = declared(walk(battle, BACK_THEN_ON, [1], Facing.Northeast));
    expect(move).toMatchObject({
      backwardHexes: [1],
      mpUsed: 3,
      hexesMoved: 1,
      heatGenerated: 1,
    });
    expect(move.backward).toBeUndefined();
    expect(unit(battle)).toMatchObject({
      position: { q: start.q + 1, r: start.r },
      facing: Facing.Northeast,
      hexesMovedThisTurn: 1,
      movedBackwardThisTurn: true,
    });
  });

  it('refuses one MP too many', () => {
    expect(
      refused(walk(mover(), BACK_THEN_ON, [1], Facing.Southeast)),
    ).toMatchObject({ reason: 'InsufficientMP', mpCost: 4 });
  });

  it('does not run once it has stepped backwards', () => {
    expect(
      refused(
        walk(mover(), BACK_THEN_ON, [1], Facing.Northeast, MovementType.Run),
      ).details,
    ).toBe('A unit moves backwards at walking speed only');
  });

  it('may end where it began', () => {
    const move = declared(
      walk(
        mover(),
        [
          [0, 1],
          [0, 0],
        ],
        [1],
        Facing.North,
      ),
    );
    expect(move).toMatchObject({ mpUsed: 2, hexesMoved: 1 });
  });

  it('holds only its backward steps to one level', () => {
    const { position } = unit(mover());
    const hills = [{ q: position.q, r: position.r - 1, level: 1 }];
    // Up the hill forwards, then back down it.
    const upAndBack: readonly Offset[] = [
      [0, -1],
      [0, 0],
    ];
    expect(
      refused(walk(mover({ hills }), upAndBack, [2], Facing.North)).details,
    ).toContain('A unit cannot move backwards up or down a level');
    // With the optional rule the level is allowed and only the MP stops it.
    expect(
      refused(
        walk(
          mover({ hills }, [WALK_BACKWARDS_LEVELS]),
          upAndBack,
          [2],
          Facing.North,
        ),
      ).reason,
    ).toBe('InsufficientMP');
  });

  it('records a move that is all backwards as before', () => {
    const move = declared(
      walk(
        mover(),
        [
          [0, 1],
          [0, 2],
        ],
        [1, 2],
        Facing.North,
      ),
    );
    expect(move).toMatchObject({ backward: true, mpUsed: 2, hexesMoved: 2 });
    expect(move.backwardHexes).toBeUndefined();
  });

  it.each([[[0]], [[3]], [[1, 1]], [[1.5]]])(
    'refuses the forged backward steps %j',
    (forged) => {
      expect(
        refused(walk(mover(), BACK_THEN_ON, forged, Facing.Northeast)).reason,
      ).toBe('InvalidPath');
    },
  );

  it('reads the same from the log', () => {
    const battle = mover();
    walk(battle, BACK_THEN_ON, [1], Facing.Northeast);
    const { events, currentState } = battle.session.getSession();
    const replayed = hydrateGameSessionFromEvents(
      currentState.gameId,
      JSON.parse(JSON.stringify(events)) as IGameEvent[],
      { display: true },
    ).currentState;
    expect(replayed.units.attacker).toEqual(currentState.units.attacker);
  });
});

describe('a vehicle with Power Reverse', () => {
  it('backs out, drives on past its start and does it at flank speed', () => {
    const battle = mover({}, [], 'vehicles/Sekhmet Assault Vehicle');
    const { walkMP } = battle.attacker;
    // One hex back, then as many forwards as cruising speed, no turning.
    const offsets: Offset[] = [[0, 1]];
    for (let step = 0; step < walkMP; step += 1) offsets.push([0, -step]);
    expect(
      declared(walk(battle, offsets, [1], Facing.North, MovementType.Run)),
    ).toMatchObject({ backwardHexes: [1], mpUsed: walkMP + 1 });
  });
});
