/**
 * Version-4 (alternating turn) ground occupancy at the authoritative movement
 * boundaries: `applyInteractiveSessionMovement` and the P2P host translator
 * `translateDeclareMovement` (reached through `translateIntentToEvents`).
 *
 * Every match has MegaMek's limits. A BattleMech may walk through a vehicle of
 * its side and may end its walk or jump on any vehicle's hex, but it cannot
 * walk on through an enemy vehicle, and it never ends on another 'Mech's hex.
 * A jump clears both. An enemy hidden by fog is refused with the generic
 * detail only.
 *
 * Fixtures are event-sourced: units are placed with turn-1 stationary
 * declarations, and every check runs on a clean turn-2 Movement phase in
 * which the moving Mek is the active unit. Cold recovery rebuilds the
 * session from JSON-copied events and repeats the verdicts.
 */

import { describe, expect, it } from '@jest/globals';

import { makeVehicleInit } from '@/engine/__tests__/attackProjectionOpening.test-helpers';
import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions.movement';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type IGameSession,
  type IGameUnit,
  type IHex,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  hydrateGameSessionFromEvents,
  lockMovement,
  passPhaseActivation,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  chooseFirstMover,
  pendingInitiativeWinner,
} from '@/utils/gameplay/turnSequence';
import {
  buildSessionVisibilityState,
  canPlayerSeeUnit,
} from '@/utils/gameplay/visibility';

import {
  buildDeclareMovementIntent,
  translateIntentToEvents,
  type IIntentTranslationAuthorityContext,
  type IntentTranslationResult,
} from '../intentTranslation';

const HOST_PEER = 'host-peer';
const GUEST_PEER = 'guest-peer';
const FIXED_TIMESTAMP = '2026-12-16T00:00:00.000Z';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const S1: IHexCoordinate = { q: 0, r: 1 };
const S2: IHexCoordinate = { q: 0, r: 2 };
const PARK_PLAYER: IHexCoordinate = { q: -5, r: 0 };
const PARK_OPPONENT: IHexCoordinate = { q: 5, r: -5 };

const MEK_MOVER = 'p-mek';
const FRIENDLY_TANK = 'p-tank';
const ENEMY_TANK = 'o-tank';
const ENEMY_MEK = 'o-mek';

const MEK_WALK4_RUN6_JUMP4: IMovementCapability = {
  walkMP: 4,
  runMP: 6,
  jumpMP: 4,
  movementHeatProfile: 'mek',
};
const TANK_CRUISE4: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

const MOVEMENT_BY_UNIT: ReadonlyMap<string, IMovementCapability> = new Map([
  [MEK_MOVER, MEK_WALK4_RUN6_JUMP4],
  [FRIENDLY_TANK, TANK_CRUISE4],
  [ENEMY_TANK, TANK_CRUISE4],
  [ENEMY_MEK, MEK_WALK4_RUN6_JUMP4],
]);

function tank(id: string): IGameUnit {
  return turnUnit(id, {
    name: id,
    unitType: UnitType.VEHICLE,
    vehicleInit: makeVehicleInit(),
    armorByLocation: undefined,
    structureByLocation: undefined,
  });
}

/** Mover first so it is the first Player activation when Player moves first. */
function roster(): readonly IGameUnit[] {
  return [
    turnUnit(MEK_MOVER, { unitType: UnitType.BATTLEMECH }),
    tank(FRIENDLY_TANK),
    tank(ENEMY_TANK),
    turnUnit(ENEMY_MEK, { unitType: UnitType.BATTLEMECH }),
  ];
}

function grid(elevations: readonly [IHexCoordinate, number][] = []): IHexGrid {
  const base = createHexGrid({ radius: 8 });
  const hexes = new Map<string, IHex>(base.hexes);
  for (const [coord, elevation] of elevations) {
    const key = coordToKey(coord);
    const hex = hexes.get(key);
    if (!hex) throw new Error(`Missing hex ${key}`);
    hexes.set(key, { ...hex, elevation });
  }
  return { config: base.config, hexes };
}

