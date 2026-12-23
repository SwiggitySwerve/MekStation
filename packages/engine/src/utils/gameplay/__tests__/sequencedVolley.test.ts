import {
  Facing,
  GameEventType as Event,
  GamePhase as Phase,
  GameSide as Side,
  MovementType,
  RangeBracket,
  WeaponCategory,
  type IGameEvent,
  type IGameUnit,
  type IGameSession,
  type IPilotHitPayload,
  type IWeaponAttack,
} from '@/types/gameplay';
/**
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 */
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';

import { createPilotHitEvent, createUnitEjectedEvent } from '../gameEvents';
import {
  getActivePhaseUnitId,
  getPhaseActivationOrder,
} from '../gameSessionActivation';
import {
  resolveAttack,
  resolveAllAttacks,
} from '../gameSessionAttackResolution';
import {
  advancePhase,
  appendEvent,
  canAdvancePhase,
  createGameSession,
  hydrateGameSessionFromEvents,
  rollInitiative,
  startGame,
  declareMovement,
  lockMovement,
  declareAttack,
  lockAttack,
  canActInPhysicalAttack,
} from '../gameSessionCore';
import { declarePhysicalAttack } from '../gameSessionPhysical';
import { createDiceRoll } from '../hitLocation';
import { chooseFirstMover } from '../turnSequence';

const SHOOTERS = ['p', 'o'];
function finishMovement(adjacent: boolean) {
  const ids = adjacent ? [...SHOOTERS, 'p2', 'o2'] : SHOOTERS;
  const units: IGameUnit[] = ids.map((id) =>
    turnUnit(id, {
      gunnery: 1,
      ammoConstruction: [
        {
          binId: id + '-bin',
          weaponType: 'AC/20',
          location: 'right_torso',
          maxRounds: 1,
          damagePerRound: 20,
          isExplosive: true,
        },
      ],
    }),
  );
  const config = {
    mapRadius: 8,
    turnLimit: 10,
    optionalRules: [],
    victoryConditions: ['elimination'],
    seed: 12,
  };
  const session = startGame(
    createGameSession(config, units, { id: 'volley', sequencedTurns: true }),
    Side.Player,
  );
  const rolled = rollInitiative(session, undefined, () => 4);
  let s = advancePhase(chooseFirstMover(rolled, Side.Player, Side.Player));
  // Adjacent: p/o meet at distance 1; p2/o2 are an adjacent pair 3 hexes away.
  const adjacentTo: Record<string, { q: number; r: number }> = {
    p: { q: 0, r: 0 },
    o: { q: 0, r: -1 },
    p2: { q: 3, r: -1 },
    o2: { q: 3, r: -2 },
  };
  for (let id = getActivePhaseUnitId(s); id; id = getActivePhaseUnitId(s)) {
    const unit = s.currentState.units[id];
    s = declareMovement(
      s,
      id,
      unit.position,
      adjacent ? adjacentTo[id] : { q: 0, r: id === 'p' ? 1 : -1 },
      id[0] === 'p' ? Facing.North : Facing.South,
      MovementType.Walk,
      adjacent ? 3 : 1,
      1,
    );
    s = lockMovement(s, id);
  }
  return s;
}
function prepare(adjacent = false) {
  return advancePhase(finishMovement(adjacent));
}
function fire(s: IGameSession, id: string, range = 2) {
  const w: IWeaponAttack = {
    weaponId: 'ac-' + id,
    weaponName: 'AC/20',
    damage: 20,
    heat: 7,
    category: WeaponCategory.BALLISTIC,
    minRange: 0,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    isCluster: false,
  };
  return lockAttack(
    declareAttack(
      s,
      id,
      id === 'p' ? 'o' : 'p',
      [w],
      range,
      RangeBracket.Short,
    ),
    id,
  );
}

