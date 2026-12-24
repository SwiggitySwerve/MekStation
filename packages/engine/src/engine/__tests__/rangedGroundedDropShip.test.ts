/**
 * MegaMek 48fcb2f64a1b, LosEffects.java:1536-1548,1771-1810,
 * WeaponHandler.java:1607-1642,1668-1692 and SmallCraft.java:425-440,487-635.
 */
import type { IGameUnit } from '@/types/gameplay';

import { calculateCombatStats } from '@/lib/battle-session/GameOutcomeCalculator';
import { Facing, GameEventType, GameSide } from '@/types/gameplay';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { CALLED_SHOTS } from '@/utils/gameplay/calledShotsId';
import { roll2d6 } from '@/utils/gameplay/diceTypes';
import { resolveAttack } from '@/utils/gameplay/gameSession';
import {
  SAMPLE_AERO_INIT,
  SAMPLE_GROUNDED_DROPSHIP,
} from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { resolveNativeAttackHitEvents } from '@/utils/gameplay/nativeAttackHitEvents';
import { derivePostBattleReport } from '@/utils/gameplay/postBattleReport';
import { seedHexTerrainFromGrid } from '@/utils/gameplay/sessionTerrain';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import { declareAuthoritativeAIAttack } from '../aiAttackDeclaration';
import { applyInteractiveSessionAttack } from '../InteractiveSession.actions.attack';
import { deriveCommittedAttackProjection } from '../InteractiveSession.actions.attackProjection';
import {
  buildWeaponAttackSession,
  makeGrid,
  makeMediumLaser,
  newEvents,
} from './attackSessionFixtures';
import {
  declaration,
  forecast,
  plan,
  simulate,
  resolveRecoveredPhase,
  inputFor,
  resolveBoth,
  payloads,
  queue,
  expectRebuild,
} from './rangedAttackAgreementFixtures';

const origin = { q: 0, r: 0 };
const target = { q: 4, r: 0 };
const center = { q: 2, r: 1 };
/**
 * Five points pass the threshold of the ship's thin armor (Aero.java:1728): the
 * critical roll that follows comes to 2 and strikes nothing.
 */
const NO_CRITICAL = [1, 1];
const hill = makeGrid(
  8,
  [origin, target].map((coord) => ({ coord, elevation: 9 })),
);
const laser = makeMediumLaser('laser');
const grounded = SAMPLE_GROUNDED_DROPSHIP.aerospaceInit;

function battle(
  overrides: Partial<IGameUnit> = {},
  board = hill,
  at = center,
  to = target,
) {
  return buildWeaponAttackSession({
    setup: { hexTerrain: seedHexTerrainFromGrid(board) },
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: origin,
        facing: Facing.Southeast,
      },
      {
        id: 'e1',
        side: GameSide.Opponent,
        position: to,
        facing: Facing.Northwest,
      },
      {
        id: 'ds',
        side: GameSide.Player,
        position: at,
        facing: Facing.North,
        details: {
          ...SAMPLE_GROUNDED_DROPSHIP,
          ...overrides,
        },
      },
    ],
  });
}