/** Player wins every roll (12 vs 2); no tie, no ambient randomness. */
function playerWinsDice(): () => number {
  const faces = [6, 6, 1, 1];
  let index = 0;
  return () => faces[index++ % faces.length];
}

function resolveSequencedInitiative(session: IGameSession): IGameSession {
  let next = rollInitiative(session, undefined, playerWinsDice());
  const winner = pendingInitiativeWinner(next);
  if (winner !== GameSide.Player) {
    throw new Error(`Expected Player to win initiative, got ${winner}`);
  }
  next = chooseFirstMover(next, GameSide.Player, GameSide.Player);
  return advancePhase(next);
}

function passAllActivations(session: IGameSession): IGameSession {
  let next = session;
  for (
    let id = getActivePhaseUnitId(next);
    id;
    id = getActivePhaseUnitId(next)
  ) {
    next = passPhaseActivation(next, id);
  }
  return next;
}

/**
 * Event-sourced Movement session on turn 2 with exact placements. v4 uses
 * the alternating activation driver, v3 the legacy six-phase driver.
 */
function movementSession(options: {
  readonly v4: boolean;
  readonly placements: Readonly<Record<string, IHexCoordinate>>;
  readonly fogOfWar?: boolean;
}): IGameSession {
  const units = roster();
  const placements: Record<string, IHexCoordinate> = {
    [MEK_MOVER]: ORIGIN,
    [FRIENDLY_TANK]: PARK_PLAYER,
    [ENEMY_TANK]: PARK_OPPONENT,
    [ENEMY_MEK]: { q: 6, r: -6 },
    ...options.placements,
  };
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 30,
      victoryConditions: ['destroy_all'],
      optionalRules: [],
      ...(options.fogOfWar ? { fogOfWar: true } : {}),
    },
    units,
    {
      id: options.v4 ? 'v4-ground-occupancy' : 'v3-ground-occupancy',
      createdAt: FIXED_TIMESTAMP,
      hostPeerId: HOST_PEER,
      guestPeerId: GUEST_PEER,
      sideOwners: {
        [GameSide.Player]: HOST_PEER,
        [GameSide.Opponent]: GUEST_PEER,
      },
      ...(options.v4 ? { sequencedTurns: true } : {}),
    },
  );
  session = startGame(session, GameSide.Player);

  const enterMovement = (current: IGameSession): IGameSession =>
    options.v4
      ? resolveSequencedInitiative(current)
      : advancePhase(rollInitiative(current, GameSide.Player, () => 6));

  const place = (current: IGameSession, unitId: string): IGameSession => {
    const unit = current.currentState.units[unitId];
    const to = placements[unitId];
    const facing = unit.side === GameSide.Player ? Facing.South : Facing.North;
    const declared = declareMovement(
      current,
      unitId,
      unit.position,
      to,
      facing,
      MovementType.Stationary,
      0,
      0,
      [to],
    );
    return lockMovement(declared, unitId);
  };

  session = enterMovement(session); // Turn 1 Movement
  if (options.v4) {
    for (
      let id = getActivePhaseUnitId(session);
      id;
      id = getActivePhaseUnitId(session)
    ) {
      session = place(session, id);
    }
  } else {
    for (const unit of units) session = place(session, unit.id);
  }

  // Movement -> WeaponAttack -> PhysicalAttack -> Heat -> End -> Initiative
  for (let step = 0; step < 5; step += 1) {
    if (options.v4) session = passAllActivations(session);
    session = advancePhase(session);
  }
  session = enterMovement(session); // Turn 2 Movement

  expect(session.currentState.turn).toBe(2);
  expect(session.currentState.phase).toBe(GamePhase.Movement);
  expect(Boolean(session.currentState.sequencedTurns)).toBe(options.v4);
  for (const [unitId, coord] of Object.entries(placements)) {
    expect(session.currentState.units[unitId].position).toEqual(coord);
  }
  if (options.v4) expect(getActivePhaseUnitId(session)).toBe(MEK_MOVER);
  return session;
}

