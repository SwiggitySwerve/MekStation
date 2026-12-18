import {
  Facing,
  GameEventType as Event,
  GamePhase as Phase,
  GameSide as Side,
  LockState,
  MovementType as Move,
  RangeBracket,
  type IAttackInvalidPayload,
  type IAttackLockedPayload,
  type IGameCreatedPayload,
  type IGameSession,
  type IGameUnit,
  type IWeaponAttack,
} from '@/types/gameplay';
/**
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 */
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';

import {
  getActivePhaseUnitId,
  getPhaseActivationOrder,
} from '../gameSessionActivation';
import {
  advancePhase,
  createGameSession,
  declareAttack,
  hydrateGameSessionFromEvents,
  rollInitiative,
  startGame,
  declareMovement,
  lockMovement,
  lockAttack,
  lockPhysicalAttack,
  passPhaseActivation,
} from '../gameSessionCore';
import {
  declarePhysicalAttack,
  resolveAllPhysicalAttacks,
} from '../gameSessionPhysical';
import { physicalAttackDeclarationsForCurrentTurn } from '../gameSessionPhysicalResolution';
import { createHexGrid, placeUnit } from '../hexGrid';
import { createDiceRoll } from '../hitLocation';
import { chooseFirstMover } from '../turnSequence';

const ctx = {
  attackerTonnage: 50,
  pilotingSkill: 5,
  targetMovementComplete: true,
  hexesMoved: 3,
};
function cold(s: IGameSession) {
  const restored = hydrateGameSessionFromEvents(
    s.id,
    JSON.parse(JSON.stringify(s.events)),
  );
  expect(restored.currentState).toEqual(s.currentState);
  return restored;
}
function move(
  type: Move,
  spas: string[] = [],
  enemySpas: string[] = [],
  exposedHead = false,
  withReserve = false,
  abilities?: string[],
) {
  const units: IGameUnit[] = ['p', 'o'].map((id) =>
    turnUnit(id, {
      ...(exposedHead && id === 'o'
        ? { armorByLocation: { ...turnUnit(id).armorByLocation, head: 0 } }
        : {}),
      ...(id === 'p' && abilities
        ? { abilities }
        : { pilotSpas: id === 'p' ? spas : enemySpas }),
    }),
  );
  if (withReserve)
    units.push(turnUnit('p2', { pilotSpas: ['street_fighter'] }));
  const config = {
    mapRadius: 8,
    turnLimit: 10,
    optionalRules: [],
    victoryConditions: ['elimination'],
    seed: 12,
  };
  const session = startGame(
    createGameSession(config, units, { id: 'physical', sequencedTurns: true }),
    Side.Player,
  );
  const rolled = rollInitiative(session, undefined, () => 4);
  let s = advancePhase(chooseFirstMover(rolled, Side.Player, Side.Player));
  for (const { id } of units) {
    const actor = s.currentState.units[id];
    const to = { q: 0, r: id === 'p' ? 0 : id === 'o' ? -1 : -3 };
    s = declareMovement(
      s,
      id,
      actor.position,
      to,
      id === 'p' ? Facing.North : Facing.South,
      id === 'p' ? type : Move.Walk,
      3,
      1,
    );
    s = lockMovement(s, id);
  }
  return cold(advancePhase(s));
}
function fire(s: IGameSession) {
  expect(s.currentState.phase).toBe(Phase.WeaponAttack);
  return cold(advancePhase(lockAttack(lockAttack(s, 'p'), 'o')));
}
function decl(s: IGameSession, kind: string) {
  return declarePhysicalAttack(s, 'p', 'o', kind, ctx);
}
it('skips an empty early window and allows only ordinary adjacent melee after firing', () => {
  const s = fire(move(Move.Walk));
  expect(getPhaseActivationOrder(s)).toEqual(['p', 'o']);
  expect(decl(s, 'charge')).toBe(s);
  expect(decl(s, 'dfa')).toBe(s);
  expect(decl(s, 'punch').events.at(-1)?.type).toBe(
    Event.PhysicalAttackDeclared,
  );
});
it.each([
  [Move.Run, 'charge', 'dfa'],
  [Move.Jump, 'dfa', 'charge'],
] as const)(
  'allows %s to declare %s before shots and prevents a second melee',
  (moveType, kind, invalid) => {
    let s = move(moveType, ['melee_master']);
    expect(s.currentState.phase).toBe(Phase.PhysicalAttack);
    expect(getPhaseActivationOrder(s)).toEqual(['p']);
    expect(decl(s, invalid)).toBe(s);
    expect(
      declarePhysicalAttack(s, 'p', 'o', 'punch', {
        ...ctx,
        pilotAbilities: ['street_fighter'],
      }),
    ).toBe(s);
    s = decl(s, kind);
    expect(s.events.at(-1)?.type).toBe(Event.PhysicalAttackDeclared);
    expect(decl(s, kind)).toBe(s);
    s = lockPhysicalAttack(s, 'p');
    const next = fire(advancePhase(cold(s)));
    expect(getPhaseActivationOrder(next)).toEqual(['o']);
    expect(physicalAttackDeclarationsForCurrentTurn(next)).toHaveLength(0);
    expect(decl(next, 'punch')).toBe(next);
  },
);
it.each([true, false])(
  'an adjacent evading unit can only pass its existing melee slots (Street Fighter %s)',
  (early) => {
    let session = move(Move.Evade, early ? ['street_fighter'] : []);
    const passEvader = (window: IGameSession) => {
      expect(window.currentState.phase).toBe(Phase.PhysicalAttack);
      expect(window.currentState.units.p.isEvading).toBe(true);
      expect(getActivePhaseUnitId(window)).toBe('p');
      for (const kind of ['punch', 'kick', 'charge', 'dfa']) {
        expect(decl(window, kind)).toBe(window);
      }
      const passed = cold(passPhaseActivation(window, 'p'));
      expect(physicalAttackDeclarationsForCurrentTurn(passed)).toHaveLength(0);
      return passed;
    };
    if (early) session = cold(advancePhase(passEvader(session)));
    const ordinary = passEvader(fire(session));
    expect(getActivePhaseUnitId(ordinary)).toBe('o');
    const after = cold(advancePhase(passPhaseActivation(ordinary, 'o')));
    expect(after.currentState.phase).toBe(Phase.Heat);
    expect(
      after.events.some((e) => e.type === Event.PhysicalAttackResolved),
    ).toBe(false);
  },
);

