/**
 * Phase 2 — Attack resolution lifecycle, spotter binding, multi-weapon indirect
 * volley events, and rejected-shot firing heat exclusion (A6a-A6d).
 *
 * Pinned MegaMek reference (`config/reference-policy/derivation.json`
 * `goalPins.megamek = 48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - Once-only weapon resolution: TWGameManager.java:11560-11583, 32673-32778;
 *   WeaponHandler.java:849, 982-988, 1294, 2071-2073;
 *   ComputeToHitIsImpossible.java:1990.
 * - Spotter binding to current turn and indirect weapon attack:
 *   Entity.java:8126-8127; WeaponAttackAction.java:485, 528-532;
 *   ComputeToHit.java:362-385, 412-414.
 * - Rejected / impossible shots generate no weapon firing heat, while fired
 *   misses (including spotter-lost auto-misses) still generate firing heat:
 *   ComputeToHitIsImpossible.java:176-178; ComputeToHit.java:525-527;
 *   WeaponHandler.java:982-988, 1039-1041, 2075-2094.
 * - Per-weapon indirect volley evaluation:
 *   TWGameManager.java:11561-11579; WeaponAttackAction.java:485.
 */

import type {
  IAttackInvalidPayload,
  IAttackResolvedPayload,
  IGameConfig,
  IGameEvent,
  IGameSession,
  IGameUnit,
  IHeatPayload,
  IWeaponAttack,
} from '@/types/gameplay';
import type {
  IIndirectFireForwardObserverPayload,
  IIndirectFireNarcOverridePayload,
  IIndirectFireSpotterLostPayload,
  IIndirectFireSpotterSelectedPayload,
  IIndirectFireResolution,
} from '@/types/gameplay/IndirectFireInterfaces';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  RangeBracket,
  WeaponCategory,
} from '@/types/gameplay';

import { type DiceRoller } from '../diceTypes';
import {
  createAttackDeclaredEvent,
  createAttackInvalidEvent,
  createAttackResolvedEvent,
  createIndirectFireSpotterSelectedEvent,
  createUnitDestroyedEvent,
} from '../gameEvents';
import {
  advancePhase,
  createGameSession,
  declareAttack,
  declareMovement,
  lockAttack,
  lockMovement,
  resolveAllAttacks,
  resolveAttack,
  resolveHeatPhase,
  rollInitiative,
  startGame,
} from '../gameSession';
import { appendEvent } from '../gameSessionCore';

