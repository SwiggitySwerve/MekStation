/**
 * Attack groups must agree for the commit, individual rolls and a retry.
 * MegaMek 48fcb2f64, Compute.java:2648-2655,2674-2699,2721-2785,
 * ComputeArc.java:162-186 and Mek.java:2695-2700. The composer designates
 * the first assignment as primary (secondary-target-tracking, tactical-attack-intent).
 */
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IGameSession,
  IHexCoordinate,
} from '@/types/gameplay';

import {
  Facing,
  FiringArc,
  GameEventType,
  GameSide,
  LockState,
  RangeBracket,
} from '@/types/gameplay';
import {
  createCriticalHitResolvedEvent,
  createShutdownCheckEvent,
} from '@/utils/gameplay/gameEvents';
import {
  appendEvent,
  declareAttack,
  isOwnedGameSession,
  torsoTwist,
} from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import { declareAuthoritativeAIAttack } from '../aiAttackDeclaration';
import {
  applyInteractiveSessionAttack,
  applyInteractiveSessionVolley,
} from '../InteractiveSession.actions';
import {
  buildWeaponAttackSession,
  makeGrid,
  makeMediumLaser,
  makeStandardCombatSession,
  newEvents,
} from './attackSessionFixtures';

const weapons = [
  makeMediumLaser('ml-1'),
  makeMediumLaser('ml-2'),
  makeMediumLaser('ml-3'),
];
const weaponsByUnit = new Map<string, readonly IWeapon[]>([['p1', weapons]]);
const groups = [
  { targetId: 'e1', weaponIds: ['ml-1'], modesByWeaponId: {} },
  { targetId: 'e2', weaponIds: ['ml-2', 'ml-3'], modesByWeaponId: {} },
];
function sessionAt(targetPosition: IHexCoordinate): IGameSession {
  return buildWeaponAttackSession({
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
        facing: Facing.North,
      },
      {
        id: 'e1',
        side: GameSide.Opponent,
        position: { q: 0, r: -2 },
        facing: Facing.South,
      },
      {
        id: 'e2',
        side: GameSide.Opponent,
        position: targetPosition,
        facing: Facing.South,
      },
    ],
  });
}
function declared(session: IGameSession): IAttackDeclaredPayload[] {
  return session.events
    .filter((e) => e.type === GameEventType.AttackDeclared)
    .map((e) => e.payload as IAttackDeclaredPayload);
}
function raw(session: IGameSession, ids: string[], target = 'e1') {
  const attacks = buildWeaponAttacks(ids, weapons, 'p1');
  return declareAttack(session, 'p1', target, attacks, 2, RangeBracket.Short);
}
function expectOwned(session: IGameSession) {
  expect(isOwnedGameSession(session)).toBe(true);
  expect(deriveState(session.id, session.events)).toEqual(session.currentState);
}

