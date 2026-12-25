/**
 * Pushes, falls and kicks where units share a hex. The limits decide who has
 * to leave (MegaMek 48fcb2f64 Compute.java:567-727, 972-1031;
 * TWGameManager.java:9502-9535, 9694-9990, 17043-17075).
 */
import {
  Facing,
  FiringArc,
  GameEventType as Event,
  GameSide,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IPhysicalAttackResolvedPayload,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';

import { createMovementDeclaredEvent } from '../gameEvents';
import { createGameSession, startGame } from '../gameSessionCore';
import { appendEvent } from '../gameSessionEvents';
import { resolvePhysicalAttackDeclaration } from '../gameSessionPhysicalResolution';
import { SAMPLE_VEHICLE_INIT } from '../gameState/__tests__/initialization.combatState.fixtures';
import { createHexGrid } from '../hexGrid';
import { createDiceRoll } from '../hitLocation';
import { planLanding } from '../movementLanding';
import { resolvePhysicalAttack } from '../physicalAttacks';
import { hasEarlyAttackInReach, isAdjacentEnemy } from '../physicalTiming';

const north = (n: number): IHexCoordinate => ({ q: 0, r: -n });
const tank = (id: string): IGameUnit =>
  turnUnit(id, {
    unitType: UnitType.VEHICLE,
    motionType: GroundMotionType.TRACKED,
    vehicleInit: {
      ...SAMPLE_VEHICLE_INIT,
      motionType: GroundMotionType.TRACKED,
      altitude: 0,
    },
  });
const mek = (id: string): IGameUnit =>
  turnUnit(id, { unitType: UnitType.BATTLEMECH });

/** Hexes north of `from` lie `drop` levels lower. */
function board(drop = 0, from = 0): IHexGrid {
  const grid = createHexGrid({ radius: 6 });
  for (const [key, hex] of grid.hexes)
    if (hex.coord.r >= -from) grid.hexes.set(key, { ...hex, elevation: drop });
  return grid;
}

function battle(
  placed: readonly (readonly [IGameUnit, IHexCoordinate])[],
): IGameSession {
  const session = startGame(
    createGameSession(
      {
        mapRadius: 6,
        turnLimit: 0,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      placed.map(([unit]) => unit),
      { id: 'stack', sequencedTurns: true },
    ),
    GameSide.Player,
  );
  return placed.reduce(
    (current, [{ id }, to]) =>
      appendEvent(
        current,
        createMovementDeclaredEvent(
          current.id,
          current.events.length,
          current.currentState.turn,
          id,
          current.currentState.units[id].position,
          to,
          Facing.North,
          MovementType.Stationary,
          0,
          0,
        ),
      ),
    session,
  );
}

/** `p` attacks `o`; the first two dice are the attack roll, sixes at the end. */
function attack(
  session: IGameSession,
  attackType: 'push' | 'kick',
  script: readonly number[],
  grid = board(),
) {
  let drawn = 0;
  const context = {
    attackerTonnage: 50,
    pilotingSkill: 5,
    ...(attackType === 'kick' ? { limb: 'rightLeg' as const } : {}),
  };
  const after = resolvePhysicalAttackDeclaration({
    session,
    declaration: {
      id: 'declared',
      gameId: session.id,
      sequence: session.events.length,
      timestamp: '',
      turn: session.currentState.turn,
      phase: session.currentState.phase,
      type: Event.PhysicalAttackDeclared,
      payload: { attackerId: 'p', targetId: 'o', attackType, toHitNumber: 4 },
    },
    contextByAttacker: new Map(
      Object.keys(session.currentState.units).map((id) => [id, context]),
    ),
    diceRoller: () => createDiceRoll(script[drawn++] ?? 6, 6),
    grid,
    turn: session.currentState.turn,
  });
  const resolved = after.events.find(
    ({ type }) => type === Event.PhysicalAttackResolved,
  )?.payload as IPhysicalAttackResolvedPayload;
  return {
    resolved,
    at: (id: string) => {
      const { q, r } = after.currentState.units[id].position;
      return { q, r };
    },
  };
}

describe('a push into a hex with other units', () => {
  it("leaves a tank there, as a 'Mech may join it", () => {
    const { at, resolved } = attack(
      battle([
        [mek('p'), north(0)],
        [mek('o'), north(1)],
        [tank('o2'), north(2)],
      ]),
      'push',
      [],
    );
    expect(resolved.hit).toBe(true);
    expect([at('o'), at('o2'), at('p')]).toEqual([
      north(2),
      north(2),
      north(1),
    ]);
  });

  it("pushes on only the 'Mech in a mixed stack", () => {
    const { at } = attack(
      battle([
        [mek('p'), north(0)],
        [mek('o'), north(1)],
        [tank('p2'), north(2)],
        [mek('p3'), north(2)],
      ]),
      'push',
      [],
    );
    expect([at('o'), at('p2'), at('p3')]).toEqual([
      north(2),
      north(2),
      north(3),
    ]);
  });

  it('pushes on one unit of a full stack', () => {
    const { at } = attack(
      battle([
        [mek('p'), north(0)],
        [mek('o'), north(1)],
        [tank('o2'), north(2)],
        [tank('o3'), north(2)],
      ]),
      'push',
      [],
    );
    expect([at('o'), at('o2'), at('o3')]).toEqual([
      north(2),
      north(2),
      north(3),
    ]);
  });

  it('follows into a hex where a tank stays behind', () => {
    const { at } = attack(
      battle([
        [mek('p'), north(0)],
        [mek('o'), north(1)],
        [tank('o2'), north(1)],
      ]),
      'push',
      [],
    );
    expect([at('o'), at('o2'), at('p')]).toEqual([
      north(2),
      north(1),
      north(1),
    ]);
  });
});

describe('a fall into a hex with other units', () => {
  const ledge = () =>
    battle([
      [mek('p'), north(0)],
      [mek('o'), north(1)],
      [tank('o2'), north(2)],
    ]);

  it('hits a tank that then stays in the hex', () => {
    const { at, resolved } = attack(ledge(), 'push', [], board(2, 1));
    expect(resolved.fallsOnUnits).toMatchObject([
      { unitId: 'o', targetId: 'o2', hit: true, damage: 10 },
    ]);
    expect([at('o'), at('o2')]).toEqual([north(2), north(2)]);
  });

  it('chooses by a die which of two units it lands on', () => {
    const targets = [1, 2].map((die) => {
      const session = battle([
        [mek('p'), north(1)],
        [tank('o'), north(2)],
        [tank('p2'), north(2)],
      ]);
      const plan = planLanding(session, {
        unitId: 'p',
        from: north(1),
        at: north(2),
        height: 2,
        grid: board(2, 1),
        d6Roller: () => die,
      });
      expect(plan).toMatchObject({
        at: north(2),
        displaced: [],
        destroyed: [],
      });
      return plan.fallOnUnit?.targetId;
    });
    expect(targets).toEqual(['o', 'p2']);
  });

  it('makes room when a fall on level ground overfills the hex', () => {
    const session = battle([
      [mek('p'), north(1)],
      [tank('p2'), north(2)],
      [tank('p3'), north(2)],
    ]);
    const plan = planLanding(session, {
      unitId: 'p',
      from: north(1),
      at: north(2),
      height: 0,
      grid: board(),
      d6Roller: () => 1,
    });
    expect(plan.displaced).toMatchObject([
      { unitId: 'p3', to: north(3), reason: 'domino' },
    ]);
  });
});

describe('melee inside one hex', () => {
  it("lets a 'Mech kick a tank there, on any side", () => {
    const session = battle([
      [mek('p'), north(1)],
      [tank('o'), north(1)],
    ]);
    const { o, p } = session.currentState.units;
    expect(isAdjacentEnemy(p, o)).toBe(true);
    const kick = (...dice: number[]) => {
      let drawn = 0;
      const input: Parameters<typeof resolvePhysicalAttack>[0] = {
        attackerTonnage: 50,
        pilotingSkill: 5,
        componentDamage: p.componentDamage!,
        attackType: 'kick',
        limb: 'rightLeg',
        targetDistance: 0,
        targetUnitType: UnitType.VEHICLE,
        targetHasNativeHitTable: true,
        targetHitArc: FiringArc.Front,
      };
      return resolvePhysicalAttack(input, () => dice[drawn++] ?? 6);
    };
    expect(kick(6, 6, 6, 6)).toMatchObject({
      hit: true,
      hitArc: FiringArc.Front,
    });
    expect(kick(6, 6, 1, 1)).toMatchObject({
      hit: true,
      hitArc: FiringArc.Right,
    });
    expect(attack(session, 'kick', []).resolved.hit).toBe(true);
  });

  it('opens no early melee for a charge at a unit in the same hex', () => {
    const ran = (at: IHexCoordinate) => {
      const { currentState } = battle([
        [mek('p'), north(1)],
        [tank('o'), at],
      ]);
      const p = {
        ...currentState.units.p,
        movementThisTurn: MovementType.Run,
        hexesMovedThisTurn: 3,
        lockState: LockState.Pending,
      };
      const units = { ...currentState.units, p };
      return hasEarlyAttackInReach({ ...currentState, units }, p);
    };
    expect(ran(north(2))).toBe(true);
    expect(ran(north(1))).toBe(false);
  });

  // Nothing is ahead of the feet in the same hex (PushAttackAction.java:245-248).
  it('refuses a push there', () => {
    const { resolved } = attack(
      battle([
        [mek('p'), north(1)],
        [mek('o'), north(1)],
      ]),
      'push',
      [],
    );
    expect(resolved).toMatchObject({
      hit: false,
      location: 'TargetNotDirectlyAhead',
    });
  });
});
