/**
 * Posture orders the battle refuses, and the gait and heat of those it takes
 * (MegaMek 48fcb2f64 MoveStep.java:2460-2540, :2638-2664, :3188-3189).
 */
import {
  GameEventType,
  GamePhase,
  MovementType,
  type IMovementDeclaredPayload,
  type StandUpMode,
} from '@/types/gameplay';
import { createUnitFellEvent } from '@/utils/gameplay/gameEvents';

import type { IApplyMovementOrder } from '../InteractiveSession.actions.movement';

import { catalogBattle, type ICatalogBattleSetting } from './catalogBattle';
import { destroySlot } from './meleeBattle';
import { recordEvent } from './recordEvent';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const RULES = ['tacops_careful_stand', 'tactical_hull_down'];

/** An Atlas (walk 3, run 5) about to move. */
function atlas(
  posture?: 'prone' | 'hullDown',
  setting: ICatalogBattleSetting = {},
) {
  const battle = catalogBattle(ATLAS, 8, undefined, RULES, setting);
  const { session } = battle;
  const unit = () => session.getSession().currentState.units.attacker;
  if (posture === 'prone') {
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
  while (session.getSession().currentState.phase !== GamePhase.Movement) {
    session.advancePhase();
  }
  /** Order a move; returns what it declared, if the battle took it. */
  const order = (
    type: MovementType,
    orders: IApplyMovementOrder = {},
    {
      turn = 0,
      hexes = 0,
      standUpMode,
    }: { turn?: number; hexes?: number; standUpMode?: StandUpMode } = {},
  ): IMovementDeclaredPayload | undefined => {
    const before = session.getSession().events.length;
    const { position, facing } = unit();
    session.applyMovement(
      'attacker',
      { q: position.q, r: position.r - hexes },
      (facing + turn) % 6,
      type,
      undefined,
      standUpMode,
      orders,
    );
    return session
      .getSession()
      .events.slice(before)
      .find(({ type }) => type === GameEventType.MovementDeclared)?.payload as
      | IMovementDeclaredPayload
      | undefined;
  };
  if (posture === 'hullDown') {
    order(MovementType.Walk, { hullDownEntryAttempt: true });
    do session.advancePhase();
    while (session.getSession().currentState.phase !== GamePhase.Movement);
  }
  return { battle, session, unit, order };
}

const BOTH = { hullDownEntryAttempt: true, goProneAttempt: true } as const;

describe('a move ends prone or hull down, not both', () => {
  it.each([
    ['turning', undefined, { turn: 1 }],
    ['moving', undefined, { hexes: 1 }],
    ['walking backwards', undefined, { hexes: -1 }],
    ['where it is', 'prone', {}],
    ['from hull down', 'hullDown', {}],
  ] as const)('refuses both %s', (_name, posture, where) => {
    const orders =
      'hexes' in where && where.hexes < 0 ? { ...BOTH, backward: true } : BOTH;
    expect(
      atlas(posture).order(MovementType.Walk, orders, where),
    ).toBeUndefined();
  });
});

describe('a unit that stays down does not stand carefully', () => {
  it('takes the heat of its run', () => {
    const plain = atlas('prone').order(
      MovementType.Run,
      { stayProne: true },
      { turn: 1 },
    );
    const careful = atlas('prone').order(
      MovementType.Run,
      { stayProne: true },
      { turn: 1, standUpMode: 'careful' },
    );
    expect(plain?.heatGenerated).toBe(2);
    expect(careful?.heatGenerated).toBe(2);
  });
});

// MoveStep.java:2638-2664: standing on a destroyed gyro, a 'Mech without tracks
// takes no step that costs MP.
describe('a standing unit with a destroyed gyro', () => {
  function crippled(posture?: 'hullDown') {
    const fought = atlas(posture);
    destroySlot(fought.battle, 'Gyro', 'center_torso');
    destroySlot(fought.battle, 'Gyro', 'center_torso');
    return fought;
  }

  it.each([
    ['go prone', MovementType.Walk, { goProneAttempt: true }, 0],
    ['turn', MovementType.Walk, {}, 1],
    ['turn and go prone', MovementType.Walk, { goProneAttempt: true }, 1],
    ['go hull down', MovementType.Walk, { hullDownEntryAttempt: true }, 0],
  ] as const)('may not %s', (_name, type, orders, turn) => {
    const fought = crippled();
    expect(fought.order(type, orders, { turn })).toBeUndefined();
    expect(fought.unit()).toMatchObject({ prone: false });
  });

  it('may hold still', () => {
    expect(crippled().order(MovementType.Stationary)).toBeDefined();
  });

  // A turn in a jump costs no MP (TurnStep.java:77), so only the hexes are
  // refused (MoveStep.java:2640).
  it('may turn in a jump in place, and may not jump a hex', () => {
    const jump = (hexes: number) => {
      const battle = catalogBattle(
        'battlemechs/1-age-of-war/standard/Wasp WSP-1A',
        8,
      );
      const { session } = battle;
      while (session.getSession().currentState.phase !== GamePhase.Movement) {
        session.advancePhase();
      }
      destroySlot(battle, 'Gyro', 'center_torso');
      destroySlot(battle, 'Gyro', 'center_torso');
      const unit = () => session.getSession().currentState.units.attacker;
      const { position, facing } = unit();
      session.applyMovement(
        'attacker',
        { q: position.q, r: position.r - hexes },
        (facing + 1) % 6,
        MovementType.Jump,
      );
      return unit().facing !== facing;
    };

    expect(jump(0)).toBe(true);
    expect(jump(1)).toBe(false);
  });

  // The conversion is its own step, which a QuadVee on a destroyed gyro may
  // still take back to 'Mech mode (MoveStep.java:2647-2650).
  it('may convert a QuadVee back where it stands', () => {
    const battle = catalogBattle(
      'battlemechs/6-dark-age/experimental/Harpagos Unknown',
      8,
    );
    const { session } = battle;
    const state = () => session.getSession().currentState;
    const unit = () => state().units.attacker;
    const toMovement = () => {
      while (state().phase !== GamePhase.Movement) session.advancePhase();
    };
    const convert = (conversionMode: 'vehicle' | 'mek') =>
      session.applyRuntimeMovementState('attacker', {
        source: 'conversion_action',
        conversionMode,
        conversionStepCount: 1,
        conversionMpCost: 2,
        unitHeight: null,
      });
    const hold = (type: MovementType) =>
      session.applyMovement('attacker', unit().position, unit().facing, type);
    toMovement();
    convert('vehicle');
    hold(MovementType.Stationary);
    battle.nextWeaponPhase();
    battle.nextWeaponPhase();
    toMovement();
    destroySlot(battle, 'Gyro', 'center_torso');
    destroySlot(battle, 'Gyro', 'center_torso');
    convert('mek');
    const before = session.getSession().events.length;
    hold(MovementType.Walk);

    expect(
      session
        .getSession()
        .events.slice(before)
        .map(({ type }) => type),
    ).toContain(GameEventType.MovementDeclared);
  });

  // Going prone from hull down costs no MP (GoProneStep.java:55-59).
  it('may go prone from hull down', () => {
    const fought = crippled('hullDown');
    fought.order(MovementType.Stationary, { goProneAttempt: true });
    expect(fought.unit()).toMatchObject({ prone: true, hullDown: false });
  });
});

/** The first hex of a walk of `hexes` is mined, so another order follows. */
function mined(hexes: number) {
  const start = atlas().unit().position;
  const fought = atlas(undefined, {
    minefields: {
      [`${start.q},${start.r - 1}`]: {
        type: 'conventional',
        damagePerLeg: 6,
        source: 'scenario',
      },
    },
  });
  fought.battle.load(Array(12).fill(6));
  fought.order(hexes > 3 ? MovementType.Run : MovementType.Walk, {}, { hexes });
  expect(fought.unit().movingOnAfterFall).toMatchObject({ mpSpent: hexes });
  return fought;
}

// The order after a cut-short move pays the MP already used once.
describe('a drop or hull down ordered after a move over a mine', () => {
  // 2 MP used, a hex and the drop: 4 of the run's 5.
  it('moves on and drops with what is left', () => {
    const declared = mined(2).order(
      MovementType.Run,
      { goProneAttempt: true },
      { hexes: 1 },
    );
    expect(declared?.mpUsed).toBe(4);
  });

  // 2 MP used, a hex and the hull down: all of the run's 5.
  it('moves on and goes hull down with what is left', () => {
    const declared = mined(2).order(
      MovementType.Run,
      { hullDownEntryAttempt: true },
      { hexes: 1 },
    );
    expect(declared?.mpUsed).toBe(5);
  });

  // The drop is 1 MP, and a run once the walk MP is used up.
  it('counts a drop alone as a run', () => {
    const fought = mined(3);
    fought.session.goProne('attacker');
    expect(fought.unit()).toMatchObject({
      prone: true,
      movementThisTurn: MovementType.Run,
      hexesMovedThisTurn: 3,
    });
  });

  it('counts a drop alone as a walk while the walk MP lasts', () => {
    const fought = atlas();
    fought.session.goProne('attacker');
    expect(fought.unit()).toMatchObject({
      prone: true,
      movementThisTurn: MovementType.Walk,
    });
  });
});

// Hull down where the unit stands costs 2 MP (HullDownStep.java:94) on top of
// what the turn used, and past the walk MP it is a run (MoveStep.java:2460-2540).
describe('a hull down where the unit stands, after a move over a mine', () => {
  const hullDown = { hullDownEntryAttempt: true } as const;

  // The walk before the mine built 1 heat; the run of the whole turn is 2.
  it.each([
    [2, 4],
    [3, 5],
  ] as const)(
    'with %i MP used it is recorded as a run of the whole turn',
    (used, mpUsed) => {
      const fought = mined(used);
      const declared = fought.order(MovementType.Walk, hullDown);

      expect(declared).toMatchObject({
        movementType: MovementType.Run,
        mpUsed,
        heatGenerated: 1,
      });
      expect(fought.unit()).toMatchObject({
        hullDown: true,
        movementThisTurn: MovementType.Run,
        hexesMovedThisTurn: used,
      });
    },
  );

  it('takes the order as the run it is', () => {
    expect(mined(3).order(MovementType.Run, hullDown)?.mpUsed).toBe(5);
  });

  it('is refused past the run MP', () => {
    const fought = mined(4);
    expect(fought.order(MovementType.Walk, hullDown)).toBeUndefined();
    expect(fought.unit().hullDown).toBeFalsy();
  });

  it('stays a walk, and no run, while the walk MP lasts', () => {
    expect(atlas().order(MovementType.Run, hullDown)).toBeUndefined();
    expect(atlas().order(MovementType.Walk, hullDown)).toMatchObject({
      movementType: MovementType.Walk,
      mpUsed: 2,
      heatGenerated: 1,
    });
  });
});

// An UrbanMech walks 2 and runs 3; standing up takes 2.
describe('a posture order after standing up on 2 walk MP', () => {
  function stood() {
    const fought = catalogBattle(
      'battlemechs/2-star-league/standard/UrbanMech UM-R60',
      8,
      undefined,
      RULES,
    );
    const { session } = fought;
    recordEvent(session, (game, sequence) =>
      createUnitFellEvent({
        gameId: game.id,
        sequence,
        turn: game.currentState.turn,
        phase: game.currentState.phase,
        unitId: 'attacker',
        fallDamage: 0,
        newFacing: game.currentState.units.attacker.facing,
        pilotDamage: 0,
      }),
    );
    while (session.getSession().currentState.phase !== GamePhase.Movement) {
      session.advancePhase();
    }
    fought.load([6, 6]);
    session.attemptStandUp('attacker');
    const unit = () => session.getSession().currentState.units.attacker;
    expect(unit().prone).toBe(false);
    return { session, unit };
  }

  it('drops as a run', () => {
    const { session, unit } = stood();
    session.goProne('attacker');

    expect(unit()).toMatchObject({
      prone: true,
      movementThisTurn: MovementType.Run,
    });
  });
});

// A Mercury walks 8, runs 12 and 16 with MASC.
const MERCURY = 'battlemechs/2-star-league/advanced/Mercury MCY-99';

/** A hull down or drop where the unit stands, after `used` MP and a mine. */
function orderAfterMine(
  file: string,
  used: number,
  orders: IApplyMovementOrder,
  before: (battle: ReturnType<typeof catalogBattle>) => void = () => {},
) {
  const at = catalogBattle(file, 14).session.getSession().currentState.units
    .attacker.position;
  const battle = catalogBattle(file, 14, undefined, ['tactical_hull_down'], {
    minefields: {
      [`${at.q},${at.r - 1}`]: {
        type: 'conventional',
        damagePerLeg: 1,
        source: 'scenario',
      },
    },
  });
  const { session } = battle;
  while (session.getSession().currentState.phase !== GamePhase.Movement) {
    session.advancePhase();
  }
  before(battle);
  const unit = () => session.getSession().currentState.units.attacker;
  const order = (
    type: MovementType,
    ordered: IApplyMovementOrder,
    hexes = 0,
  ) => {
    battle.load(Array(20).fill(6));
    const from = session.getSession().events.length;
    const { position, facing } = unit();
    session.applyMovement(
      'attacker',
      { q: position.q, r: position.r - hexes },
      facing,
      type,
      undefined,
      undefined,
      ordered,
    );
    return session.getSession().events.slice(from);
  };
  order(MovementType.Run, {}, used);
  expect(unit().movingOnAfterFall).toMatchObject({ mpSpent: used });
  const events = order(MovementType.Walk, orders);
  return {
    unit,
    events,
    rolls: events.filter(({ type }) => type === GameEventType.PSRTriggered),
  };
}

// The turn is a run, so a damaged gyro or hip is rolled for
// (MovePathHandler.java:1282-1286, TWRulesPSR.java:67-70).
describe('a hull down in place that makes the turn a run', () => {
  const hullDown = { hullDownEntryAttempt: true } as const;
  const gyro = (battle: ReturnType<typeof catalogBattle>) =>
    destroySlot(battle, 'Gyro', 'center_torso');
  const hip = (battle: ReturnType<typeof catalogBattle>) =>
    destroySlot(battle, 'Hip', 'left_leg');
  const masc = (battle: ReturnType<typeof catalogBattle>) => {
    battle.session.activateMovementEnhancement('attacker', 'MASC');
  };

  it.each([
    ['gyro', ATLAS, gyro],
    ['hip', MERCURY, hip],
  ] as const)('rolls for a damaged %s', (_name, file, damage) => {
    expect(orderAfterMine(file, 3, hullDown, damage).rolls).toHaveLength(1);
  });

  it('rolls nothing for one that drops prone', () => {
    const dropped = orderAfterMine(ATLAS, 3, { goProneAttempt: true }, gyro);
    expect(dropped.unit().prone).toBe(true);
    expect(dropped.rolls).toEqual([]);
  });

  // 11 MP used and 2 more pass the run of 12 (MoveStep.java:2499-2517).
  it('checks the MASC that pays for it', () => {
    const ordered = orderAfterMine(MERCURY, 11, hullDown, masc);
    expect(ordered.unit()).toMatchObject({ hullDown: true });
    expect(ordered.rolls).toHaveLength(1);
  });

  // 4 MP used and 2 more are 6 of the run's 5.
  it('is refused with the reason of the run', () => {
    const refused = orderAfterMine(ATLAS, 4, hullDown).events.find(
      ({ type }) => type === GameEventType.MovementInvalid,
    );
    expect(refused?.payload).toMatchObject({
      reason: 'InsufficientMP',
      details: 'Going hull down costs 6 MP',
    });
  });
});