describe('split-fire declarations', () => {
  it.each([
    { location: 'front', position: { q: 1, r: -2 }, penalty: 1 },
    { location: 'side', position: { q: 2, r: -1 }, penalty: 2 },
    { location: 'rear', position: { q: 0, r: 2 }, penalty: 2 },
  ])(
    'applies the $location penalty once to every secondary roll with and without projection',
    ({ position, penalty }) => {
      const session = sessionAt(position);
      for (const grid of [makeGrid(5), undefined]) {
        const committed = applyInteractiveSessionVolley(
          { session, attackerId: 'p1', weaponsByUnit, grid },
          groups,
        );
        const shots = declared(committed);
        expect(shots.map((s) => s.targetId)).toEqual(['e1', 'e2']);
        expect(shots[0].toHitNumber).toBe(4);
        expect(
          shots[1].modifiers
            .filter((m) => m.name === 'Secondary Target')
            .map((m) => m.value),
        ).toEqual([penalty]);
        expect(shots[1].toHitNumber).toBe(4 + penalty);
        expect(
          shots[1].weaponAttacks?.map(
            (w) => w.toHitNumber ?? shots[1].toHitNumber,
          ),
        ).toEqual([4 + penalty, 4 + penalty]);
        expectOwned(committed);
      }
    },
  );
  it('charges the declared secondary with the torso arc after twisting', () => {
    const session = torsoTwist(
      sessionAt({ q: 2, r: -1 }),
      'p1',
      Facing.Northeast,
    );
    expect(session.currentState.units.p1.secondaryFacing).toBe(
      Facing.Northeast,
    );
    const result = applyInteractiveSessionVolley(
      { session, attackerId: 'p1', weaponsByUnit, grid: makeGrid(5) },
      groups,
    );
    expect(declared(result).map((s) => s.toHitNumber)).toEqual([4, 5]);
  });
  it('a later group failure leaves only the rejection and accepts a corrected retry', () => {
    const session = makeStandardCombatSession();
    const base = {
      session,
      attackerId: 'p1',
      weaponsByUnit,
      grid: makeGrid(5),
    };
    const result = applyInteractiveSessionVolley(base, [
      groups[0],
      { ...groups[1], targetId: 'missing' },
    ]);
    expect(newEvents(session, result).map((e) => e.type)).toEqual([
      GameEventType.AttackInvalid,
    ]);
    expect(result.events.at(-1)).toMatchObject({
      sequence: session.events.length,
      payload: { targetId: 'missing', reason: 'InvalidTarget' },
    });
    expect(result.currentState.units.p1.lockState).not.toBe(LockState.Locked);
    expectOwned(result);
    const retried = applyInteractiveSessionVolley(
      { ...base, session: result },
      groups,
    );
    expect(declared(retried).map((s) => s.weapons)).toEqual([
      ['ml-1'],
      ['ml-2', 'ml-3'],
    ]);
    expect(
      retried.events.filter((e) => e.type === GameEventType.AttackLocked),
    ).toHaveLength(1);
    expectOwned(retried);
  });
  it('preserves the selected primary for live players when it is outside the front arc', () => {
    const session = sessionAt({ q: 0, r: 2 });
    const result = applyInteractiveSessionVolley(
      { session, attackerId: 'p1', weaponsByUnit },
      [groups[1], groups[0]],
    );
    expect(declared(result).map((s) => [s.targetId, s.toHitNumber])).toEqual([
      ['e2', 4],
      ['e1', 5],
    ]);
  });
  it('selects the first front target for a bot even if a side weapon was enumerated first', () => {
    const session = sessionAt({ q: 2, r: -1 });
    const result = declareAuthoritativeAIAttack({
      session,
      attackerId: 'p1',
      weaponsByUnit,
      grid: makeGrid(5),
      attackEvent: {
        type: GameEventType.AttackDeclared,
        payload: {
          attackerId: 'p1',
          targetId: 'e1',
          weapons: ['ml-2', 'ml-1'],
          weaponTargets: { 'ml-2': 'e2' },
        },
      },
    });
    expect(declared(result).map((s) => [s.targetId, s.toHitNumber])).toEqual([
      ['e1', 4],
      ['e2', 6],
    ]);
    expectOwned(result);
  });
  it('discards a whole invalid AI proposal and its temporary options', () => {
    const session = makeStandardCombatSession();
    const result = declareAuthoritativeAIAttack({
      session,
      attackerId: 'p1',
      weaponsByUnit,
      optionalRules: ['PLAYTEST_3'],
      attackEvent: {
        type: GameEventType.AttackDeclared,
        payload: {
          attackerId: 'p1',
          targetId: 'e1',
          weapons: ['ml-1', 'ml-2'],
          weaponTargets: { 'ml-2': 'missing' },
        },
      },
    });
    expect(result).toBe(session);
  });
});