function makeConfig(): IGameConfig {
  return {
    mapRadius: 12,
    turnLimit: 0,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
}

function makeUnits(options?: {
  readonly ac20Rounds?: number;
  readonly lrmRounds?: number;
  readonly includeSecondTarget?: boolean;
}): readonly IGameUnit[] {
  const ac20Rounds = options?.ac20Rounds ?? 0;
  const lrmRounds = options?.lrmRounds ?? 12;
  const ammoConstruction = [
    ...(ac20Rounds > 0
      ? [
          {
            binId: 'bin-ac20-1',
            weaponType: 'AC/20',
            location: 'right_torso',
            maxRounds: ac20Rounds,
            damagePerRound: 20,
            isExplosive: true,
          },
        ]
      : []),
    ...(lrmRounds > 0
      ? [
          {
            binId: 'bin-lrm10-1',
            weaponType: 'LRM 10',
            location: 'left_torso',
            maxRounds: lrmRounds,
            damagePerRound: 1,
            isExplosive: true,
          },
        ]
      : []),
  ];

  const units: IGameUnit[] = [
    {
      id: 'p1',
      name: 'Attacker',
      side: GameSide.Player,
      unitRef: 'attacker-mech',
      pilotRef: 'pilot-p1',
      gunnery: 4,
      piloting: 5,
      heatSinks: 0,
      ...(ammoConstruction.length > 0 ? { ammoConstruction } : {}),
    } as IGameUnit,
    {
      id: 'spotter',
      name: 'Spotter',
      side: GameSide.Player,
      unitRef: 'spotter-mech',
      pilotRef: 'pilot-spotter',
      gunnery: 4,
      piloting: 5,
      heatSinks: 10,
    } as IGameUnit,
    {
      id: 't1',
      name: 'Target One',
      side: GameSide.Opponent,
      unitRef: 'target-mech-1',
      pilotRef: 'pilot-t1',
      gunnery: 4,
      piloting: 5,
      heatSinks: 10,
    } as IGameUnit,
  ];

  if (options?.includeSecondTarget) {
    units.push({
      id: 't2',
      name: 'Target Two',
      side: GameSide.Opponent,
      unitRef: 'target-mech-2',
      pilotRef: 'pilot-t2',
      gunnery: 4,
      piloting: 5,
      heatSinks: 10,
    } as IGameUnit);
  }

  return units;
}

function makeMediumLaser(
  weaponId = 'ml-1',
  mode?: 'Direct' | 'Indirect',
): IWeaponAttack {
  return {
    weaponId,
    weaponName: 'Medium Laser',
    damage: 5,
    heat: 3,
    category: WeaponCategory.ENERGY,
    minRange: 0,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    isCluster: false,
    ...(mode ? { mode } : {}),
  };
}

function makeAc20(weaponId = 'ac20-1'): IWeaponAttack {
  return {
    weaponId,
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
}

function makeLrm10(
  weaponId: string,
  mode?: 'Direct' | 'Indirect',
): IWeaponAttack {
  return {
    weaponId,
    weaponName: 'LRM 10',
    damage: 10,
    heat: 4,
    category: WeaponCategory.MISSILE,
    minRange: 6,
    shortRange: 7,
    mediumRange: 14,
    longRange: 21,
    isCluster: true,
    ...(mode ? { mode } : {}),
  };
}

function moveUnit(
  session: IGameSession,
  unitId: string,
  to: { readonly q: number; readonly r: number },
  facing: Facing,
): IGameSession {
  const from = session.currentState.units[unitId]!.position;
  let next = declareMovement(
    session,
    unitId,
    from,
    to,
    facing,
    MovementType.Walk,
    0,
    0,
  );
  next = lockMovement(next, unitId);
  return next;
}

function setupWeaponAttackSession(options?: {
  readonly ac20Rounds?: number;
  readonly lrmRounds?: number;
  readonly includeSecondTarget?: boolean;
  readonly sameHexTarget?: boolean;
}): IGameSession {
  let session = createGameSession(makeConfig(), makeUnits(options));
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 3);
  session = advancePhase(session); // Movement

  session = moveUnit(session, 'p1', { q: 0, r: 0 }, Facing.North);
  session = moveUnit(session, 'spotter', { q: 3, r: 1 }, Facing.North);
  session = moveUnit(
    session,
    't1',
    options?.sameHexTarget ? { q: 0, r: 0 } : { q: 6, r: 0 },
    Facing.South,
  );
  if (options?.includeSecondTarget) {
    session = moveUnit(session, 't2', { q: 5, r: 2 }, Facing.South);
  }

  session = advancePhase(session); // WeaponAttack
  return session;
}

function advanceToNextTurnWeaponAttack(session: IGameSession): IGameSession {
  let next = advancePhase(session); // PhysicalAttack
  next = advancePhase(next); // Heat
  next = advancePhase(next); // End
  next = advancePhase(next); // Next turn Initiative
  next = rollInitiative(next, GameSide.Player, () => 3);
  next = advancePhase(next); // Movement
  next = advancePhase(next); // WeaponAttack
  return next;
}

function makeFixedRoller(
  d1: number,
  d2: number,
): { readonly roller: DiceRoller; readonly getCallCount: () => number } {
  let count = 0;
  return {
    roller: () => {
      count += 1;
      const total = d1 + d2;
      return {
        dice: [d1, d2] as const,
        total,
        isSnakeEyes: total === 2,
        isBoxcars: total === 12,
      };
    },
    getCallCount: () => count,
  };
}

function firingHeatAmount(session: IGameSession, unitId: string): number {
  return session.events
    .filter(
      (event) =>
        event.type === GameEventType.HeatGenerated && event.actorId === unitId,
    )
    .map((event) => event.payload as IHeatPayload)
    .filter((payload) => payload.source === 'firing')
    .reduce((sum, payload) => sum + payload.amount, 0);
}

describe('A6a — once-only attack resolution, partial resolution, and negative cases', () => {
  it('resolveAllAttacks is idempotent when called twice on a declared attack', () => {
    let session = setupWeaponAttackSession({ ac20Rounds: 2 });
    session = declareAttack(
      session,
      'p1',
      't1',
      [makeAc20('ac20-1')],
      3,
      RangeBracket.Short,
    );

    const firstRoller = makeFixedRoller(6, 6);
    const afterFirst = resolveAllAttacks(session, firstRoller.roller);
    const secondRoller = makeFixedRoller(6, 6);
    const afterSecond = resolveAllAttacks(afterFirst, secondRoller.roller);

    const resolvedEvents = afterSecond.events.filter(
      (event) => event.type === GameEventType.AttackResolved,
    );
    const ammoEvents = afterSecond.events.filter(
      (event) => event.type === GameEventType.AmmoConsumed,
    );
    expect(resolvedEvents).toHaveLength(1);
    expect(ammoEvents).toHaveLength(1);
    expect(secondRoller.getCallCount()).toBe(0);
    expect(afterSecond.events.length).toBe(afterFirst.events.length);
  });

  it('resolveAttack is idempotent when called twice on the same AttackDeclared event', () => {
    let session = setupWeaponAttackSession();
    session = declareAttack(
      session,
      'p1',
      't1',
      [makeMediumLaser('ml-1')],
      3,
      RangeBracket.Short,
    );
    const declared = session.events.find(
      (event) => event.type === GameEventType.AttackDeclared,
    )!;

    const first = resolveAttack(
      session,
      declared,
      makeFixedRoller(6, 6).roller,
    );
    const secondRoller = makeFixedRoller(6, 6);
    const second = resolveAttack(first, declared, secondRoller.roller);

    expect(
      second.events.filter(
        (event) => event.type === GameEventType.AttackResolved,
      ),
    ).toHaveLength(1);
    expect(secondRoller.getCallCount()).toBe(0);
    expect(second.events.length).toBe(first.events.length);
  });

  it('completes only unresolved weapons on partial resolution and becomes a no-op thereafter', () => {
    let session = setupWeaponAttackSession();
    session = declareAttack(
      session,
      'p1',
      't1',
      [makeMediumLaser('ml-1'), makeMediumLaser('ml-2')],
      3,
      RangeBracket.Short,
    );

    // Simulate a partially resolved volley where ml-1 already resolved.
    session = appendEvent(
      session,
      createAttackResolvedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        't1',
        'ml-1',
        4,
        7,
        false,
        undefined,
        undefined,
        3,
        'front',
        null,
      ),
    );

    const afterCompletion = resolveAllAttacks(
      session,
      makeFixedRoller(1, 1).roller,
    );
    const resolvedWeapons = afterCompletion.events
      .filter((event) => event.type === GameEventType.AttackResolved)
      .map((event) => (event.payload as IAttackResolvedPayload).weaponId);
    expect(resolvedWeapons).toEqual(['ml-1', 'ml-2']);

    const thirdRoller = makeFixedRoller(6, 6);
    const afterRepeat = resolveAllAttacks(afterCompletion, thirdRoller.roller);
    expect(afterRepeat.events.length).toBe(afterCompletion.events.length);
    expect(thirdRoller.getCallCount()).toBe(0);
  });

  it('skips a weapon already rejected with OutOfAmmo while resolving remaining volley members', () => {
    let session = setupWeaponAttackSession({ ac20Rounds: 0 });
    session = declareAttack(
      session,
      'p1',
      't1',
      [makeAc20('ac20-1'), makeMediumLaser('ml-1')],
      3,
      RangeBracket.Short,
    );
    session = appendEvent(
      session,
      createAttackInvalidEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        't1',
        'OutOfAmmo',
        'ac20-1',
        'No matching non-empty ammo bin for "AC/20"',
      ),
    );

    const completed = resolveAllAttacks(session, makeFixedRoller(1, 1).roller);
    expect(
      completed.events.filter(
        (event) => event.type === GameEventType.AttackInvalid,
      ),
    ).toHaveLength(1);
    expect(
      completed.events
        .filter((event) => event.type === GameEventType.AttackResolved)
        .map((event) => (event.payload as IAttackResolvedPayload).weaponId),
    ).toEqual(['ml-1']);

    const repeated = resolveAllAttacks(completed, makeFixedRoller(6, 6).roller);
    expect(repeated.events.length).toBe(completed.events.length);
  });

  it('emits SameHex resolution rejection at most once across repeated resolveAllAttacks calls', () => {
    let session = setupWeaponAttackSession({ sameHexTarget: true });
    session = declareAttack(
      session,
      'p1',
      't1',
      [makeMediumLaser('ml-1'), makeMediumLaser('ml-2')],
      0,
      RangeBracket.Short,
    );

    const first = resolveAllAttacks(session, makeFixedRoller(6, 6).roller);
    const second = resolveAllAttacks(first, makeFixedRoller(6, 6).roller);

    const sameHexInvalids = second.events.filter(
      (event) =>
        event.type === GameEventType.AttackInvalid &&
        (event.payload as IAttackInvalidPayload).reason === 'SameHex',
    );
    expect(sameHexInvalids).toHaveLength(1);
    expect(second.events.length).toBe(first.events.length);
  });

  it('does not treat an earlier invalid command before AttackDeclared as a resolution', () => {
    let session = setupWeaponAttackSession({ ac20Rounds: 2 });
    session = appendEvent(
      session,
      createAttackInvalidEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        't1',
        'OutOfAmmo',
        'ac20-1',
        'Earlier rejected command',
      ),
    );
    session = declareAttack(
      session,
      'p1',
      't1',
      [makeAc20('ac20-1')],
      3,
      RangeBracket.Short,
    );

    const resolved = resolveAllAttacks(session, makeFixedRoller(6, 6).roller);
    expect(
      resolved.events.filter(
        (event) => event.type === GameEventType.AttackResolved,
      ),
    ).toHaveLength(1);
  });

  it.each([
    ['OutOfRange', 'ml-1'],
    ['NoLineOfSight', 'ml-1'],
    ['OutOfArc', 'ml-1'],
    ['InvalidTarget', 'ml-1'],
    ['SameHex', 'ml-1'],
    ['WeaponDestroyed', 'ml-1'],
    ['WeaponJammed', 'ml-1'],
  ] as const)(
    'does not treat an unrelated declaration-time %s invalid command after unlocked AttackDeclared as a resolution',
    (reason, weaponId) => {
      let session = setupWeaponAttackSession();
      session = declareAttack(
        session,
        'p1',
        't1',
        [makeMediumLaser('ml-1')],
        3,
        RangeBracket.Short,
      );
      session = appendEvent(
        session,
        createAttackInvalidEvent(
          session.id,
          session.events.length,
          session.currentState.turn,
          'p1',
          't1',
          reason,
          weaponId,
          'Unrelated invalid command before lock',
        ),
      );

      const resolved = resolveAllAttacks(session, makeFixedRoller(1, 1).roller);
      expect(
        resolved.events.filter(
          (event) => event.type === GameEventType.AttackResolved,
        ),
      ).toHaveLength(1);
    },
  );

  it('resolves multi-target declarations in the same turn and fresh declarations on later turns', () => {
    let session = setupWeaponAttackSession({ includeSecondTarget: true });
    session = declareAttack(
      session,
      'p1',
      't1',
      [makeMediumLaser('ml-1')],
      3,
      RangeBracket.Short,
    );
    session = declareAttack(
      session,
      'p1',
      't2',
      [makeMediumLaser('ml-2')],
      3,
      RangeBracket.Short,
    );

    session = resolveAllAttacks(session, makeFixedRoller(1, 1).roller);
    expect(
      session.events
        .filter((event) => event.type === GameEventType.AttackResolved)
        .map((event) => {
          const payload = event.payload as IAttackResolvedPayload;
          return `${payload.targetId}:${payload.weaponId}`;
        }),
    ).toEqual(['t1:ml-1', 't2:ml-2']);

    session = advanceToNextTurnWeaponAttack(session);
    session = declareAttack(
      session,
      'p1',
      't1',
      [makeMediumLaser('ml-1')],
      3,
      RangeBracket.Short,
    );
    session = resolveAllAttacks(session, makeFixedRoller(1, 1).roller);

    const turn2Resolved = session.events.filter(
      (event) =>
        event.type === GameEventType.AttackResolved &&
        event.turn === session.currentState.turn,
    );
    expect(turn2Resolved).toHaveLength(1);
  });

  it('ignores non-AttackDeclared events passed directly to resolveAttack', () => {
    const session = setupWeaponAttackSession();
    const nonAttackEvent = session.events[0]!;
    const result = resolveAttack(
      session,
      nonAttackEvent,
      makeFixedRoller(6, 6).roller,
    );
    expect(result).toBe(session);
  });

  it('keeps legacy unappended synthetic resolveAttack calls once-only per sequence while allowing higher sequences', () => {
    const session = setupWeaponAttackSession();
    const syntheticFirst = createAttackDeclaredEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      'p1',
      't1',
      ['ml-1'],
      4,
      [],
      [
        {
          weaponId: 'ml-1',
          weaponName: 'Medium Laser',
          damage: 5,
          heat: 3,
        },
      ],
      RangeBracket.Short,
    );

    const afterFirst = resolveAttack(
      session,
      syntheticFirst,
      makeFixedRoller(1, 1).roller,
    );
    const afterRepeat = resolveAttack(
      afterFirst,
      syntheticFirst,
      makeFixedRoller(1, 1).roller,
    );
    expect(afterRepeat.events.length).toBe(afterFirst.events.length);

    const syntheticSecond = createAttackDeclaredEvent(
      afterFirst.id,
      afterFirst.events.length,
      afterFirst.currentState.turn,
      'p1',
      't1',
      ['ml-1'],
      4,
      [],
      [
        {
          weaponId: 'ml-1',
          weaponName: 'Medium Laser',
          damage: 5,
          heat: 3,
        },
      ],
      RangeBracket.Short,
    );
    const afterSecond = resolveAttack(
      afterFirst,
      syntheticSecond,
      makeFixedRoller(1, 1).roller,
    );
    expect(
      afterSecond.events.filter(
        (event) => event.type === GameEventType.AttackResolved,
      ),
    ).toHaveLength(2);
  });
});