it('refuses an evading shooter its weapons but lets it pass its single shooting slot', () => {
  const s = move(Move.Evade);
  const created = s.events[0].payload as IGameCreatedPayload;
  expect(created.replayFidelityVersion).toBe(4);
  expect(created.turnSequence).toBe('alternating');
  expect(s.currentState.phase).toBe(Phase.WeaponAttack);
  expect(s.currentState.units.p.isEvading).toBe(true);
  expect(getPhaseActivationOrder(s)).toEqual(['p', 'o']);
  expect(getActivePhaseUnitId(s)).toBe('p');

  const laser = {
    weaponId: 'medium-laser-1',
    weaponName: 'Medium Laser',
    damage: 5,
    heat: 3,
    minRange: 0,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
  } as unknown as IWeaponAttack;
  const shoot = (window: IGameSession) =>
    declareAttack(window, 'p', 'o', [laser], 1, RangeBracket.Short);
  const rejected = cold(shoot(s));
  const added = rejected.events.slice(s.events.length);
  expect(added.map((e) => e.type)).toEqual([Event.AttackInvalid]);
  expect(added[0].payload as IAttackInvalidPayload).toMatchObject({
    attackerId: 'p',
    targetId: 'o',
    weaponId: 'medium-laser-1',
    reason: 'AttackerEvading',
  });
  expect(rejected.currentState.units.p.lockState).toBe(
    s.currentState.units.p.lockState,
  );
  expect(getActivePhaseUnitId(rejected)).toBe('p');

  const passed = cold(passPhaseActivation(rejected, 'p'));
  expect(passed.currentState.units.p.lockState).toBe(LockState.Locked);
  expect(getActivePhaseUnitId(passed)).toBe('o');
  expect(() => passPhaseActivation(passed, 'p')).toThrow();
  expect(() => shoot(passed)).toThrow();

  const closed = cold(lockAttack(passed, 'o'));
  expect(getActivePhaseUnitId(closed)).toBeNull();
  expect(() => passPhaseActivation(closed, 'p')).toThrow();
  const pLocks = closed.events.filter(
    (e) =>
      e.type === Event.AttackLocked &&
      (e.payload as IAttackLockedPayload).unitId === 'p',
  );
  expect(pLocks).toHaveLength(1);
  expect(closed.events.some((e) => e.type === Event.AttackDeclared)).toBe(
    false,
  );
});