it('keeps a declaration inert while the other side has a shot to declare', () => {
  const s = fire(prepare(), 'p');
  const shot = s.events.find((e) => e.type === Event.AttackDeclared)!;
  expect(shot).toBeDefined();
  const dice = jest.fn(() => createDiceRoll(6, 6));
  expect(resolveAllAttacks(s, dice)).toBe(s);
  expect(resolveAttack(s, shot, dice)).toBe(s);
  expect(dice).not.toHaveBeenCalled();
  expect(s.currentState.units.p.ammoState?.['p-bin'].remainingRounds).toBe(1);
});
it.each(['lock', 'eject'])(
  'keeps the volley closed after a pilot wakes, including on recovery (last actor chooses %s)',
  (choice) => {
    const moved = finishMovement(true);
    const injured = appendEvent(
      moved,
      createPilotHitEvent({
        gameId: moved.id,
        turn: moved.currentState.turn,
        phase: Phase.Movement,
        sequence: moved.events.length,
        unitId: 'o',
        wounds: 1,
        totalWounds: 1,
        source: 'fall',
        consciousnessCheckRequired: true,
        consciousnessCheckPassed: false,
      }),
    );
    const shooting = advancePhase(injured);
    const order = ['p', 'o2', 'p2'];
    expect(getPhaseActivationOrder(shooting)).toEqual(order);
    const laser: IWeaponAttack = {
      weaponId: 'laser',
      weaponName: 'Medium Laser',
      damage: 5,
      heat: 3,
      category: WeaponCategory.ENERGY,
      minRange: 0,
      shortRange: 3,
      mediumRange: 6,
      longRange: 9,
      isCluster: false,
    };
    const declared = declareAttack(
      shooting,
      'p',
      'o',
      [laser],
      1,
      RangeBracket.Short,
    );
    const pending = lockAttack(lockAttack(declared, 'p'), 'o2');
    expect(canAdvancePhase(pending)).toBe(false);
    const locked =
      choice === 'lock'
        ? lockAttack(pending, 'p2')
        : appendEvent(
            pending,
            createUnitEjectedEvent(
              pending.id,
              pending.events.length,
              pending.currentState.turn,
              Phase.WeaponAttack,
              'p2',
              'player_declared',
            ),
          );
    expect(
      locked.events.some((event) => event.type === Event.AttacksRevealed),
    ).toBe(choice === 'lock');
    const committedOrder = choice === 'lock' ? order : ['p', 'o2'];
    expect(locked.currentState.units.o.pilotConscious).toBe(false);
    expect(canAdvancePhase(locked)).toBe(true);

    const fired = resolveAllAttacks(locked, () => createDiceRoll(6, 6));
    expect(fired.currentState.units.o).toMatchObject({
      pilotConscious: false,
      pilotWounds: 2,
      destroyed: false,
    });
    const saved: IGameEvent[] = JSON.parse(JSON.stringify(fired.events));
    const recovered = hydrateGameSessionFromEvents(fired.id, saved);
    expect(recovered.currentState).toEqual(fired.currentState);
    // Battles recorded before 2026-12-23 let the hit itself wake the pilot.
    const woken = hydrateGameSessionFromEvents(
      fired.id,
      saved.map((event) =>
        event.type === Event.PilotHit && event.phase === Phase.WeaponAttack
          ? {
              ...event,
              payload: {
                ...event.payload,
                consciousnessCheckRequired: true,
                consciousnessCheckPassed: true,
              } as IPilotHitPayload,
            }
          : event,
      ),
    );
    expect(woken.currentState.units.o.pilotConscious).toBe(true);
    for (const session of [fired, recovered, woken]) {
      expect(getPhaseActivationOrder(session)).toEqual(committedOrder);
      expect(getActivePhaseUnitId(session)).toBeNull();
      expect(canAdvancePhase(session)).toBe(true);
      expect(() => lockAttack(session, 'o')).toThrow('Only the active unit');
      const melee = advancePhase(session);
      expect(melee.currentState.phase).toBe(Phase.PhysicalAttack);
      expect(getPhaseActivationOrder(melee).includes('o')).toBe(
        session === woken,
      );
    }
  },
);