describe('direct fire at a grounded DropShip', () => {
  function targetBattle(extra: Partial<IGameUnit> = {}) {
    return buildWeaponAttackSession({
      units: [
        {
          id: 'p1',
          side: GameSide.Player,
          position: origin,
          facing: Facing.Southeast,
        },
        {
          id: 'e1',
          side: GameSide.Opponent,
          position: center,
          facing: Facing.North,
          details: { ...SAMPLE_GROUNDED_DROPSHIP, ...extra },
        },
      ],
    });
  }

  it.each([
    [AerospaceMotionType.AERODYNE, [], 'LeftSide'],
    [AerospaceMotionType.SPHEROID, [6], 'Aft'],
  ] as const)(
    'uses the same ship chart for an explicitly targeted %s',
    (motionType, extra, location) => {
      const dice = [4, 5, 3, 4, ...extra, ...NO_CRITICAL];
      const { live, events, runner, die } = resolveBoth(
        targetBattle({ motionType }),
        dice,
      );
      for (const log of [events, runner.events]) {
        expect(payloads(log, GameEventType.AttackResolved)).toEqual([
          expect.objectContaining({ hit: true, location, targetId: 'e1' }),
        ]);
        expect(payloads(log, GameEventType.DamageApplied)).toEqual([
          expect.objectContaining({
            sourceUnitId: 'p1',
            unitId: 'e1',
            location,
            aerospaceEvents: [],
          }),
        ]);
      }
      expect(die).toHaveBeenCalledTimes(dice.length);
      expect(runner.d6Roller).toHaveBeenCalledTimes(dice.length);
      expectRebuild(live.events, live, 'e1');
    },
  );

  // From ahead and to the left, a called Left judges the ship turned one
  // hexside left (ComputeSideTable.java:131-137).
  it.each([
    [AerospaceMotionType.AERODYNE, [], 'Nose'],
    [AerospaceMotionType.SPHEROID, [3], 'RightSide'],
  ] as const)(
    'takes a called Left on a %s from the turned side',
    (motionType, extra, location) => {
      const base = targetBattle({ motionType });
      const session = {
        ...base,
        config: { ...base.config, optionalRules: [CALLED_SHOTS] },
      };
      const calledShots = { [laser.id]: 'left' } as const;
      const declared = applyInteractiveSessionAttack({
        ...inputFor(session),
        calledShots,
      });
      const event = newEvents(session, declared).find(
        (e) => e.type === GameEventType.AttackDeclared,
      )!;
      const dice = [4, 5, 3, 4, ...extra, ...NO_CRITICAL];
      const die = queue(dice);
      const live = resolveAttack(
        declared,
        event,
        () => roll2d6(die),
        die,
        inputFor(session).weaponsByUnit,
        makeGrid(8),
      );
      const proposal = plan(laser);
      const runner = simulate(
        session,
        laser,
        { ...proposal, payload: { ...proposal.payload, calledShots } },
        queue(dice),
      );
      for (const log of [newEvents(declared, live), runner.events]) {
        expect(payloads(log, GameEventType.DamageApplied)).toEqual([
          expect.objectContaining({ unitId: 'e1', location }),
        ]);
      }
    },
  );

  it('requires a firing position before rolling the ship side', () => {
    const session = targetBattle();
    const die = jest.fn(() => 3);
    expect(() =>
      resolveNativeAttackHitEvents({
        gameId: session.id,
        phase: session.currentState.phase,
        turn: session.currentState.turn,
        history: session.events,
        attackerId: 'missing',
        attackerPosition: undefined,
        targetId: 'e1',
        targetState: session.currentState.units.e1,
        weaponId: laser.id,
        weaponData: {
          weaponId: laser.id,
          weaponName: laser.name,
          damage: laser.damage,
          heat: laser.heat,
        },
        attackRollTotal: 8,
        toHitNumber: 4,
        attackDirection: 'front',
        diceRoller: jest.fn(),
        d6Roller: die,
      }),
    ).toThrow(/grounded DropShip.*attacker position/i);
    expect(die).not.toHaveBeenCalled();
  });

  it.each([
    { motionType: undefined },
    { aerospaceInit: undefined },
    { aerospaceInit: { ...grounded, armorByArc: SAMPLE_AERO_INIT.armorByArc } },
  ])('refuses an incomplete native ship before rolling (%j)', (extra) => {
    const session = targetBattle(extra);
    const runner = simulate(session, laser, plan(laser), 4);
    for (const log of [
      newEvents(session, applyInteractiveSessionAttack(inputFor(session))),
      runner.events,
    ]) {
      expect(payloads(log, GameEventType.AttackInvalid)).toEqual([
        expect.objectContaining({ reason: 'InvalidTarget' }),
      ]);
      expect(payloads(log, GameEventType.AttackDeclared)).toEqual([]);
    }
    expect(runner.d6Roller).not.toHaveBeenCalled();
  });
});