interface IMove {
  readonly to: IHexCoordinate;
  readonly movementType: MovementType;
  readonly path?: readonly IHexCoordinate[];
}

const WALK_THROUGH_S1_TO_S2: IMove = {
  to: S2,
  movementType: MovementType.Walk,
  path: [ORIGIN, S1, S2],
};
const WALK_STOP_ON_S1: IMove = {
  to: S1,
  movementType: MovementType.Walk,
  path: [ORIGIN, S1],
};
const JUMP_ONTO_S1: IMove = { to: S1, movementType: MovementType.Jump };
const JUMP_OVER_S1_TO_S2: IMove = { to: S2, movementType: MovementType.Jump };
const JUMP_ONTO_S2: IMove = { to: S2, movementType: MovementType.Jump };

function authority(movementGrid: IHexGrid): IIntentTranslationAuthorityContext {
  return { grid: movementGrid, movementByUnit: MOVEMENT_BY_UNIT };
}

/** Host translator boundary for the Player Mek's declaration. */
function translate(
  session: IGameSession,
  move: IMove,
  movementGrid: IHexGrid = grid(),
): IntentTranslationResult {
  return translateIntentToEvents(
    buildDeclareMovementIntent(HOST_PEER, {
      unitId: MEK_MOVER,
      from: ORIGIN,
      to: move.to,
      facing: Facing.South,
      movementType: move.movementType,
      mpUsed:
        move.movementType === MovementType.Jump ? 2 : move.path!.length - 1,
      heatGenerated: move.movementType === MovementType.Jump ? 3 : 1,
      ...(move.path ? { path: move.path } : {}),
    }),
    session,
    authority(movementGrid),
  );
}

/** Interactive authority boundary; returns the events the call appended. */
function apply(
  session: IGameSession,
  move: IMove,
  movementGrid: IHexGrid = grid(),
): readonly { readonly type: GameEventType; readonly payload: unknown }[] {
  const next = applyInteractiveSessionMovement({
    session,
    grid: movementGrid,
    movementByUnit: MOVEMENT_BY_UNIT,
    unitId: MEK_MOVER,
    to: move.to,
    facing: Facing.South,
    movementType: move.movementType,
    ...(move.path ? { path: move.path } : {}),
    diceRoller: () => {
      throw new Error('No dice may be rolled for these movements');
    },
  });
  return next.events.slice(session.events.length);
}

function declaredTo(
  events: readonly {
    readonly type: GameEventType;
    readonly payload: unknown;
  }[],
): IHexCoordinate | undefined {
  const declared = events.find(
    (event) => event.type === GameEventType.MovementDeclared,
  );
  return (declared?.payload as { to?: IHexCoordinate } | undefined)?.to;
}

function invalidCount(
  events: readonly { readonly type: GameEventType }[],
): number {
  return events.filter((event) => event.type === GameEventType.MovementInvalid)
    .length;
}

function expectAccepted(session: IGameSession, move: IMove, g?: IHexGrid) {
  const translated = translate(session, move, g);
  expect(translated).toMatchObject({ ok: true });
  const events = apply(session, move, g);
  expect(declaredTo(events)).toEqual(move.to);
  expect(invalidCount(events)).toBe(0);
}

function expectRejected(session: IGameSession, move: IMove, g?: IHexGrid) {
  const translated = translate(session, move, g);
  expect(translated).toMatchObject({
    ok: false,
    reason: 'unsupported-intent',
  });
  const events = apply(session, move, g);
  expect(declaredTo(events)).toBeUndefined();
  expect(invalidCount(events)).toBe(1);
  return translated;
}

function coldRecover(session: IGameSession): IGameSession {
  return hydrateGameSessionFromEvents(
    session.id,
    JSON.parse(JSON.stringify(session.events)),
  );
}

