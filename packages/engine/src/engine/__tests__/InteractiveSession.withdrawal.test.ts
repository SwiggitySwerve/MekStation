import { describe, it, expect } from '@jest/globals';

import type { IWeapon } from '@/simulation/ai/types';

import { makeGameUnits } from '@/__tests__/helpers/roster';
/**
 * Integration test — player withdrawal through `InteractiveSession`.
 *
 * Exercises the player-facing `declareWithdrawal` action end-to-end:
 * the engine emits a `WithdrawalDeclared` event, latches the unit's
 * `isWithdrawing` flag, and the unit exits via the existing
 * `UnitRetreated` machinery when it reaches its edge during a phase
 * advance.
 */
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { holdStatusLines } from '@/utils/gameplay/battlearmor/swarm';
import { createPhysicalAttackResolvedEvent } from '@/utils/gameplay/gameEvents/statusPhysical';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState/gameStateReducer';
import { representedUnitMoveRefusal } from '@/utils/gameplay/unitImmobility';
import { isPhaseActivationEligible } from '@/utils/gameplay/unitOperability';

import type { IAdaptedUnit } from '../types';

import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import { declared, duel, strike } from './meleeBattle';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

// `createGameSession` deploys player units on row r = +5
// (`PLAYER_DEPLOY_ROW`). Using a map radius of 5 makes that deploy row
// the south edge, so a unit declaring withdrawal toward 'south' is
// already on its target edge and exits on the next phase advance.
const MAP_RADIUS = 5;
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