describe('grounded DropShip intercepting direct fire at a standing Mech', () => {
  it('charges horizontal cover on the secondary hex in all declarations and estimates', () => {
    const session = battle();
    const input = inputFor(session, [laser], hill);
    const projected = deriveCommittedAttackProjection({
      input,
      weaponAttacks: buildWeaponAttacks(input.weaponIds, [laser]),
      targetHex: target,
    });
    expect(projected?.toHitNumber).toBe(7);
    expect(forecast(session, laser, hill)).toBe(7);
    const complete = declareAuthoritativeAIAttack({
      ...input,
      attackEvent: plan(laser),
    });
    for (const events of [
      newEvents(session, applyInteractiveSessionAttack(input)),
      newEvents(session, complete),
      simulate(session, laser, plan(laser), 1, hill).events,
    ]) {
      expect(declaration(events).toHitNumber).toBe(7);
    }
  });

  it.each([
    [AerospaceMotionType.AERODYNE, [], 'LeftSide', 10],
    [AerospaceMotionType.SPHEROID, [1], 'Nose', 15],
    [AerospaceMotionType.SPHEROID, [6], 'Aft', 5],
  ] as const)(
    'applies one hit using the %s center and side roll %j',
    (motionType, extra, location, armorRemaining) => {
      const session = battle({ motionType });
      const dice = [4, 5, 2, 3, 3, 4, ...extra, ...NO_CRITICAL];
      const { live, events, runner, die } = resolveBoth(
        session,
        dice,
        [laser],
        hill,
      );
      for (const log of [events, runner.events]) {
        expect(payloads(log, GameEventType.AttackResolved)).toEqual([
          expect.objectContaining({ targetId: 'e1', hit: false, heat: 3 }),
        ]);
        expect(payloads(log, GameEventType.DamageApplied)).toEqual([
          expect.objectContaining({
            unitId: 'ds',
            sourceUnitId: 'p1',
            location,
            damage: 5,
            armorRemaining,
            structureRemaining: 8,
            aerospaceEvents: [],
          }),
        ]);
        expect(payloads(log, GameEventType.TerrainChanged)).toHaveLength(0);
        expect(
          calculateCombatStats(log, live.currentState.units),
        ).toMatchObject({ playerDamageDealt: 5, opponentDamageDealt: 0 });
      }
      expect(die).toHaveBeenCalledTimes(dice.length);
      expect(runner.d6Roller).toHaveBeenCalledTimes(dice.length);
      expect(live.currentState.units.e1.armor).toEqual(
        session.currentState.units.e1.armor,
      );
      expect(runner.state.units.ds.combatState).toEqual(
        live.currentState.units.ds.combatState,
      );
      expect(
        derivePostBattleReport(live).units.find((u) => u.unitId === 'p1'),
      ).toMatchObject({ damageDealt: 5 });
      expectRebuild(live.events, live, 'ds');
      expectRebuild([...session.events, ...runner.events], live, 'ds');
    },
  );

  it('uses one seeded die per draw in the full phase after recovery', () => {
    const session = battle({ motionType: AerospaceMotionType.SPHEROID });
    const declared = applyInteractiveSessionAttack(
      inputFor(session, [laser], hill),
    );
    const { die, engine } = resolveRecoveredPhase(declared, [
      4,
      5,
      2,
      3,
      3,
      4,
      6,
      ...NO_CRITICAL,
    ]);
    expect(die).toHaveBeenCalledTimes(9);
    expect(
      payloads(engine.getSession().events, GameEventType.DamageApplied),
    ).toEqual([
      expect.objectContaining({
        unitId: 'ds',
        location: 'Aft',
        armorRemaining: 5,
      }),
    ]);
    expectRebuild(engine.getSession().events, engine.getSession(), 'ds');
  });

  it('takes the incoming direction from the center at (1,1), not the footprint at (2,0)', () => {
    const to = { q: 3, r: 0 };
    const board = makeGrid(
      8,
      [origin, to].map((coord) => ({ coord, elevation: 9 })),
    );
    const { events, runner } = resolveBoth(
      battle({}, board, { q: 1, r: 1 }, to),
      [4, 5, 2, 3, 3, 4, ...NO_CRITICAL],
      [laser],
      board,
    );
    for (const log of [events, runner.events]) {
      expect(payloads(log, GameEventType.DamageApplied)).toEqual([
        expect.objectContaining({ unitId: 'ds', location: 'Nose' }),
      ]);
    }
  });

  it('reads the previous hit and gives a destroyed ship no further damage in the volley', () => {
    const session = battle({ aerospaceInit: { ...grounded, maxSI: 1 } });
    const weapons = [
      laser,
      makeMediumLaser('second', { damage: 20 }),
      makeMediumLaser('third'),
    ];
    const dice = [
      4,
      5,
      2,
      3,
      3,
      4,
      ...NO_CRITICAL,
      4,
      5,
      2,
      3,
      3,
      4,
      4,
      5,
      2,
      3,
    ];
    const { events, live, runner, die } = resolveBoth(
      session,
      dice,
      weapons,
      hill,
    );
    for (const log of [events, runner.events]) {
      expect(payloads(log, GameEventType.AttackResolved)).toHaveLength(3);
      expect(
        payloads(log, GameEventType.DamageApplied).filter(
          (p) => (p as { unitId: string }).unitId === 'ds',
        ),
      ).toEqual([
        expect.objectContaining({ armorRemaining: 10, structureRemaining: 1 }),
        expect.objectContaining({ armorRemaining: 0, structureRemaining: 0 }),
      ]);
      expect(payloads(log, GameEventType.UnitDestroyed)).toEqual([
        expect.objectContaining({
          unitId: 'ds',
          killerUnitId: 'p1',
          cause: 'damage',
        }),
      ]);
    }
    expect(die).toHaveBeenCalledTimes(dice.length);
    expect(runner.d6Roller).toHaveBeenCalledTimes(dice.length);
    expect(live.currentState.units.ds.destroyed).toBe(true);
    expect(runner.state.units.ds.destroyed).toBe(true);
    expect(
      derivePostBattleReport(live).units.find((u) => u.unitId === 'p1'),
    ).toMatchObject({ kills: 1 });
    expectRebuild(live.events, live, 'ds');
  });

  it.each([
    { motionType: undefined },
    { motionType: 'Wheeled' },
    { aerospaceInit: undefined },
  ])('does not invent a ship hit when inputs are missing (%j)', (override) => {
    const { events, runner, die } = resolveBoth(
      battle(override),
      [4, 5, 2, 3],
      [laser],
      hill,
    );
    for (const log of [events, runner.events]) {
      expect(payloads(log, GameEventType.AttackResolved)).toEqual([
        expect.objectContaining({ targetId: 'e1', hit: false }),
      ]);
      expect(payloads(log, GameEventType.DamageApplied)).toHaveLength(0);
    }
    expect(runner.d6Roller).toHaveBeenCalledTimes(4);
    expect(die).toHaveBeenCalledTimes(4);
  });
  it('consumes no ship draws on a hit above cover', () => {
    const { events, runner, die } = resolveBoth(
      battle(),
      [4, 5, 3, 4],
      [laser],
      hill,
    );
    for (const log of [events, runner.events]) {
      expect(payloads(log, GameEventType.DamageApplied)).toEqual([
        expect.objectContaining({ unitId: 'e1', location: 'center_torso' }),
      ]);
    }
    expect(die).toHaveBeenCalledTimes(4);
    expect(runner.d6Roller).toHaveBeenCalledTimes(4);
  });
});