describe('units in one hex at the authoritative movement boundary', () => {
  describe('friendly mixed-type vehicle', () => {
    const v4FriendlyAtS1 = () =>
      movementSession({ v4: true, placements: { [FRIENDLY_TANK]: S1 } });

    it('lets a v4 Mek walk through a friendly vehicle to an empty hex', () => {
      expectAccepted(v4FriendlyAtS1(), WALK_THROUGH_S1_TO_S2);
    });

    it('lets a v4 Mek end a walk or a jump on the friendly vehicle hex', () => {
      const session = v4FriendlyAtS1();
      expectAccepted(session, WALK_STOP_ON_S1);
      expectAccepted(session, JUMP_ONTO_S1);
    });

    it('repeats the v4 verdicts after cold recovery from JSON-copied events', () => {
      const recovered = coldRecover(v4FriendlyAtS1());
      expect(recovered.currentState.sequencedTurns).toBe(true);
      expect(getActivePhaseUnitId(recovered)).toBe(MEK_MOVER);
      expect(recovered.currentState.units[FRIENDLY_TANK].position).toEqual(S1);
      expectAccepted(recovered, WALK_THROUGH_S1_TO_S2);
      expectAccepted(recovered, WALK_STOP_ON_S1);
      expectAccepted(recovered, JUMP_ONTO_S1);
    });

    it('keeps v3 mixed-type stacking with a friendly vehicle', () => {
      const v3 = movementSession({
        v4: false,
        placements: { [FRIENDLY_TANK]: S1 },
      });
      expectAccepted(v3, WALK_THROUGH_S1_TO_S2);
      expectAccepted(v3, WALK_STOP_ON_S1);
      expectAccepted(v3, JUMP_ONTO_S1);
      const recovered = coldRecover(v3);
      expect(recovered.currentState.sequencedTurns).toBeUndefined();
      expectAccepted(recovered, WALK_STOP_ON_S1);
      expectAccepted(recovered, JUMP_ONTO_S1);
    });
  });

  describe('enemy mixed-type vehicle', () => {
    const v4EnemyAtS1 = () =>
      movementSession({ v4: true, placements: { [ENEMY_TANK]: S1 } });

    it('stops a walk on the enemy hex, but not beyond it', () => {
      const session = v4EnemyAtS1();
      expectRejected(session, WALK_THROUGH_S1_TO_S2);
      expectAccepted(session, WALK_STOP_ON_S1);
      expectAccepted(session, JUMP_ONTO_S1);
    });

    it('lets a jump clear the enemy vehicle to the empty hex beyond', () => {
      expectAccepted(v4EnemyAtS1(), JUMP_OVER_S1_TO_S2);
    });

    it('repeats the enemy verdicts after cold recovery', () => {
      const recovered = coldRecover(v4EnemyAtS1());
      expectRejected(recovered, WALK_THROUGH_S1_TO_S2);
      expectAccepted(recovered, WALK_STOP_ON_S1);
      expectAccepted(recovered, JUMP_OVER_S1_TO_S2);
    });
  });

  it("refuses to walk through or end on an enemy 'Mech, before and after cold recovery", () => {
    const session = movementSession({
      v4: true,
      placements: { [ENEMY_MEK]: S1 },
    });
    for (const played of [session, coldRecover(session)]) {
      expectRejected(played, WALK_THROUGH_S1_TO_S2);
      expectRejected(played, WALK_STOP_ON_S1);
      expectRejected(played, JUMP_ONTO_S1);
      expectAccepted(played, JUMP_OVER_S1_TO_S2);
    }
  });

  describe('enemy hidden by fog of war', () => {
    // A level-3 hill at S1 blocks line of sight from ORIGIN to S2.
    const hillGrid = grid([[S1, 3]]);
    // Park the second observer behind the same ridge. Sight is shared by the force.
    const friendlyBehindHill = { [FRIENDLY_TANK]: { q: 0, r: -6 } };

    it("refuses a jump onto an unseen enemy 'Mech with the generic detail only", () => {
      const hidden = movementSession({
        v4: true,
        fogOfWar: true,
        placements: { ...friendlyBehindHill, [ENEMY_MEK]: S2 },
      });
      expect(
        canPlayerSeeUnit(
          HOST_PEER,
          ENEMY_MEK,
          buildSessionVisibilityState(hidden, hillGrid),
        ),
      ).toBe(false);
      expect(
        canPlayerSeeUnit(
          HOST_PEER,
          ENEMY_MEK,
          buildSessionVisibilityState(hidden, grid()),
        ),
      ).toBe(true);
      const result = expectRejected(hidden, JUMP_ONTO_S2, hillGrid);
      expect(result).toEqual({
        ok: false,
        reason: 'unsupported-intent',
        detail: 'Movement is not legal',
      });
      const detail = result.ok ? '' : (result.detail ?? '');
      expect(detail.toLowerCase()).not.toContain('occup');
      expect(detail).not.toContain(ENEMY_MEK);

      // The same jump onto the empty hex is accepted, so only the hidden
      // unit separates the two results.
      const empty = movementSession({
        v4: true,
        fogOfWar: true,
        placements: friendlyBehindHill,
      });
      expectAccepted(empty, JUMP_ONTO_S2, hillGrid);

      const recovered = coldRecover(hidden);
      expect(translate(recovered, JUMP_ONTO_S2, hillGrid)).toEqual(result);
    });
  });
});

