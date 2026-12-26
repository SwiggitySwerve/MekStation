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
  LockState,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { forecastMovementChecks } from '@/utils/gameplay/gameSessionMovementTerrain';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { WALK_BACKWARDS_LEVELS } from '@/utils/gameplay/movement/movementRuleIds';

import { catalogTurnUnit } from '../adapters/__tests__/catalogTurnUnit.test-support';
import { createMinimalGrid } from '../GameEngine.helpers';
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

/**
 * The hex straight behind the attacker is `level` levels up. It starts ten
 * hexes from the target, so it walks over no hill to get there.
 */
function atHill(
  rules: readonly string[] = [],
  level = 1,
  source: string = ATLAS,
): ICatalogBattle {
  const { position } = unit(mover({}, [], source, 10));
  const hills = [{ q: position.q, r: position.r + 1, level }];
  return mover({ hills }, rules, source, 10);
}

const rolls = (battle: ICatalogBattle) =>
  battle.session
    .getSession()
    .events.filter(({ type }) => type === GameEventType.PSRTriggered)
    .map(({ payload }) => (payload as IPSRTriggeredPayload).reasonCode);

describe('walking backwards between levels, an optional rule', () => {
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

// MoveStep.java:3830-3842 and 4050-4085 read no unit type: every ground unit
// backs up or down one level under the rule.
describe('other ground units backing up a level', () => {
  const TANK = 'vehicles/AC-2 Carrier';
  const INFANTRY = 'infantry/clan-foot-point-anti-mech-rifle';
  const SQUAD = 'battlearmor/Achileus Light Battle Armor (WoB)(Sqd4)';
  const back = (battle: ICatalogBattle) => order(battle, 0, 1, Facing.North);

  it.each([TANK, INFANTRY, SQUAD])(
    'keeps %s on its level while the rule is off',
    (source) => {
      expect(refused(back(atHill([], 1, source))).details).toContain(
        'A unit cannot move backwards up or down a level',
      );
    },
  );

  it.each([INFANTRY, SQUAD])(
    'lets %s climb one level with no roll, and never two',
    (source) => {
      const battle = atHill([WALK_BACKWARDS_LEVELS], 1, source);
      expect(declared(back(battle)).backward).toBe(true);
      expect(rolls(battle)).toEqual([]);
      expect(
        refused(back(atHill([WALK_BACKWARDS_LEVELS], 2, source))).reason,
      ).toBe('TerrainBlocked');
    },
  );

  // MovePathHandler.java:4653-4665.
  it('rolls to drive a tank up, which stays up there on a pass', () => {
    const battle = atHill([WALK_BACKWARDS_LEVELS], 1, TANK);
    const { r } = unit(battle).position;
    expect(declared(back(battle)).backward).toBe(true);
    expect(rolls(battle)).toEqual([PSRTrigger.BackwardLevelChange]);
    expect(unit(battle).position.r).toBe(r + 1);
  });

  it('leaves a tank that fails the roll where it was, unhurt', () => {
    const battle = atHill([WALK_BACKWARDS_LEVELS], 1, TANK);
    const before = unit(battle);
    const from = battle.session.getSession().events.length;
    battle.load([1, 1]);
    back(battle);

    expect(unit(battle)).toMatchObject({
      position: before.position,
      facing: before.facing,
      hexesMovedThisTurn: 0,
      armor: before.armor,
      structure: before.structure,
    });
    expect(unit(battle).prone).toBeFalsy();
    const events = battle.session.getSession().events.slice(from);
    expect(events.map(({ type }) => type)).toEqual([
      GameEventType.MovementDeclared,
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.MovementInterrupted,
      GameEventType.MovementLocked,
    ]);
    expect(events[3].payload).toMatchObject({
      cause: 'backing',
      at: before.position,
      hexesMoved: 0,
    });
  });

  // MovePathHandler.java:1874-1882 and :4103: the blast gives it another turn.
  // Stopped after one hex, a flank move counts as a cruise, also after that.
  it.each([
    ['at cruise', 'vehicles/Vedette Medium Tank', MovementType.Walk],
    ['at flank', 'vehicles/Sekhmet Assault Vehicle', MovementType.Run],
  ])('acts again after a mine and a failed climb %s', (_name, tank, speed) => {
    const { position } = unit(mover({}, [], tank, 10));
    const behind = (hexes: number) => ({
      q: position.q,
      r: position.r + hexes,
    });
    const battle = mover(
      {
        hills: [{ ...behind(2), level: 1 }],
        minefields: {
          [`${position.q},${position.r + 1}`]: {
            type: 'conventional',
            density: 5,
            damagePerLeg: 0,
          },
        },
      },
      [WALK_BACKWARDS_LEVELS],
      tank,
      10,
    );
    // The field goes off; no lasting harm, and the driving roll fails.
    battle.load([6, 6, ...Array.from({ length: 20 }, () => 1)]);
    order(battle, 0, 2, Facing.North, speed);

    expect(
      battle.session
        .getSession()
        .events.filter(({ type }) => type === GameEventType.MovementInterrupted)
        .map(({ payload }) => (payload as { cause: string }).cause),
    ).toEqual(['backing', 'mine']);
    expect(unit(battle)).toMatchObject({
      position: behind(1),
      hexesMovedThisTurn: 1,
      movementThisTurn: MovementType.Walk,
      lockState: LockState.Planning,
      movingOnAfterFall: { mpSpent: 1, hexesMoved: 1, mine: true },
    });
  });

  it('lists the roll in the forecast', () => {
    const played = atHill([WALK_BACKWARDS_LEVELS], 1, TANK);
    const move = declared(back(played));
    const battle = atHill([WALK_BACKWARDS_LEVELS], 1, TANK);
    const mover = unit(battle);

    expect(
      forecastMovementChecks(battle.session.getSession(), {
        grid: battle.session.getGrid(),
        declared: move,
        fromFacing: mover.facing,
        mover: { ...mover, position: move.to },
        capability:
          battle.session.getMovementCapability('attacker') ?? undefined,
      }),
    ).toEqual([
      expect.objectContaining({
        reasonCode: PSRTrigger.BackwardLevelChange,
        hex: move.to,
        targetNumber: 5,
      }),
    ]);
  });

  it('backs a hovercraft onto water at the same level without a roll', () => {
    const hover = 'vehicles/J. Edgar Light Hover Tank';
    const { position } = unit(mover({}, [], hover, 10));
    const battle = mover(
      { water: [{ q: position.q, r: position.r + 1 }] },
      [],
      hover,
      10,
    );
    expect(declared(back(battle)).backward).toBe(true);
    expect(rolls(battle)).toEqual([]);
  });

  // MoveStep.java:4086-4088.
  it('never backs a WiGE at all', () => {
    const battle = mover(
      {},
      [WALK_BACKWARDS_LEVELS],
      'vehicles/Coanda Personal Sports Craft',
      10,
    );
    expect(refused(back(battle)).details).toContain('max range for walk is 0');
  });
});

// ProtoMechs do not load into a battle yet, so their catalog movement is
// checked where an order is checked.
describe('a ProtoMech backing up a level', () => {
  const PROTO = 'protomechs/Basilisk 2.json';
  const commit = (optionalRules: readonly string[], level: number) => {
    const proto = catalogTurnUnit(PROTO);
    const grid = createMinimalGrid(3);
    const to = { q: 0, r: 1 };
    grid.hexes.set('0,1', { ...grid.hexes.get('0,1')!, elevation: level });
    return validateCommittedMovement({
      grid,
      unit: { ...proto, facing: Facing.North },
      to,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: proto,
      backward: true,
      optionalRules,
    });
  };

  it('climbs one level only under the rule, never two', () => {
    expect(commit([], 1).valid).toBe(false);
    expect(commit([WALK_BACKWARDS_LEVELS], 1).valid).toBe(true);
    expect(commit([WALK_BACKWARDS_LEVELS], 2).valid).toBe(false);
  });
});
