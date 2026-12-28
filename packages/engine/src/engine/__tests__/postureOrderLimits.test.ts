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
  fought.order(MovementType.Walk, {}, { hexes });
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