describe('direct movement declarations on an alternating board', () => {
  it.each([MovementType.Walk, MovementType.Jump, MovementType.Stationary])(
    "refuses another 'Mech's hex even when the caller supplies %s",
    (type) => {
      const session = movementSession({
        v4: true,
        placements: { [ENEMY_MEK]: S1 },
      });
      const before = JSON.stringify(session);
      expect(() =>
        declareMovement(
          session,
          MEK_MOVER,
          ORIGIN,
          S1,
          Facing.South,
          type,
          1,
          1,
          [ORIGIN, S1],
        ),
      ).toThrow(/occupied/i);
      expect(JSON.stringify(session)).toBe(before);
    },
  );
  it('checks a supplied through-route for enemy ground transit while allowing a jump', () => {
    const session = movementSession({
      v4: true,
      placements: { [ENEMY_TANK]: S1 },
    });
    const declare = (type: MovementType) =>
      declareMovement(
        session,
        MEK_MOVER,
        ORIGIN,
        S2,
        Facing.South,
        type,
        2,
        1,
        [ORIGIN, S1, S2],
      );
    expect(
      declare(MovementType.Jump).currentState.units[MEK_MOVER].position,
    ).toEqual(S2);
    expect(() => declare(MovementType.Walk)).toThrow(/occupied/i);
  });
  it('permits friendly transit and a return onto a start shared with a vehicle', () => {
    const session = movementSession({
      v4: true,
      placements: { [FRIENDLY_TANK]: S1 },
    });
    const next = declareMovement(
      session,
      MEK_MOVER,
      ORIGIN,
      S2,
      Facing.South,
      MovementType.Walk,
      2,
      1,
      [ORIGIN, S1, S2],
    );
    expect(next.currentState.units[MEK_MOVER].position).toEqual(S2);
    // Existing shared position, independent of how the units got there.
    const shared = hydrateGameSessionFromEvents(
      session.id,
      session.events.map((event) => {
        if (event.type !== GameEventType.MovementDeclared) return event;
        const payload = event.payload as IMovementDeclaredPayload;
        return payload.unitId === FRIENDLY_TANK
          ? { ...event, payload: { ...payload, to: ORIGIN, path: [ORIGIN] } }
          : event;
      }),
    );
    expect(shared.currentState.units[FRIENDLY_TANK].position).toEqual(ORIGIN);
    const turn = (path: readonly IHexCoordinate[]) =>
      declareMovement(
        shared,
        MEK_MOVER,
        ORIGIN,
        ORIGIN,
        Facing.North,
        MovementType.Walk,
        5,
        1,
        path,
      );
    expect(turn([ORIGIN]).currentState.units[MEK_MOVER].facing).toEqual(
      Facing.North,
    );
    expect(
      turn([ORIGIN, S1, ORIGIN]).currentState.units[MEK_MOVER].position,
    ).toEqual(ORIGIN);
  });
});