it('accepts the trusted abilities field projected from an assigned pilot after recovery', () => {
  const session = move(Move.Walk, [], [], false, false, ['street_fighter']);
  expect(session.currentState.units.p.pilotSpas ?? []).toHaveLength(0);
  expect(session.currentState.phase).toBe(Phase.PhysicalAttack);
  const command = decl(session, 'punch');
  expect(command.events.at(-1)?.type).toBe(Event.PhysicalAttackDeclared);
  expect(cold(command).currentState.units.p.abilities).toContain(
    'street_fighter',
  );
});
it('spends Street Fighter on declaration, leaves a pass available for later and resolves the early attack exactly once', () => {
  let s = move(
    Move.Walk,
    ['street_fighter', 'melee_master'],
    ['street_fighter'],
  );
  expect(s.currentState.phase).toBe(Phase.PhysicalAttack);
  expect(getPhaseActivationOrder(s)).toEqual(['p', 'o']);
  expect(decl(s, 'charge')).toBe(s);
  expect(decl(s, 'dfa')).toBe(s);
  s = decl(s, 'punch');
  expect(s.events.at(-1)?.type).toBe(Event.PhysicalAttackDeclared);
  s = cold(lockPhysicalAttack(lockPhysicalAttack(s, 'p'), 'o'));
  const contexts = new Map([
    ['p', ctx],
    ['o', ctx],
  ]);
  const roll = () => ({
    dice: [6, 6] as [number, number],
    total: 12,
    isSnakeEyes: false,
    isBoxcars: true,
  });
  s = resolveAllPhysicalAttacks(s, contexts, roll);
  expect(
    s.events.filter((e) => e.type === Event.PhysicalAttackResolved),
  ).toHaveLength(1);
  expect(s.events.find((e) => e.type === Event.DamageApplied)?.phase).toBe(
    Phase.PhysicalAttack,
  );
  expect(s.currentState.units.o.damageThisPhase).toBe(5);
  const late = fire(advancePhase(s));
  expect(getPhaseActivationOrder(late)).toEqual(['o']);
  expect(decl(late, 'kick')).toBe(late);
  expect(resolveAllPhysicalAttacks(late, contexts, roll)).toBe(late);
});

it('removes a unit taken down in the early window before it gets a shooting slot', () => {
  const s = lockPhysicalAttack(
    decl(move(Move.Walk, ['street_fighter'], [], true), 'punch'),
    'p',
  );
  const contexts = new Map([
    ['p', ctx],
    ['o', ctx],
  ]);
  const roll = () => ({
    dice: [6, 6] as [number, number],
    total: 12,
    isSnakeEyes: false,
    isBoxcars: true,
  });
  const after = resolveAllPhysicalAttacks(s, contexts, roll);
  expect(after.events.find((e) => e.type === Event.UnitDestroyed)?.phase).toBe(
    Phase.PhysicalAttack,
  );
  expect(cold(after).currentState.units.o.destroyed).toBe(true);
  expect(getPhaseActivationOrder(advancePhase(after))).toEqual(['p']);
});

describe('physical window closure', () => {
  const contexts = new Map([
    ['p', ctx],
    ['o', ctx],
  ]);
  function early() {
    return lockPhysicalAttack(
      decl(move(Move.Walk, ['street_fighter'], ['street_fighter']), 'punch'),
      'p',
    );
  }
  it('leaves damage and dice untouched until every early choice is locked', () => {
    const pending = early();
    const roll = jest.fn(() => createDiceRoll(6, 6));
    expect(getActivePhaseUnitId(pending)).toBe('o');
    expect(resolveAllPhysicalAttacks(pending, contexts, roll) === pending).toBe(
      true,
    );
    expect(roll).not.toHaveBeenCalled();
  });
  it('does not reroll an already resolved window after reloading or during shooting', () => {
    const after = cold(
      resolveAllPhysicalAttacks(
        lockPhysicalAttack(early(), 'o'),
        contexts,
        () => createDiceRoll(6, 6),
      ),
    );
    expect(
      after.events.filter((e) => e.type === Event.PhysicalAttackResolved),
    ).toHaveLength(1);
    const roll = jest.fn(() => createDiceRoll(6, 6));
    const shooting = advancePhase(after);
    expect(resolveAllPhysicalAttacks(after, contexts, roll) === after).toBe(
      true,
    );
    expect(
      resolveAllPhysicalAttacks(shooting, contexts, roll) === shooting,
    ).toBe(true);
    expect(roll).not.toHaveBeenCalled();
  });
  it('does not offer a new activation when displacement creates adjacency at resolution', () => {
    const s = lockPhysicalAttack(
      decl(move(Move.Run, [], [], false, true), 'charge'),
      'p',
    );
    expect(getPhaseActivationOrder(s)).toEqual(['p']);
    let grid = createHexGrid({ radius: 5 });
    for (const unit of Object.values(s.currentState.units))
      grid = placeUnit(grid, unit.position, unit.id);
    const after = cold(
      resolveAllPhysicalAttacks(s, contexts, () => createDiceRoll(6, 6), grid),
    );
    expect(after.currentState.units.o.position).toEqual({ q: 0, r: -2 });
    expect(getActivePhaseUnitId(after)).toBeNull();
    expect(advancePhase(after).currentState.phase).toBe(Phase.WeaponAttack);
  });
});

