/** What a swarmed 'Mech's move does to the infantry on it (MegaMek 48fcb2f64). */
import type {
  IDamageAppliedPayload,
  IGameEvent,
  IGameSession,
  IHexGrid,
  IPhysicalAttackDeclaredPayload,
  ISwarmDismountedPayload,
} from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { checkAttackerOperability } from '@/utils/gameplay/attackLegality';
import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import { resolveSwarmsAfterMovement } from '@/utils/gameplay/battlearmor/swarmAfterMove';
import { resolveSwarmDamage } from '@/utils/gameplay/battlearmor/swarmSession';
import { appendShakeOffSwarm } from '@/utils/gameplay/battlearmor/swarmShakeOff';
import {
  createDamageAppliedEvent,
  createGoProneMovementDeclaredEvent,
  createMovementDeclaredEvent,
  createMovementLockedEvent,
  createUnitFellEvent,
} from '@/utils/gameplay/gameEvents';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import {
  createSwarmAttachedEvent,
  createSwarmDismountedEvent,
} from '@/utils/gameplay/gameEvents/battleArmorSwarm';
import { createMovementInterruptedEvent } from '@/utils/gameplay/gameEvents/movementInterrupted';
import {
  appendEvent,
  getActivePhaseUnitId,
  hydrateGameSessionFromEvents,
} from '@/utils/gameplay/gameSession';
import { getPhaseActivationOrder } from '@/utils/gameplay/gameSessionActivation';
import { resetPerTurnUnitFields } from '@/utils/gameplay/perTurnUnitFields';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { isPhaseActivationEligible } from '@/utils/gameplay/unitOperability';

import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import { adapted, catalogBattle, pilot } from './catalogBattle';
import { recordEvent } from './recordEvent';
import { swarm } from './swarmBattle.test-helpers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';
const PLATOON = 'infantry/clan-foot-point-anti-mech-flamer';

/** A battle in which the infantry has just attached to the Atlas. */
function attached(infantry: string, abilities: readonly string[] = []) {
  const battle = catalogBattle(infantry, 0, undefined, [], {
    abilities: { attacker: abilities },
  });
  return swarm(battle);
}

const swarming = (log: IGameSession): boolean =>
  swarmHostId(log.currentState.units.attacker) === 'target';
const ended = (log: IGameSession) =>
  log.events.find(({ type }) => type === GameEventType.SwarmDismounted)
    ?.payload;

function prone(log: IGameSession): IGameSession {
  const { target } = log.currentState.units;
  return appendEvent(
    log,
    createGoProneMovementDeclaredEvent(
      log.id,
      log.events.length,
      log.currentState.turn,
      'target',
      target.position,
      target.facing,
      1,
    ),
  );
}

/** The Atlas walks two hexes; the board gives them this terrain. */
function walk(
  log: IGameSession,
  terrain: readonly (Parameters<typeof terrainStringFromFeatures>[0] | null)[],
): { log: IGameSession; grid: IHexGrid } {
  const from = log.currentState.units.target.position;
  const path = [0, 1, 2].map((step) => ({ q: from.q, r: from.r + step }));
  const board = createMinimalGrid(20);
  const hexes = new Map(board.hexes);
  terrain.forEach((features, index) => {
    const at = path[index + 1];
    const key = `${at.q},${at.r}`;
    const hex = hexes.get(key);
    if (!hex) throw new Error(`No hex ${key}`);
    if (features)
      hexes.set(key, { ...hex, terrain: terrainStringFromFeatures(features) });
  });
  const event = createMovementDeclaredEvent(
    log.id,
    log.events.length,
    log.currentState.turn,
    'target',
    from,
    path[2],
    Facing.South,
    MovementType.Walk,
    2,
    2,
    path,
  );
  return {
    log: appendEvent(log, event),
    grid: { ...board, hexes },
  };
}