describe('mount and attacker checks at real boundaries', () => {
  it.each([
    { position: { q: 2, r: -1 }, expected: 'torso' },
    { position: { q: -2, r: 0 }, expected: 'leg' },
  ])(
    'respects distinct torso and leg arcs when committing a mixed selection ($expected)',
    ({ position, expected }) => {
      const session = torsoTwist(sessionAt(position), 'p1', Facing.Northeast);
      const mounts = [
        makeMediumLaser('leg', {
          location: 'left_leg',
          mountingArc: FiringArc.Front,
        }),
        makeMediumLaser('torso', {
          location: 'center_torso',
          mountingArc: FiringArc.Front,
        }),
      ];
      const result = applyInteractiveSessionAttack({
        session,
        attackerId: 'p1',
        targetId: 'e2',
        weaponIds: ['leg', 'torso'],
        weaponsByUnit: new Map([['p1', mounts]]),
        grid: makeGrid(5),
      });
      expect(declared(result).map((s) => s.weapons)).toEqual([[expected]]);
      expect(declared(result)[0].weaponAttacks).toMatchObject([
        { weaponId: expected, toHitNumber: 4 },
      ]);
    },
  );
  it('rejects two occurrences in one raw call and reuse across calls, but permits the same model twice on distinct mounts', () => {
    const session = makeStandardCombatSession();
    const [first] = buildWeaponAttacks(['ml-1'], weapons);
    const dup = declareAttack(
      session,
      'p1',
      'e1',
      [first, first],
      2,
      RangeBracket.Short,
    );
    expect(dup.events.at(-1)).toMatchObject({
      type: GameEventType.AttackInvalid,
      payload: { weaponId: 'ml-1' },
    });
    const a = raw(session, ['ml-1']);
    const reused = raw(a, ['ml-1'], 'e2');
    expect(declared(reused)).toHaveLength(1);
    expect(reused.events.at(-1)).toMatchObject({
      type: GameEventType.AttackInvalid,
      payload: { weaponId: 'ml-1' },
    });
    const two = raw(a, ['ml-2'], 'e2');
    expect(declared(two).map((s) => s.toHitNumber)).toEqual([4, 5]);
    expect(
      declared(raw(two, ['ml-3'], 'e1')).map((s) => s.toHitNumber),
    ).toEqual([4, 5, 4]);
  });
  it('does not reuse a previous turn’s declarations for duplicate or secondary checks', () => {
    const session = makeStandardCombatSession((s) => raw(s, ['ml-1']));
    const next = raw(session, ['ml-1'], 'e2');
    expect(declared(next).at(-1)).toMatchObject({
      targetId: 'e2',
      toHitNumber: 4,
    });
  });
  it('refuses a shut-down attacker at the raw declaration API', () => {
    const s = makeStandardCombatSession();
    const session = appendEvent(
      s,
      createShutdownCheckEvent({
        gameId: s.id,
        sequence: s.events.length,
        turn: s.currentState.turn,
        phase: s.currentState.phase,
        unitId: 'p1',
        heatLevel: 22,
        targetNumber: 8,
        roll: 4,
        shutdownOccurred: true,
      }),
    );
    expect(raw(session, ['ml-1']).events.at(-1)).toMatchObject({
      type: GameEventType.AttackInvalid,
      payload: { reason: 'InvalidTarget', weaponId: 'ml-1' },
    });
  });
  it('rejects an invalid raw batch without manufacturing a partial shot', () => {
    const s = makeStandardCombatSession();
    const session = appendEvent(
      s,
      createCriticalHitResolvedEvent({
        gameId: s.id,
        sequence: s.events.length,
        turn: s.currentState.turn,
        phase: s.currentState.phase,
        unitId: 'p1',
        location: 'right_arm',
        slotIndex: 0,
        componentType: 'weapon',
        componentName: 'Medium Laser',
        effect: 'Weapon destroyed',
        destroyed: true,
        weaponId: 'ml-1',
      }),
    );
    const failed = raw(session, ['ml-2', 'ml-1']);
    expect(failed.events.at(-1)).toMatchObject({
      type: GameEventType.AttackInvalid,
      payload: { reason: 'WeaponDestroyed', weaponId: 'ml-1' },
    });
    expect(declared(failed)).toHaveLength(0);
    expect(declared(raw(failed, ['ml-2']))).toHaveLength(1);
  });
});