describe('unequal physical sides', () => {
  // Two adjacent Player units against one Opponent unit.
  function twoVersusOne(spas: string[]) {
    const units = ['p', 'o', 'p2'].map((id) =>
      turnUnit(id, { pilotSpas: spas }),
    );
    const to: Record<string, { q: number; r: number }> = {
      p: { q: 0, r: 0 },
      o: { q: 0, r: -1 },
      p2: { q: 1, r: -2 },
    };
    const config = {
      mapRadius: 8,
      turnLimit: 10,
      optionalRules: [],
      victoryConditions: ['elimination'],
      seed: 12,
    };
    const session = startGame(
      createGameSession(config, units, { id: 'uneven', sequencedTurns: true }),
      Side.Player,
    );
    const rolled = rollInitiative(session, undefined, () => 4);
    let s = advancePhase(chooseFirstMover(rolled, Side.Player, Side.Player));
    for (const { id } of units) {
      const facing = id === 'o' ? Facing.South : Facing.North;
      s = declareMovement(
        s,
        id,
        s.currentState.units[id].position,
        to[id],
        facing,
        Move.Walk,
        3,
        1,
      );
      s = lockMovement(s, id);
    }
    return cold(advancePhase(s));
  }
  function lockAllShots(s: IGameSession) {
    expect(s.currentState.phase).toBe(Phase.WeaponAttack);
    for (let id = getActivePhaseUnitId(s); id; id = getActivePhaseUnitId(s))
      s = lockAttack(s, id);
    return cold(advancePhase(s));
  }
  function punch(s: IGameSession, attacker: string, target: string) {
    const next = declarePhysicalAttack(s, attacker, target, 'punch', ctx);
    expect(next.events.at(-1)?.type).toBe(Event.PhysicalAttackDeclared);
    return next;
  }

  it('alternates the ordinary window and gives the surplus slot to the last unit', () => {
    let s = lockAllShots(twoVersusOne([]));
    expect(s.currentState.phase).toBe(Phase.PhysicalAttack);
    expect(getPhaseActivationOrder(s)).toEqual(['p', 'o', 'p2']);
    expect(getActivePhaseUnitId(s)).toBe('p');
    expect(() => passPhaseActivation(s, 'p2')).toThrow();
    s = cold(passPhaseActivation(s, 'p'));
    expect(getActivePhaseUnitId(s)).toBe('o');
    expect(declarePhysicalAttack(s, 'p2', 'o', 'punch', ctx)).toBe(s);
    s = cold(lockPhysicalAttack(punch(s, 'o', 'p2'), 'o'));
    expect(getPhaseActivationOrder(s)).toEqual(['p', 'o', 'p2']);
    expect(getActivePhaseUnitId(s)).toBe('p2');
    s = cold(lockPhysicalAttack(punch(s, 'p2', 'o'), 'p2'));
    expect(getActivePhaseUnitId(s)).toBeNull();
    expect(
      physicalAttackDeclarationsForCurrentTurn(s).map((e) => e.actorId),
    ).toEqual(['o', 'p2']);
  });

  it('alternates the early Street Fighter window, then keeps the early attacker out of the ordinary one', () => {
    let s = twoVersusOne(['street_fighter']);
    expect(s.currentState.phase).toBe(Phase.PhysicalAttack);
    expect(getPhaseActivationOrder(s)).toEqual(['p', 'o', 'p2']);
    s = cold(passPhaseActivation(s, 'p'));
    s = cold(passPhaseActivation(s, 'o'));
    expect(getActivePhaseUnitId(s)).toBe('p2');
    s = cold(lockPhysicalAttack(punch(s, 'p2', 'o'), 'p2'));
    expect(getActivePhaseUnitId(s)).toBeNull();
    const ordinary = lockAllShots(advancePhase(s));
    expect(getPhaseActivationOrder(ordinary)).toEqual(['p', 'o']);
    expect(declarePhysicalAttack(ordinary, 'p2', 'o', 'kick', ctx)).toBe(
      ordinary,
    );
  });
});