// TWGameManager.java:9279-9284, 24061-24064, 25145-25149.
describe('turns after a platoon is thrown off', () => {
  /** The 'Mech lies prone under the platoon, in a battle played in turns. */
  function lying() {
    const dice: number[] = [];
    const session = new InteractiveSession(
      8,
      0,
      new SeededRandom(7),
      createMinimalGrid(8),
      [adapted(PLATOON, GameSide.Player, 'attacker')],
      [adapted(ATLAS, GameSide.Opponent, 'target')],
      [pilot('attacker', GameSide.Player), pilot('target', GameSide.Opponent)],
      {},
      () => dice.shift() ?? 3,
      [],
      ['elimination'],
      7,
      undefined,
      undefined,
      { id: 'thrown-off', sequencedTurns: true },
    );
    dice.push(6, 6, 1, 1);
    session.advancePhase();
    session.advancePhase(GameSide.Player);
    recordEvent(session, ({ id, currentState }, sequence) =>
      createSwarmAttachedEvent({
        gameId: id,
        sequence,
        turn: currentState.turn,
        phase: currentState.phase,
        unitId: 'attacker',
        targetUnitId: 'target',
        rollTotal: 9,
        targetNumber: 5,
      }),
    );
    recordEvent(session, ({ id, currentState }, sequence) =>
      createUnitFellEvent({
        gameId: id,
        sequence,
        turn: currentState.turn,
        phase: currentState.phase,
        unitId: 'target',
        fallDamage: 0,
        newFacing: Facing.South,
        pilotDamage: 0,
      }),
    );
    expect(session.getSession().currentState.phase).toBe(GamePhase.Movement);
    expect(session.getActiveUnitId()).toBe('target');
    return { session, load: (next: readonly number[]) => dice.push(...next) };
  }
  const throwOff = (
    { session }: ReturnType<typeof lying>,
    cause: ISwarmDismountedPayload['cause'],
  ) =>
    recordEvent(session, ({ id, currentState }, sequence) =>
      createSwarmDismountedEvent({
        gameId: id,
        sequence,
        turn: currentState.turn,
        phase: currentState.phase,
        unitId: 'attacker',
        targetUnitId: 'target',
        cause,
        dismountDamage: 0,
      }),
    );
  // It fails to stand, falls, and has the MP to try again.
  const FALLS_THEN_STANDS = [
    1,
    1,
    ...Array.from({ length: 40 }, () => 3),
    6,
    6,
  ];

  it("lets the computer's 'Mech try again to stand", () => {
    const { session, load } = lying();
    load(FALLS_THEN_STANDS);
    session.runAITurn(GameSide.Opponent, 'target');
    const log = session.getSession();
    expect(ended(log)).toMatchObject({ cause: 'host_fell' });
    expect(
      log.events.some(({ type }) => type === GameEventType.UnitStood),
    ).toBe(true);
    expect(session.getActiveUnitId()).toBeNull();
  });

  it("leaves a player's 'Mech the turn, also after a reload", () => {
    const { session, load } = lying();
    load(FALLS_THEN_STANDS);
    session.attemptStandUp('target');
    const log = session.getSession();
    expect(ended(log)).toMatchObject({ cause: 'host_fell' });
    expect(session.getActiveUnitId()).toBe('target');
    const reloaded = hydrateGameSessionFromEvents(log.id, log.events);
    expect(getActivePhaseUnitId(reloaded)).toBe('target');
  });

  it.each([
    ['host_fell', false],
    ['host_jumped', false],
    ['host_in_fire', false],
    ['host_in_deep_water', false],
    ['dismount_roll', false],
    ['go_prone_dislodgement', false],
    ['let_go', false],
    ['target_destroyed', true],
  ] as const)('after %s the platoon has a turn: %s', (cause, acts) => {
    const battle = lying();
    throwOff(battle, cause);
    const order = getPhaseActivationOrder(battle.session.getSession());
    expect(order).toContain('target');
    expect(order.includes('attacker')).toBe(acts);
  });

  // Entity.java:10972-10978, :2383, :8097.
  it.each([
    ['host_fell', [false, false, false]],
    ['let_go', [false, false, false]],
    ['target_destroyed', [true, true, true]],
  ] as const)(
    'after %s it acts in the phases of that turn: %j',
    (cause, acts) => {
      const battle = lying();
      throwOff(battle, cause);
      const { attacker } = battle.session.getSession().currentState.units;
      expect(
        [
          GamePhase.Movement,
          GamePhase.WeaponAttack,
          GamePhase.PhysicalAttack,
        ].map((phase) => isPhaseActivationEligible(attacker, phase)),
      ).toEqual(acts);
      expect(checkAttackerOperability('attacker', attacker).canAttack).toBe(
        acts[1],
      );
      const next = resetPerTurnUnitFields(attacker, { presence: 'sparse' });
      expect(isPhaseActivationEligible(next, GamePhase.Movement)).toBe(true);
    },
  );

  it("does not let a platoon in the middle of another unit's move", () => {
    const battle = lying();
    const { session } = battle;
    recordEvent(
      session,
      ({ id, currentState }, sequence) =>
        ({
          ...createEventBase(
            id,
            sequence,
            GameEventType.MovementInterrupted,
            currentState.turn,
            currentState.phase,
            'target',
          ),
          payload: {
            unitId: 'target',
            at: currentState.units.target.position,
            facing: Facing.South,
            hexesMoved: 0,
            cause: 'fall',
            mpSpent: 1,
          },
        }) as IGameEvent,
    );
    throwOff(battle, 'target_destroyed');
    expect(getPhaseActivationOrder(session.getSession())[0]).toBe('attacker');
    expect(session.getActiveUnitId()).toBe('target');
  });
});