describe('A6d — indirect volley members emit per-weapon indirect-fire events', () => {
  it('emits IndirectFireSpotterSelected for every weapon in a multi-LRM indirect volley', () => {
    const session = setupWeaponAttackSession({ lrmRounds: 12 });
    const resolution: IIndirectFireResolution = {
      permitted: true,
      isIndirect: true,
      spotterId: 'spotter',
      basis: 'los',
      toHitPenalty: 1,
    };

    const result = declareAttack(
      session,
      'p1',
      't1',
      [makeLrm10('lrm-10-1', 'Indirect'), makeLrm10('lrm-10-2', 'Indirect')],
      10,
      RangeBracket.Medium,
      resolution,
    );

    const spotterEvents = result.events
      .filter(
        (event) => event.type === GameEventType.IndirectFireSpotterSelected,
      )
      .map((event) => event.payload as IIndirectFireSpotterSelectedPayload);
    expect(spotterEvents.map((payload) => payload.weaponId)).toEqual([
      'lrm-10-1',
      'lrm-10-2',
    ]);
    expect(
      spotterEvents.every((payload) => payload.spotterId === 'spotter'),
    ).toBe(true);
  });

  it('emits IndirectFireSpotterSelected for all members when mode is omitted on an implicit indirect volley', () => {
    const session = setupWeaponAttackSession({ lrmRounds: 12 });
    const resolution: IIndirectFireResolution = {
      permitted: true,
      isIndirect: true,
      spotterId: 'spotter',
      basis: 'los',
      toHitPenalty: 2,
      forwardObserverApplied: true,
    };

    const result = declareAttack(
      session,
      'p1',
      't1',
      [makeLrm10('lrm-10-1'), makeLrm10('lrm-10-2')],
      10,
      RangeBracket.Medium,
      resolution,
    );

    const spotterWeaponIds = result.events
      .filter(
        (event) => event.type === GameEventType.IndirectFireSpotterSelected,
      )
      .map(
        (event) =>
          (event.payload as IIndirectFireSpotterSelectedPayload).weaponId,
      );
    const foWeaponIds = result.events
      .filter(
        (event) => event.type === GameEventType.IndirectFireForwardObserver,
      )
      .map(
        (event) =>
          (event.payload as IIndirectFireForwardObserverPayload).weaponId,
      );
    expect(spotterWeaponIds).toEqual(['lrm-10-1', 'lrm-10-2']);
    expect(foWeaponIds).toEqual(['lrm-10-1', 'lrm-10-2']);
  });

  it('emits IndirectFireNarcOverride for all indirect volley members and skips Direct weapons in a mixed volley', () => {
    const session = setupWeaponAttackSession({ lrmRounds: 12 });
    const narcResolution: IIndirectFireResolution = {
      permitted: true,
      isIndirect: true,
      spotterId: null,
      basis: 'narc',
      toHitPenalty: 1,
    };

    const result = declareAttack(
      session,
      'p1',
      't1',
      [
        makeMediumLaser('ml-1', 'Direct'),
        makeLrm10('lrm-10-1', 'Indirect'),
        makeLrm10('lrm-10-2', 'Indirect'),
      ],
      8,
      RangeBracket.Medium,
      narcResolution,
    );

    const narcWeaponIds = result.events
      .filter((event) => event.type === GameEventType.IndirectFireNarcOverride)
      .map(
        (event) => (event.payload as IIndirectFireNarcOverridePayload).weaponId,
      );
    expect(narcWeaponIds).toEqual(['lrm-10-1', 'lrm-10-2']);
  });
});