it('reserves both final rounds at lock and honors both lethal return shots in a single volley', () => {
  const s = fire(fire(prepare(), 'p'), 'o');
  expect(s.events.filter((e) => e.type === Event.AttackDeclared)).toHaveLength(
    2,
  );
  expect(
    s.events.some(
      (e) => e.type === Event.DamageApplied || e.type === Event.UnitDestroyed,
    ),
  ).toBe(false);
  const after = resolveAllAttacks(s, () => createDiceRoll(6, 6));
  const shots = after.events.filter((e) => e.type === Event.AttackResolved);
  const ammo = after.events.filter((e) => e.type === Event.AmmoConsumed);
  expect(shots).toHaveLength(2);
  expect(ammo).toHaveLength(2);
  expect(ammo[1].sequence).toBeLessThan(shots[0].sequence);
  expect(shots.map((e) => e.payload)).toEqual([
    expect.objectContaining({ hit: true, location: 'head' }),
    expect.objectContaining({ hit: true, location: 'head' }),
  ]);
  expect(after.currentState.units.p.destroyed).toBe(true);
  expect(after.currentState.units.o.destroyed).toBe(true);
  for (let n = s.events.length; n <= after.events.length; n++) {
    const prefix = after.events.slice(0, n);
    const restored = hydrateGameSessionFromEvents(
      s.id,
      JSON.parse(JSON.stringify(prefix)),
    );
    expect(restored.currentState).toEqual(
      hydrateGameSessionFromEvents(s.id, prefix).currentState,
    );
  }
  const loaded = hydrateGameSessionFromEvents(
    s.id,
    JSON.parse(JSON.stringify(after.events)),
  );
  expect(loaded.currentState).toEqual(after.currentState);
  const dice = jest.fn(() => createDiceRoll(1, 1));
  expect(resolveAllAttacks(loaded, dice)).toBe(loaded);
  expect(dice).not.toHaveBeenCalled();
});
it('removes adjacent units killed in the shooting volley from later melee while a surviving adjacent pair keeps its window', () => {
  let s = prepare(true);
  expect(s.currentState.phase).toBe(Phase.WeaponAttack);
  expect(s.currentState.units.p.position).toEqual({ q: 0, r: 0 });
  expect(s.currentState.units.o.position).toEqual({ q: 0, r: -1 });
  for (let id = getActivePhaseUnitId(s); id; id = getActivePhaseUnitId(s)) {
    s = SHOOTERS.includes(id) ? fire(s, id, 1) : lockAttack(s, id);
  }
  expect(s.events.filter((e) => e.type === Event.AttackDeclared)).toHaveLength(
    2,
  );
  const after = resolveAllAttacks(s, () => createDiceRoll(6, 6));
  expect(
    after.events
      .filter((e) => e.type === Event.UnitDestroyed)
      .map((e) => (e.payload as { unitId: string }).unitId)
      .sort(),
  ).toEqual(['o', 'p']);
  expect(after.currentState.units.p2.destroyed).toBe(false);
  expect(after.currentState.units.o2.destroyed).toBe(false);

  const melee = advancePhase(after);
  expect(melee.currentState.phase).toBe(Phase.PhysicalAttack);
  const ctx = {
    attackerTonnage: 50,
    pilotingSkill: 5,
    targetMovementComplete: true,
    hexesMoved: 3,
  };
  for (const [a, t] of [
    ['p', 'o'],
    ['o', 'p'],
    ['p', 'o2'],
  ]) {
    expect(canActInPhysicalAttack(melee, a)).toBe(false);
    expect(declarePhysicalAttack(melee, a, t, 'punch', ctx)).toBe(melee);
  }
  const loaded = hydrateGameSessionFromEvents(
    melee.id,
    JSON.parse(JSON.stringify(melee.events)),
  );
  expect(loaded.currentState).toEqual(melee.currentState);
  for (const session of [melee, loaded]) {
    expect(getPhaseActivationOrder(session)).toEqual(['p2', 'o2']);
    expect(getActivePhaseUnitId(session)).toBe('p2');
    expect(canActInPhysicalAttack(session, 'p2')).toBe(true);
    const punched = declarePhysicalAttack(session, 'p2', 'o2', 'punch', ctx);
    expect(punched.events.at(-1)).toEqual(
      expect.objectContaining({
        type: Event.PhysicalAttackDeclared,
        payload: expect.objectContaining({ attackerId: 'p2', targetId: 'o2' }),
      }),
    );
  }
});
it('resolves both allied shots on one target when the earlier shot is lethal, destroying it once', () => {
  const ids = ['p', 'p2', 'o'];
  const units: IGameUnit[] = ids.map((id) =>
    turnUnit(id, {
      gunnery: 1,
      ammoConstruction: [
        {
          binId: id + '-bin',
          weaponType: 'AC/20',
          location: 'right_torso',
          maxRounds: 1,
          damagePerRound: 20,
          isExplosive: true,
        },
      ],
    }),
  );
  const session = startGame(
    createGameSession(
      {
        mapRadius: 8,
        turnLimit: 10,
        optionalRules: [],
        victoryConditions: ['elimination'],
        seed: 12,
      },
      units,
      { id: 'focus-fire', sequencedTurns: true },
    ),
    Side.Player,
  );
  const rolled = rollInitiative(session, undefined, () => 4);
  let s = advancePhase(chooseFirstMover(rolled, Side.Player, Side.Player));
  // Both allies end two hexes from o.
  const dest: Record<string, { q: number; r: number }> = {
    p: { q: 0, r: 1 },
    p2: { q: 1, r: 0 },
    o: { q: 0, r: -1 },
  };
  for (let id = getActivePhaseUnitId(s); id; id = getActivePhaseUnitId(s)) {
    s = declareMovement(
      s,
      id,
      s.currentState.units[id].position,
      dest[id],
      id[0] === 'p' ? Facing.North : Facing.South,
      MovementType.Walk,
      1,
      1,
    );
    s = lockMovement(s, id);
  }
  s = advancePhase(s);
  expect(s.currentState.phase).toBe(Phase.WeaponAttack);

  const dice = () => createDiceRoll(6, 6);
  const isResult = (e: { type: Event }) =>
    e.type === Event.AttackResolved ||
    e.type === Event.DamageApplied ||
    e.type === Event.UnitDestroyed;
  let declared = 0;
  for (let id = getActivePhaseUnitId(s); id; id = getActivePhaseUnitId(s)) {
    if (id === 'o') {
      s = lockAttack(s, id);
      continue;
    }
    s = lockAttack(
      declareAttack(
        s,
        id,
        'o',
        [
          {
            weaponId: 'ac-' + id,
            weaponName: 'AC/20',
            damage: 20,
            heat: 7,
            category: WeaponCategory.BALLISTIC,
            minRange: 0,
            shortRange: 3,
            mediumRange: 6,
            longRange: 9,
            isCluster: false,
          },
        ],
        2,
        RangeBracket.Short,
      ),
      id,
    );
    declared++;
    // No shot resolves until every unit has locked.
    if (getActivePhaseUnitId(s)) {
      const spy = jest.fn(dice);
      expect(resolveAllAttacks(s, spy)).toBe(s);
      expect(spy).not.toHaveBeenCalled();
    }
  }
  expect(declared).toBe(2);
  const declarations = s.events.filter((e) => e.type === Event.AttackDeclared);
  expect(
    declarations.map((e) => {
      const { attackerId, targetId } = e.payload as {
        attackerId: string;
        targetId: string;
      };
      return [attackerId, targetId];
    }),
  ).toEqual(
    expect.arrayContaining([
      ['p', 'o'],
      ['p2', 'o'],
    ]),
  );
  expect(declarations).toHaveLength(2);
  expect(s.events.some(isResult)).toBe(false);
  expect(s.currentState.units.o.destroyed).toBeFalsy();

  const after = resolveAllAttacks(s, dice);
  const added = after.events.slice(s.events.length);
  const shots = added.filter((e) => e.type === Event.AttackResolved);
  const ammo = added.filter((e) => e.type === Event.AmmoConsumed);
  expect(
    shots.map((e) => (e.payload as { attackerId: string }).attackerId).sort(),
  ).toEqual(['p', 'p2']);
  expect(
    ammo.map((e) => (e.payload as { unitId: string }).unitId).sort(),
  ).toEqual(['p', 'p2']);
  expect(Math.max(...ammo.map((e) => e.sequence))).toBeLessThan(
    Math.min(...shots.map((e) => e.sequence)),
  );
  expect(
    added.some(
      (e) =>
        e.type === Event.DamageApplied &&
        (e.payload as { unitId: string }).unitId === 'o',
    ),
  ).toBe(true);
  expect(
    after.events
      .filter((e) => e.type === Event.UnitDestroyed)
      .map((e) => (e.payload as { unitId: string }).unitId),
  ).toEqual(['o']);
  for (const id of ['p', 'p2']) {
    expect(after.currentState.units[id].destroyed).toBeFalsy();
    expect(
      after.currentState.units[id].ammoState?.[id + '-bin'].remainingRounds,
    ).toBe(0);
  }
  expect(after.currentState.units.o.destroyed).toBe(true);

  for (let n = s.events.length; n <= after.events.length; n++) {
    const prefix = after.events.slice(0, n);
    expect(
      hydrateGameSessionFromEvents(s.id, JSON.parse(JSON.stringify(prefix)))
        .currentState,
    ).toEqual(hydrateGameSessionFromEvents(s.id, prefix).currentState);
  }
  const loaded = hydrateGameSessionFromEvents(
    s.id,
    JSON.parse(JSON.stringify(after.events)),
  );
  expect(loaded.currentState).toEqual(after.currentState);
  const again = jest.fn(dice);
  expect(resolveAllAttacks(loaded, again)).toBe(loaded);
  expect(again).not.toHaveBeenCalled();
});