// MovePathHandler.java:5096-5120: the roll decides whether it falls on them.
describe('dropping prone while swarmed', () => {
  const before = () => prone(attached(SQUAD).session.getSession());

  it('falls on the squad when the roll succeeds', () => {
    const after = resolveSwarmsAfterMovement(before(), { d6Roller: () => 4 });
    expect(swarming(after)).toBe(false);
    expect(ended(after)).toMatchObject({ cause: 'host_fell' });
    expect(
      after.events.some(({ type }) => type === GameEventType.UnitFell),
    ).toBe(true);
    expect(after.currentState.units.target.prone).toBe(true);
  });

  it('goes prone with the squad still on it when the roll fails', () => {
    const after = resolveSwarmsAfterMovement(before(), { d6Roller: () => 1 });
    expect(swarming(after)).toBe(true);
    expect(after.currentState.units.target.prone).toBe(true);
    expect(
      after.events.some(({ type }) => type === GameEventType.UnitFell),
    ).toBe(false);
  });

  it('rolls nothing without a swarm', () => {
    const log = prone(catalogBattle(SQUAD, 0).session.getSession());
    expect(
      resolveSwarmsAfterMovement(log, {
        d6Roller: () => {
          throw new Error('No roll is due');
        },
      }),
    ).toBe(log);
  });
});

// MovePathHandler.java:5088-5120: a move drops the 'Mech when it ends; one a
// fall cuts short never gets there.
describe('a swarmed move that ends prone', () => {
  function moved(cut: 'fall' | 'mine' | null): IGameSession {
    const log = attached(SQUAD).session.getSession();
    const { id, currentState } = log;
    const from = currentState.units.target.position;
    const to = { q: from.q, r: from.r + 1 };
    let next = appendEvent(
      log,
      createMovementDeclaredEvent(
        id,
        log.events.length,
        currentState.turn,
        'target',
        from,
        to,
        Facing.South,
        MovementType.Walk,
        2,
        1,
        [from, to],
        { goProneAttempt: true, goProneMpCost: 1 },
      ),
    );
    if (cut === 'fall') {
      next = appendEvent(
        next,
        createUnitFellEvent({
          gameId: id,
          sequence: next.events.length,
          turn: currentState.turn,
          phase: next.currentState.phase,
          unitId: 'target',
          fallDamage: 0,
          newFacing: Facing.South,
          pilotDamage: 0,
        }),
      );
    }
    if (cut) {
      next = appendEvent(
        next,
        createMovementInterruptedEvent({
          gameId: id,
          sequence: next.events.length,
          turn: currentState.turn,
          payload: {
            unitId: 'target',
            at: to,
            path: [from, to],
            facing: Facing.South,
            hexesMoved: 1,
            cause: cut,
          },
        }),
      );
    }
    return appendEvent(
      next,
      createMovementLockedEvent(
        id,
        next.events.length,
        currentState.turn,
        'target',
      ),
    );
  }

  it('rolls for the squad once the move has ended', () => {
    const after = resolveSwarmsAfterMovement(moved(null), {
      d6Roller: () => 4,
    });
    expect(ended(after)).toMatchObject({ cause: 'host_fell' });
  });

  it('rolls nothing for a move a fall cut short', () => {
    const log = moved('fall');
    expect(
      resolveSwarmsAfterMovement(log, {
        d6Roller: () => {
          throw new Error('No roll is due');
        },
      }),
    ).toBe(log);
  });

  // A mine only breaks off the order; the route is walked to its end (:4095).
  it('rolls for a move a mine broke off', () => {
    const log = moved('mine');
    expect(log.currentState.units.target.prone).toBe(true);
    const after = resolveSwarmsAfterMovement(log, { d6Roller: () => 4 });
    expect(ended(after)).toMatchObject({ cause: 'host_fell' });
  });
});