describe('A6b — spotter declaration/loss bound to turn, weapon, and attack', () => {
  const losResolution: IIndirectFireResolution = {
    permitted: true,
    isIndirect: true,
    spotterId: 'spotter',
    basis: 'los',
    toHitPenalty: 1,
  };

  it('does not let a Turn 1 IndirectFireSpotterSelected auto-miss a Turn 2 Direct attack after the spotter dies', () => {
    let session = setupWeaponAttackSession({ lrmRounds: 12 });
    session = declareAttack(
      session,
      'p1',
      't1',
      [makeLrm10('lrm-10-1', 'Indirect')],
      10,
      RangeBracket.Medium,
      losResolution,
    );
    session = resolveAllAttacks(session, makeFixedRoller(1, 1).roller);

    session = advanceToNextTurnWeaponAttack(session);
    session = appendEvent(
      session,
      createUnitDestroyedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        GamePhase.WeaponAttack,
        'spotter',
        'damage',
      ),
    );
    session = declareAttack(
      session,
      'p1',
      't1',
      [makeLrm10('lrm-10-1', 'Direct')],
      10,
      RangeBracket.Medium,
    );

    const turn2 = session.currentState.turn;
    const resolved = resolveAllAttacks(session, makeFixedRoller(6, 6).roller);
    const turn2SpotterLost = resolved.events.filter(
      (event) =>
        event.type === GameEventType.IndirectFireSpotterLost &&
        event.turn === turn2,
    );
    const turn2Resolved = resolved.events.filter(
      (event) =>
        event.type === GameEventType.AttackResolved && event.turn === turn2,
    );
    expect(turn2SpotterLost).toHaveLength(0);
    expect(turn2Resolved).toHaveLength(1);
    expect((turn2Resolved[0]!.payload as IAttackResolvedPayload).hit).toBe(
      true,
    );
  });

  it('binds spotter loss to the specific AttackDeclared event in the same turn without leaking to Direct attacks', () => {
    let session = setupWeaponAttackSession({
      lrmRounds: 12,
      includeSecondTarget: true,
    });
    // First attack: Indirect against t1 with spotter
    session = declareAttack(
      session,
      'p1',
      't1',
      [makeLrm10('lrm-10-1', 'Indirect')],
      10,
      RangeBracket.Medium,
      losResolution,
    );
    // Legacy logs may contain a second declaration for this same mount.
    // Today's declaration guard prevents it, so replay the event directly.
    session = appendEvent(
      session,
      createAttackDeclaredEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        't2',
        ['lrm-10-1'],
        8,
        [],
        [makeLrm10('lrm-10-1', 'Direct')],
        RangeBracket.Medium,
      ),
    );
    session = appendEvent(
      session,
      createUnitDestroyedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        GamePhase.WeaponAttack,
        'spotter',
        'damage',
      ),
    );

    const resolved = resolveAllAttacks(session, makeFixedRoller(6, 6).roller);
    const spotterLost = resolved.events
      .filter((event) => event.type === GameEventType.IndirectFireSpotterLost)
      .map((event) => event.payload as IIndirectFireSpotterLostPayload);
    const resolvedPayloads = resolved.events
      .filter((event) => event.type === GameEventType.AttackResolved)
      .map((event) => event.payload as IAttackResolvedPayload);

    expect(spotterLost).toHaveLength(1);
    expect(spotterLost[0]!.weaponId).toBe('lrm-10-1');
    expect(resolvedPayloads).toHaveLength(2);
    expect(resolvedPayloads[0]).toMatchObject({ targetId: 't1', hit: false });
    expect(resolvedPayloads[1]).toMatchObject({ targetId: 't2', hit: true });
  });

  it('applies spotter loss to every indirect member of a multi-LRM volley and skips Direct weapons in a mixed volley', () => {
    let session = setupWeaponAttackSession({ lrmRounds: 12 });
    session = declareAttack(
      session,
      'p1',
      't1',
      [
        makeMediumLaser('ml-1', 'Direct'),
        makeLrm10('lrm-10-1', 'Indirect'),
        makeLrm10('lrm-10-2', 'Indirect'),
      ],
      8,
      RangeBracket.Medium,
      losResolution,
    );
    session = appendEvent(
      session,
      createUnitDestroyedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        GamePhase.WeaponAttack,
        'spotter',
        'damage',
      ),
    );

    const resolved = resolveAllAttacks(session, makeFixedRoller(6, 6).roller);
    const repeated = resolveAllAttacks(resolved, makeFixedRoller(6, 6).roller);

    const spotterLost = repeated.events
      .filter((event) => event.type === GameEventType.IndirectFireSpotterLost)
      .map(
        (event) => (event.payload as IIndirectFireSpotterLostPayload).weaponId,
      );
    const outcomes = repeated.events
      .filter((event) => event.type === GameEventType.AttackResolved)
      .map((event) => {
        const payload = event.payload as IAttackResolvedPayload;
        return { weaponId: payload.weaponId, hit: payload.hit };
      });

    expect(spotterLost).toEqual(['lrm-10-1', 'lrm-10-2']);
    expect(outcomes).toEqual([
      { weaponId: 'ml-1', hit: true },
      { weaponId: 'lrm-10-1', hit: false },
      { weaponId: 'lrm-10-2', hit: false },
    ]);
    expect(repeated.events.length).toBe(resolved.events.length);
  });

  it('preserves legacy compatibility for a recorded multi-LRM volley with only weapons[0] SpotterSelected', () => {
    let session = setupWeaponAttackSession({ lrmRounds: 12 });
    const declaredEvent = createAttackDeclaredEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      'p1',
      't1',
      ['lrm-10-1', 'lrm-10-2'],
      7,
      [],
      [
        {
          weaponId: 'lrm-10-1',
          weaponName: 'LRM 10',
          damage: 10,
          heat: 4,
          mode: 'Indirect',
        },
        {
          weaponId: 'lrm-10-2',
          weaponName: 'LRM 10',
          damage: 10,
          heat: 4,
          mode: 'Indirect',
        },
      ],
      RangeBracket.Medium,
    );
    session = appendEvent(session, declaredEvent);
    session = appendEvent(
      session,
      createIndirectFireSpotterSelectedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'spotter',
        'lrm-10-1',
        { q: 6, r: 0 },
        1,
      ),
    );
    session = appendEvent(
      session,
      createUnitDestroyedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        GamePhase.WeaponAttack,
        'spotter',
        'damage',
      ),
    );

    const resolved = resolveAllAttacks(session, makeFixedRoller(6, 6).roller);
    const spotterLost = resolved.events
      .filter((event) => event.type === GameEventType.IndirectFireSpotterLost)
      .map(
        (event) => (event.payload as IIndirectFireSpotterLostPayload).weaponId,
      );
    expect(spotterLost).toEqual(['lrm-10-1', 'lrm-10-2']);
  });
});