function makeWeapon(id: string): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function makeAdaptedUnit(id: string, side: GameSide): IAdaptedUnit {
  return {
    id,
    side,
    // Player units deploy on the south edge (r = +mapRadius); place
    // them right there so a withdrawal toward 'south' exits at once.
    position:
      side === GameSide.Player
        ? { q: 0, r: MAP_RADIUS }
        : { q: 0, r: -MAP_RADIUS },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: { center_torso: 31 },
    structure: { center_torso: 21 },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [makeWeapon(`${id}-medium-laser`)],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

function makeSession(): InteractiveSession {
  return new InteractiveSession(
    MAP_RADIUS,
    30,
    new SeededRandom(42),
    createMinimalGrid(MAP_RADIUS),
    [makeAdaptedUnit('unit-player', GameSide.Player)],
    [makeAdaptedUnit('unit-opponent', GameSide.Opponent)],
    makeGameUnits(),
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('InteractiveSession.declareWithdrawal', () => {
  it('emits a player WithdrawalDeclared event and flags the unit', () => {
    const session = makeSession();
    session.declareWithdrawal('unit-player', 'south');

    const events = session.getSession().events;
    const declared = events.find(
      (e) => e.type === GameEventType.WithdrawalDeclared,
    );
    expect(declared).toBeDefined();
    expect((declared!.payload as { edge: string }).edge).toBe('south');
    expect((declared!.payload as { declaredBy: string }).declaredBy).toBe(
      'player',
    );

    const unit = session.getState().units['unit-player'];
    expect(unit.isWithdrawing).toBe(true);
    expect(unit.retreatTargetEdge).toBe('south');
  });

  it('is sticky — the withdrawal cannot be cancelled or re-aimed', () => {
    const session = makeSession();
    session.declareWithdrawal('unit-player', 'south');
    const countAfterFirst = session.getSession().events.length;

    // A second declaration toward a different edge is a no-op.
    session.declareWithdrawal('unit-player', 'north');
    expect(session.getSession().events.length).toBe(countAfterFirst);
    expect(session.getState().units['unit-player'].retreatTargetEdge).toBe(
      'south',
    );
  });
});

// A successful grapple moves the attacker onto the target. Neither moves, so
// neither leaves, until the grapple is broken (Mek.java:6250-6259).
it.each([
  ['the caught', 'unit-player'],
  ['the grappling', 'unit-opponent'],
])(
  "keeps %s 'Mech of a grapple on the map until it breaks free",
  (_role, leaver) => {
    const session = makeSession();
    const initial = session.getSession();
    const grapple = (attackType: 'grapple' | 'break-grapple') =>
      session.appendEvent(
        createPhysicalAttackResolvedEvent(
          initial.id,
          session.getSession().events.length,
          session.getState().turn,
          'unit-opponent',
          'unit-player',
          attackType,
          12,
          2,
          true,
          0,
        ),
      );
    const leaving = () => session.getState().units[leaver];
    grapple('grapple');
    // Both stand on the south edge now.
    expect(leaving().position.r).toBe(MAP_RADIUS);
    session.declareWithdrawal(leaver, 'south');

    session.advancePhase();
    session.advancePhase();

    expect(leaving().hasRetreated).not.toBe(true);
    expect(representedUnitMoveRefusal(leaving())).toBe('Held in a grapple');
    expect(isPhaseActivationEligible(leaving(), GamePhase.Movement)).toBe(
      false,
    );
    expect(holdStatusLines(leaving(), [...initial.units])).toEqual([
      expect.stringContaining('until free of the grapple with'),
    ]);

    grapple('break-grapple');
    session.advancePhase();
    session.advancePhase();

    expect(leaving().hasRetreated).toBe(true);
    const final = session.getSession();
    expect(deriveState(final.id, final.events).units).toEqual(
      final.currentState.units,
    );
  },
);

// Else two units in a grapple would stand still for the rest of the battle.
it('has a computer unit break out of a grapple, and move after it', () => {
  const battle = duel(ATLAS, ATLAS, undefined, ['tacops_grappling']);
  const { session, load } = battle;
  const caught = () => session.getState().units.target;
  expect(strike(battle, 'grapple', [6, 6]).resolved.hit).toBe(true);
  while (session.getState().phase !== GamePhase.PhysicalAttack)
    session.advancePhase();
  const from = session.getSession().events.length;

  session.runAITurn(caught().side);
  load(Array<number>(20).fill(6));
  session.advancePhase();

  expect(
    declared(session.getSession().events.slice(from)).filter(
      ({ attackerId }) => attackerId === 'target',
    ),
  ).toEqual([expect.objectContaining({ attackType: 'break-grapple' })]);
  expect(caught().grappledUnitId).toBeUndefined();
  expect(representedUnitMoveRefusal(caught())).toBeNull();
});

// The computer holds its blows while it leaves, but it cannot leave a grapple
// it does not break.
it.each([
  ['the caught one', ['target']],
  ['the grappling one', ['attacker']],
  ['both', ['attacker', 'target']],
])(
  'has a withdrawing computer unit break out unattacked and leave (%s)',
  (_who, leavers) => {
    const battle = duel(ATLAS, ATLAS, undefined, ['tacops_grappling']);
    const { session, load } = battle;
    expect(strike(battle, 'grapple', [6, 6]).resolved.hit).toBe(true);
    const unit = (id: string) => session.getState().units[id];
    for (const id of leavers)
      session.declareWithdrawal(id, id === 'attacker' ? 'south' : 'north');
    load(Array<number>(400).fill(6));
    const from = session.getSession().events.length;

    for (
      let step = 0;
      step < 60 && session.getState().status === GameStatus.Active;
      step++
    ) {
      const act = () =>
        leavers.forEach((id) => session.runAITurn(unit(id).side));
      act();
      // A unit the computer does not play passes, so the other gets its turn.
      if (session.getState().phase === GamePhase.PhysicalAttack)
        ['attacker', 'target']
          .filter((id) => !leavers.includes(id))
          .forEach((id) => session.completePhysicalAttack(id));
      act();
      session.advancePhase();
    }

    const orders = declared(session.getSession().events.slice(from));
    // One order each, and no other blow while nobody has attacked.
    expect(orders.map(({ attackType }) => attackType)).toEqual(
      leavers.map(() => 'break-grapple'),
    );
    expect(leavers.some((id) => unit(id).hasRetreated)).toBe(true);
    for (const id of leavers) expect(unit(id).grappledUnitId).toBeUndefined();
  },
);

it("keeps a 'Mech that a chain whip caught on the map", () => {
  const session = makeSession();
  const initial = session.getSession();
  session.appendEvent(
    createPhysicalAttackResolvedEvent({
      gameId: initial.id,
      sequence: initial.events.length,
      turn: initial.currentState.turn,
      attackType: 'grapple',
      roll: 12,
      toHitNumber: 2,
      attackerId: 'unit-opponent',
      targetId: 'unit-player',
      hit: true,
      chainWhipGrapple: { attackerArm: 'right', targetArm: 'left' },
    }),
  );
  session.declareWithdrawal('unit-player', 'south');
  session.advancePhase();
  session.advancePhase();

  expect(session.getState().units['unit-player']).toMatchObject({
    grappledUnitId: 'unit-opponent',
    isWithdrawing: true,
  });
  expect(session.getState().units['unit-player'].hasRetreated).not.toBe(true);
});

// A battle saved while 'north' still meant the bottom row: the log replays as
// recorded, and the unit now has the top row to reach.
it('keeps playing a saved withdrawal whose edge name has changed ends', () => {
  const session = makeSession();
  session.advancePhase();
  session.declareWithdrawal('unit-player', 'north');
  const start = session.getState().units['unit-player'].position;
  const moved = { q: start.q, r: start.r - 1 };
  session.applyMovement('unit-player', moved, Facing.North, MovementType.Walk);
  const saved = session.getSession();
  const loaded = hydrateGameSessionFromEvents(saved.id, saved.events);
  expect(loaded.currentState.units).toEqual(saved.currentState.units);

  const resumed = InteractiveSession.fromSession(loaded, () => 3);
  resumed.advancePhase();
  resumed.advancePhase();
  expect(resumed.getState().units['unit-player']).toMatchObject({
    position: moved,
    isWithdrawing: true,
    retreatTargetEdge: 'north',
  });
  expect(
    resumed
      .getSession()
      .events.filter((e) => e.type === GameEventType.UnitRetreated),
  ).toHaveLength(0);
});