// TWGameManager.java:8786-8805, MovePathHandler.java:2028-2045.
describe('a host in deep water or fire', () => {
  const deep = [{ type: TerrainType.Water, level: 2 }];
  const fire = [{ type: TerrainType.Fire, level: 1 }];
  const go = (infantry: string, terrain: Parameters<typeof walk>[1]) => {
    const { log, grid } = walk(
      attached(infantry).session.getSession(),
      terrain,
    );
    return resolveSwarmsAfterMovement(log, { d6Roller: () => 6, grid });
  };

  it('drowns a platoon in any hex it walks through', () => {
    const after = go(PLATOON, [deep, null]);
    expect(ended(after)).toMatchObject({ cause: 'host_in_deep_water' });
    expect(after.currentState.units.attacker.destroyed).toBe(true);
  });

  it('leaves it in water of depth 1, and battle armor in any', () => {
    const shallow = [{ type: TerrainType.Water, level: 1 }];
    expect(swarming(go(PLATOON, [shallow, shallow]))).toBe(true);
    expect(swarming(go(SQUAD, [deep, deep]))).toBe(true);
  });

  it('drives a platoon off in the burning hex it ends in, not battle armor', () => {
    expect(ended(go(PLATOON, [null, fire]))).toMatchObject({
      cause: 'host_in_fire',
    });
    expect(swarming(go(PLATOON, [fire, null]))).toBe(true);
    expect(swarming(go(SQUAD, [null, fire]))).toBe(true);
  });
});

// TWDamageManager.java:2739-2825.
it("sets off the implants of troopers the 'Mech falls on", () => {
  const struck = (abilities: readonly string[]) => {
    const log = prone(attached(PLATOON, abilities).session.getSession());
    const after = resolveSwarmsAfterMovement(log, { d6Roller: () => 4 });
    return after.events
      .slice(log.events.length)
      .filter(
        ({ type, payload }) =>
          type === GameEventType.DamageApplied &&
          (payload as IDamageAppliedPayload).unitId === 'target',
      ).length;
  };
  // Two groups of the fall, then the blast.
  expect(struck([])).toBe(2);
  expect(struck(['suicide_implants'])).toBe(3);
});

it('sets them off when a driver shakes the platoon off too', () => {
  const struck = (abilities: readonly string[]) => {
    const battle = catalogBattle(
      PLATOON,
      0,
      'vehicles/Manticore Heavy Tank',
      [],
      { abilities: { attacker: abilities } },
    );
    battle.session.applyVolley('target', []);
    swarm(battle);
    const log = battle.session.getSession();
    expect(swarming(log)).toBe(true);
    const after = appendShakeOffSwarm(log, {
      unitId: 'target',
      d6Roller: () => 6,
    });
    expect(swarming(after)).toBe(false);
    return after.events
      .slice(log.events.length)
      .some(
        ({ type, payload }) =>
          type === GameEventType.DamageApplied &&
          (payload as IDamageAppliedPayload).unitId === 'target',
      );
  };
  expect(struck([])).toBe(false);
  expect(struck(['suicide_implants'])).toBe(true);
});

// BrushOffAttackAction.java:266-274.
it('is one harder to brush off with magnetic claws', () => {
  const needed = (squad: string) => {
    const battle = attached(squad);
    battle.nextWeaponPhase();
    battle.session.advancePhase();
    battle.session.applyPhysicalAttack(
      'target',
      'attacker',
      'brush-off',
      'rightArm',
    );
    return battle.session
      .getSession()
      .events.flatMap(({ type, payload }) =>
        type === GameEventType.PhysicalAttackDeclared &&
        (payload as IPhysicalAttackDeclaredPayload).attackType === 'brush-off'
          ? [(payload as IPhysicalAttackDeclaredPayload).toHitNumber]
          : [],
      );
  };
  const [bare] = needed(SQUAD);
  expect(needed('battlearmor/Salamander Battle Armor (Sqd5)')).toEqual([
    (bare ?? 0) + 1,
  ]);
});

// Mek.java:3153-3167, TWDamageManager.java:272-283.
it('rolls its critical one location inward where the rolled one is gone', () => {
  const log = attached(SQUAD).session.getSession();
  const maimed = appendEvent(
    log,
    createDamageAppliedEvent({
      gameId: log.id,
      sequence: log.events.length,
      turn: log.currentState.turn,
      phase: log.currentState.phase,
      unitId: 'target',
      location: 'left_torso',
      damage: 53,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    }),
  );
  // A 10 on the swarm table is the left torso; then every die is a 6.
  const dice = [4, 6];
  const after = resolveSwarmDamage(maimed, () => dice.shift() ?? 6);
  expect(
    after.events
      .slice(log.events.length)
      .filter(({ type }) => type === GameEventType.CriticalHitResolved)
      .map(({ payload }) => (payload as { location: string }).location),
  ).toContain('center_torso');
});