describe('A6c — rejected shots generate no weapon firing heat', () => {
  function advanceToHeat(session: IGameSession): IGameSession {
    let next = advancePhase(session); // PhysicalAttack
    next = advancePhase(next); // Heat
    return next;
  }

  it('charges 0 firing heat when AC/20 is rejected at resolution with OutOfAmmo', () => {
    let session = setupWeaponAttackSession({ ac20Rounds: 0 });
    session = declareAttack(
      session,
      'p1',
      't1',
      [makeAc20('ac20-1')],
      3,
      RangeBracket.Short,
    );
    session = lockAttack(session, 'p1');
    session = resolveAllAttacks(session, makeFixedRoller(6, 6).roller);

    expect(
      session.events.some(
        (event) =>
          event.type === GameEventType.AttackInvalid &&
          (event.payload as IAttackInvalidPayload).reason === 'OutOfAmmo',
      ),
    ).toBe(true);

    const afterHeat = resolveHeatPhase(
      advanceToHeat(session),
      makeFixedRoller(6, 6).roller,
    );
    expect(firingHeatAmount(afterHeat, 'p1')).toBe(0);
  });

  it('excludes only the OutOfAmmo weapon in a mixed volley while charging the fired weapon', () => {
    let session = setupWeaponAttackSession({ ac20Rounds: 0 });
    session = declareAttack(
      session,
      'p1',
      't1',
      [makeAc20('ac20-1'), makeMediumLaser('ml-1')],
      3,
      RangeBracket.Short,
    );
    session = lockAttack(session, 'p1');
    session = resolveAllAttacks(session, makeFixedRoller(1, 1).roller);

    const afterHeat = resolveHeatPhase(
      advanceToHeat(session),
      makeFixedRoller(6, 6).roller,
    );
    expect(firingHeatAmount(afterHeat, 'p1')).toBe(3);
  });

  it('charges 0 firing heat when a whole declaration is rejected with resolution SameHex', () => {
    let session = setupWeaponAttackSession({ sameHexTarget: true });
    session = declareAttack(
      session,
      'p1',
      't1',
      [makeMediumLaser('ml-1'), makeMediumLaser('ml-2')],
      0,
      RangeBracket.Short,
    );
    session = lockAttack(session, 'p1');
    session = resolveAllAttacks(session, makeFixedRoller(6, 6).roller);

    const afterHeat = resolveHeatPhase(
      advanceToHeat(session),
      makeFixedRoller(6, 6).roller,
    );
    expect(firingHeatAmount(afterHeat, 'p1')).toBe(0);
  });

  it('still charges firing heat when an indirect shot auto-misses from spotter loss', () => {
    let session = setupWeaponAttackSession({ lrmRounds: 12 });
    const losResolution: IIndirectFireResolution = {
      permitted: true,
      isIndirect: true,
      spotterId: 'spotter',
      basis: 'los',
      toHitPenalty: 1,
    };
    session = declareAttack(
      session,
      'p1',
      't1',
      [makeLrm10('lrm-10-1', 'Indirect')],
      10,
      RangeBracket.Medium,
      losResolution,
    );
    session = appendEvent(
      session,
      createUnitDestroyedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        GamePhase.WeaponAttack,
        'spotter',
        'damage',
      ),
    );
    session = lockAttack(session, 'p1');
    session = resolveAllAttacks(session, makeFixedRoller(6, 6).roller);

    const afterHeat = resolveHeatPhase(
      advanceToHeat(session),
      makeFixedRoller(6, 6).roller,
    );
    expect(firingHeatAmount(afterHeat, 'p1')).toBe(4);
  });

  it('does not drop firing heat because of an unrelated declaration-time AttackInvalid', () => {
    let session = setupWeaponAttackSession();
    session = declareAttack(
      session,
      'p1',
      't1',
      [makeMediumLaser('ml-1')],
      3,
      RangeBracket.Short,
    );
    session = appendEvent(
      session,
      createAttackInvalidEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        't1',
        'OutOfRange',
        'ml-1',
        'Unrelated declaration failure',
      ),
    );
    session = lockAttack(session, 'p1');
    session = resolveAllAttacks(session, makeFixedRoller(1, 1).roller);

    const afterHeat = resolveHeatPhase(
      advanceToHeat(session),
      makeFixedRoller(6, 6).roller,
    );
    expect(firingHeatAmount(afterHeat, 'p1')).toBe(3);
  });

  it('excludes post-lock WeaponDestroyed resolution rejections while preserving legacy unresolved heat', () => {
    // Post-lock WeaponDestroyed rejection -> 0 firing heat
    let rejectedSession = setupWeaponAttackSession();
    rejectedSession = declareAttack(
      rejectedSession,
      'p1',
      't1',
      [makeMediumLaser('ml-1')],
      3,
      RangeBracket.Short,
    );
    rejectedSession = lockAttack(rejectedSession, 'p1');
    rejectedSession = appendEvent(
      rejectedSession,
      createAttackInvalidEvent(
        rejectedSession.id,
        rejectedSession.events.length,
        rejectedSession.currentState.turn,
        'p1',
        't1',
        'WeaponDestroyed',
        'ml-1',
        'Destroyed at resolution',
      ),
    );
    const rejectedHeat = resolveHeatPhase(
      advanceToHeat(rejectedSession),
      makeFixedRoller(6, 6).roller,
    );
    expect(firingHeatAmount(rejectedHeat, 'p1')).toBe(0);

    // Legacy unresolved path (declareAttack -> resolveHeatPhase directly)
    let legacySession = setupWeaponAttackSession();
    legacySession = declareAttack(
      legacySession,
      'p1',
      't1',
      [makeMediumLaser('ml-1')],
      3,
      RangeBracket.Short,
    );
    legacySession = lockAttack(legacySession, 'p1');
    const legacyHeat = resolveHeatPhase(
      advanceToHeat(legacySession),
      makeFixedRoller(6, 6).roller,
    );
    expect(firingHeatAmount(legacyHeat, 'p1')).toBe(3);
  });
});
