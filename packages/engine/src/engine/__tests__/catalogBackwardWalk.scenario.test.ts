/**
 * An Atlas AS7-D (walk 3) walks backwards. MegaMek 48fcb2f64a1b
 * MoveStep.java:3293-3384 (a step costs what a forward one does), :777 (never
 * at a run without Power Reverse), :4050-4062 (up or down a level, or into
 * water, only under the optional rule),
 * ComputeToHitIsImpossible.java and PhysicalAttack charges (no charge after).
 */
import {
  Facing,
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IMovementDeclaredPayload,
  type IMovementInvalidPayload,
  type IPSRTriggeredPayload,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { WALK_BACKWARDS_LEVELS } from '@/utils/gameplay/movement/movementRuleIds';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
  type ICatalogBattleSetting,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

const unit = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units.attacker;

/** The attacker faces north at the start of its movement. */
function mover(
  setting: ICatalogBattleSetting = {},
  rules: readonly string[] = [],
  source: string | CatalogUnitFile = ATLAS,
  distance = 3,
): ICatalogBattle {
  const battle = catalogBattle(source, distance, undefined, rules, setting);
  do battle.session.advancePhase();
  while (battle.session.getSession().currentState.phase !== GamePhase.Movement);
  return battle;
}

/** Order the attacker `dq`,`dr` hexes away, ending on `facing`. */
function order(
  battle: ICatalogBattle,
  dq: number,
  dr: number,
  facing: Facing,
  movementType = MovementType.Walk,
  backward = true,
): IGameEvent {
  const { position } = unit(battle);
  const before = battle.session.getSession().events.length;
  battle.session.applyMovement(
    'attacker',
    { q: position.q + dq, r: position.r + dr },
    facing,
    movementType,
    undefined,
    undefined,
    { backward },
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

describe('an Atlas AS7-D walking backwards', () => {
  it('backs away three hexes without turning', () => {
    const battle = mover();
    expect(declared(order(battle, 0, 3, Facing.North))).toMatchObject({
      backward: true,
      facing: Facing.North,
      hexesMoved: 3,
      mpUsed: 3,
      heatGenerated: 1,
    });
    expect(unit(battle)).toMatchObject({
      facing: Facing.North,
      hexesMovedThisTurn: 3,
      movedBackwardThisTurn: true,
    });
  });

  it('could not reach that hex facing the enemy by walking forwards', () => {
    expect(
      refused(order(mover(), 0, 3, Facing.North, MovementType.Walk, false))
        .reason,
    ).toBe('InsufficientMP');
  });

  it('pays for a turn on the way', () => {
    expect(declared(order(mover(), 0, 2, Facing.Northeast))).toMatchObject({
      backward: true,
      mpUsed: 3,
    });
    expect(refused(order(mover(), 0, 3, Facing.Northeast)).reason).toBe(
      'InsufficientMP',
    );
  });

  it('does not run backwards', () => {
    expect(
      refused(order(mover(), 0, 3, Facing.North, MovementType.Run)).details,
    ).toBe('A unit moves backwards at walking speed only');
  });

  it('does not back into water, which is a level lower', () => {
    const { position } = unit(mover());
    // Behind it and to the left, off the column it walked up.
    const setting = { water: [{ q: position.q - 1, r: position.r + 1 }] };
    expect(declared(order(mover(), -1, 1, Facing.Northeast))).toMatchObject({
      backward: true,
      hexesMoved: 1,
    });
    expect(
      refused(order(mover(setting), -1, 1, Facing.Northeast)),
    ).toMatchObject({ reason: 'TerrainBlocked' });
    expect(
      declared(
        order(mover(setting), -1, 1, Facing.Southwest, MovementType.Run, false),
      ).backward,
    ).toBeUndefined();
  });

  it('records a turn in its own hex as an ordinary one', () => {
    expect(
      declared(order(mover(), 0, 0, Facing.Northeast)).backward,
    ).toBeUndefined();
  });

  it('reads the same from the log', () => {
    const battle = mover();
    order(battle, 0, 2, Facing.North);
    const { events, currentState } = battle.session.getSession();
    const replayed = hydrateGameSessionFromEvents(
      currentState.gameId,
      JSON.parse(JSON.stringify(events)) as IGameEvent[],
      { display: true },
    ).currentState;
    expect(replayed.units.attacker).toEqual(currentState.units.attacker);
    expect(replayed.units.attacker.movedBackwardThisTurn).toBe(true);
  });
});

describe('walking backwards between levels, an optional rule', () => {
  /**
   * The hex straight behind the attacker is `level` levels up. It starts ten
   * hexes from the target, so it walks over no hill to get there.
   */
  const atHill = (rules: readonly string[] = [], level = 1): ICatalogBattle => {
    const { position } = unit(mover({}, [], ATLAS, 10));
    const hills = [{ q: position.q, r: position.r + 1, level }];
    return mover({ hills }, rules, ATLAS, 10);
  };
  const rolls = (battle: ICatalogBattle) =>
    battle.session
      .getSession()
      .events.filter(({ type }) => type === GameEventType.PSRTriggered)
      .map(({ payload }) => (payload as IPSRTriggeredPayload).reasonCode);

  it('keeps a unit on its level while the rule is off', () => {
    expect(refused(order(atHill(), 0, 1, Facing.North)).details).toContain(
      'A unit cannot move backwards up or down a level',
    );
  });

  it('climbs one level with a piloting roll when the rule is on', () => {
    const battle = atHill([WALK_BACKWARDS_LEVELS]);
    expect(declared(order(battle, 0, 1, Facing.North))).toMatchObject({
      backward: true,
      mpUsed: 2,
    });
    expect(rolls(battle)).toEqual([PSRTrigger.BackwardLevelChange]);
  });

  it('never climbs two levels backwards', () => {
    expect(
      refused(order(atHill([WALK_BACKWARDS_LEVELS], 2), 0, 1, Facing.North))
        .details,
    ).toContain('A unit cannot move backwards up or down a level');
  });
});

describe('a vehicle with Power Reverse', () => {
  /** Orders it one hex past its cruise, straight back, at flank speed. */
  const backAtFlank = (file: string | CatalogUnitFile): IGameEvent => {
    const battle = mover({}, [], file);
    const { walkMP } = battle.attacker;
    return order(battle, 0, walkMP + 1, Facing.North, MovementType.Run);
  };

  it('backs away at flank speed', () => {
    expect(
      declared(backAtFlank('vehicles/Sekhmet Assault Vehicle')),
    ).toMatchObject({ backward: true, movementType: MovementType.Run });
  });

  it('cannot without the quirk', () => {
    const source = readCatalogUnit('vehicles/Sekhmet Assault Vehicle');
    expect(
      refused(backAtFlank({ ...source, quirks: [] } as CatalogUnitFile))
        .details,
    ).toBe('A unit moves backwards at walking speed only');
  });
});
