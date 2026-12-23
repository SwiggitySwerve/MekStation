/**
 * Phase 2 — Pure event-log derived turn weapon usage owner (Option C).
 *
 * Verifies `deriveTurnWeaponUsage`, `deriveTurnWeaponUsageForAllUnits`,
 * `resolveEventsForState`, and `IDeclaredWeaponLifecycleSlot.resolvedHeat`.
 *
 * Pinned MegaMek reference (`config/reference-policy/derivation.json`
 * `goalPins.megamek = 48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - Offensive attack check for indirect-fire spotter penalty (excludes reactive
 *   defender AMS): `megamek/src/megamek/common/units/Entity.java:11990-11998`,
 *   `megamek/src/megamek/common/actions/compute/ComputeToHit.java:1695-1699`,
 *   `megamek/src/megamek/common/compute/Compute.java:1159-1162`.
 * - Physical weapon-used-from-location gate (includes offensive fire, fired
 *   misses including Streak lock-on failures, and reactive AMS; excludes
 *   impossible/rejected shots):
 *   `megamek/src/megamek/common/units/Entity.java:5508-5522`,
 *   `megamek/src/megamek/common/weapons/handlers/WeaponHandler.java:982-988,2068-2073`,
 *   `megamek/src/megamek/common/weapons/handlers/StreakHandler.java:181-185,195-199`,
 *   `megamek/src/megamek/common/weapons/handlers/MissileWeaponHandler.java:592-608`.
 */

import type {
  IAMSInterceptionPayload,
  IGameConfig,
  IGameEvent,
  IGameState,
  IGameUnit,
  IUnitGameState,
} from '@/types/gameplay';

import { GameSide, RangeBracket, WeaponCategory } from '@/types/gameplay';

import {
  analyzeTurnAttackLifecycle,
  deriveTurnWeaponUsage,
  deriveTurnWeaponUsageForAllUnits,
  resolveEventsForState,
} from '../attackResolutionLifecycle';
import {
  createAMSInterceptionEvent,
  createAttackDeclaredEvent,
  createAttackInvalidEvent,
  createAttackLockedEvent,
  createAttackResolvedEvent,
} from '../gameEvents';
import {
  advancePhase,
  createGameSession,
  declareAttack,
  rollInitiative,
  startGame,
} from '../gameSession';
import { deriveState } from '../gameState';
import { markNotFolded } from '../gameState/foldRevision';

const GAME_ID = 'turn-usage-test';

function makeAmsPayload(
  overrides: Partial<IAMSInterceptionPayload> = {},
): IAMSInterceptionPayload {
  return {
    defenderId: 'spotter',
    targetId: 'spotter',
    attackerId: 'e1',
    incomingWeaponId: 'lrm-10-1',
    amsWeaponId: 'spot-ams-1',
    resolution: 'cluster-table',
    incomingProjectiles: 6,
    projectilesIntercepted: 4,
    projectilesRemaining: 2,
    ammoConsumed: 1,
    roll: [3, 4],
    clusterRoll: 7,
    clusterModifier: -4,
    modifiedClusterRoll: 3,
    ...overrides,
  };
}

function makeConfig(): IGameConfig {
  return {
    mapRadius: 10,
    turnLimit: 0,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
}

function makeUnits(): readonly IGameUnit[] {
  return [
    {
      id: 'p1',
      name: 'Attacker',
      side: GameSide.Player,
      unitRef: 'attacker-mech',
      pilotRef: 'pilot-p1',
      gunnery: 4,
      piloting: 5,
      heatSinks: 10,
    },
    {
      id: 'e1',
      name: 'Target',
      side: GameSide.Opponent,
      unitRef: 'target-mech',
      pilotRef: 'pilot-e1',
      gunnery: 4,
      piloting: 5,
      heatSinks: 10,
    },
  ];
}

describe('deriveTurnWeaponUsage', () => {
  it.each(['constructor', '__proto__', 'toString'])(
    'does not confuse the unit ID %s with a dictionary property',
    (id) => {
      const attack = createAttackDeclaredEvent(
        GAME_ID,
        1,
        1,
        id,
        'e1',
        ['ml-1'],
        7,
        [],
      );
      expect(deriveTurnWeaponUsage([attack], 1, id).offensiveWeaponIds).toEqual(
        ['ml-1'],
      );
      expect(deriveTurnWeaponUsage([], 1, id).attackedThisTurn).toBe(false);
    },
  );
  it('detects mid-phase offensive declaration before any AttackResolved exists (CE-1)', () => {
    const events: readonly IGameEvent[] = Object.freeze([
      createAttackDeclaredEvent(
        GAME_ID,
        1,
        1,
        'spotter',
        'e1',
        ['spot-ml-1'],
        7,
        [],
        [
          {
            weaponId: 'spot-ml-1',
            weaponName: 'Medium Laser',
            damage: 5,
            heat: 3,
          },
        ],
        RangeBracket.Short,
      ),
      createAttackLockedEvent(GAME_ID, 2, 1, 'spotter'),
    ]);
    const unitState = Object.freeze({
      weaponsFiredThisTurn: Object.freeze([]),
    });

    const usage = deriveTurnWeaponUsage(events, 1, 'spotter', unitState);

    expect(usage).toEqual({
      offensiveWeaponIds: ['spot-ml-1'],
      amsWeaponIds: [],
      attackedThisTurn: true,
      effectiveWeaponsFiredThisTurn: ['spot-ml-1'],
    });
  });

  it('excludes reactive defender AMS from attackedThisTurn while retaining it in effectiveWeaponsFiredThisTurn (CE-2)', () => {
    const events: readonly IGameEvent[] = [
      createAMSInterceptionEvent(
        GAME_ID,
        1,
        1,
        makeAmsPayload({
          defenderId: 'spotter',
          targetId: 'spotter',
          amsWeaponId: 'spot-ams-1',
        }),
      ),
    ];
    // Mirrors statusReplay.applyAMSInterception writing amsWeaponId into unitState.weaponsFiredThisTurn.
    const unitState: Pick<IUnitGameState, 'weaponsFiredThisTurn'> = {
      weaponsFiredThisTurn: ['spot-ams-1'],
    };

    const usage = deriveTurnWeaponUsage(events, 1, 'spotter', unitState);

    expect(usage).toEqual({
      offensiveWeaponIds: [],
      amsWeaponIds: ['spot-ams-1'],
      attackedThisTurn: false,
      effectiveWeaponsFiredThisTurn: ['spot-ams-1'],
    });
  });

  it('handles mixed offensive fire and reactive AMS on the same unit without double-listing', () => {
    const events: readonly IGameEvent[] = [
      createAttackDeclaredEvent(GAME_ID, 1, 1, 'p1', 'e1', ['ml-1'], 7, []),
      createAttackResolvedEvent(
        GAME_ID,
        2,
        1,
        'p1',
        'e1',
        'ml-1',
        8,
        7,
        true,
        'center_torso',
        5,
        3,
      ),
      createAMSInterceptionEvent(
        GAME_ID,
        3,
        1,
        makeAmsPayload({
          defenderId: 'p1',
          targetId: 'p1',
          attackerId: 'e1',
          amsWeaponId: 'ams-1',
        }),
      ),
    ];

    const usage = deriveTurnWeaponUsage(events, 1, 'p1', {
      weaponsFiredThisTurn: ['ams-1'],
    });

    expect(usage).toEqual({
      offensiveWeaponIds: ['ml-1'],
      amsWeaponIds: ['ams-1'],
      attackedThisTurn: true,
      effectiveWeaponsFiredThisTurn: ['ml-1', 'ams-1'],
    });
  });

  it('excludes OutOfAmmo, whole-attack SameHex, and post-lock WeaponDestroyed/WeaponJammed rejections', () => {
    const events: readonly IGameEvent[] = [
      createAttackDeclaredEvent(
        GAME_ID,
        1,
        1,
        'p1',
        'e1',
        ['ac20-1', 'ml-1', 'uac-1'],
        7,
        [],
      ),
      createAttackLockedEvent(GAME_ID, 2, 1, 'p1'),
      createAttackInvalidEvent(
        GAME_ID,
        3,
        1,
        'p1',
        'e1',
        'OutOfAmmo',
        'ac20-1',
      ),
      createAttackInvalidEvent(
        GAME_ID,
        4,
        1,
        'p1',
        'e1',
        'WeaponDestroyed',
        'ml-1',
      ),
      createAttackInvalidEvent(
        GAME_ID,
        5,
        1,
        'p1',
        'e1',
        'WeaponJammed',
        'uac-1',
      ),
      // Second declaration rejected as whole-attack resolution SameHex (weaponId omitted).
      createAttackDeclaredEvent(
        GAME_ID,
        6,
        1,
        'p1',
        'e2',
        ['ppc-1', 'srm-1'],
        7,
        [],
      ),
      createAttackInvalidEvent(GAME_ID, 7, 1, 'p1', 'e2', 'SameHex'),
    ];

    const usage = deriveTurnWeaponUsage(events, 1, 'p1', {
      weaponsFiredThisTurn: [],
    });

    expect(usage).toEqual({
      offensiveWeaponIds: [],
      amsWeaponIds: [],
      attackedThisTurn: false,
      effectiveWeaponsFiredThisTurn: [],
    });
  });

  it('preserves fired misses (normal and Streak heat:0), pending legacy declarations, and ignores unrelated pre-lock invalids (CE-3)', () => {
    const events: readonly IGameEvent[] = [
      // Prior declaration-time invalid before AttackDeclared must be ignored.
      createAttackInvalidEvent(GAME_ID, 1, 1, 'p1', 'e1', 'OutOfRange', 'ml-1'),
      createAttackDeclaredEvent(
        GAME_ID,
        2,
        1,
        'p1',
        'e1',
        ['ac20-1', 'ml-1', 'streak-srm-2-1'],
        7,
        [],
      ),
      // Unrelated pre-lock declaration-time invalids must NOT cancel the declaration.
      createAttackInvalidEvent(
        GAME_ID,
        3,
        1,
        'p1',
        'e1',
        'WeaponDestroyed',
        'ml-1',
      ),
      createAttackInvalidEvent(GAME_ID, 4, 1, 'p1', 'e1', 'SameHex', 'ml-1'),
      createAttackLockedEvent(GAME_ID, 5, 1, 'p1'),
      // Resolution outcomes: ac20-1 OutOfAmmo, ml-1 normal miss (heat 3), Streak miss (heat 0).
      createAttackInvalidEvent(
        GAME_ID,
        6,
        1,
        'p1',
        'e1',
        'OutOfAmmo',
        'ac20-1',
      ),
      createAttackResolvedEvent(
        GAME_ID,
        7,
        1,
        'p1',
        'e1',
        'ml-1',
        2,
        7,
        false,
        undefined,
        undefined,
        3,
      ),
      createAttackResolvedEvent(
        GAME_ID,
        8,
        1,
        'p1',
        'e1',
        'streak-srm-2-1',
        2,
        7,
        false,
        undefined,
        undefined,
        0,
      ),
      // Legacy unresolved AttackDeclared with no AttackResolved.
      createAttackDeclaredEvent(GAME_ID, 9, 1, 'p1', 'e2', ['ml-2'], 7, []),
    ];

    const usage = deriveTurnWeaponUsage(events, 1, 'p1', {
      weaponsFiredThisTurn: [],
    });

    expect(usage).toEqual({
      offensiveWeaponIds: ['ml-1', 'streak-srm-2-1', 'ml-2'],
      amsWeaponIds: [],
      attackedThisTurn: true,
      effectiveWeaponsFiredThisTurn: ['ml-1', 'streak-srm-2-1', 'ml-2'],
    });
  });

  it('handles duplicate weapon IDs across slots/declarations and multi-shot AMS interceptions cleanly', () => {
    const events: readonly IGameEvent[] = [
      // Duplicate ml-1 in one declaration: first rejected OutOfAmmo, second resolved.
      createAttackDeclaredEvent(
        GAME_ID,
        1,
        1,
        'p1',
        'e1',
        ['ml-1', 'ml-1'],
        7,
        [],
      ),
      createAttackInvalidEvent(GAME_ID, 2, 1, 'p1', 'e1', 'OutOfAmmo', 'ml-1'),
      createAttackResolvedEvent(
        GAME_ID,
        3,
        1,
        'p1',
        'e1',
        'ml-1',
        9,
        7,
        true,
        'center_torso',
        5,
        3,
      ),
      // Duplicate ml-1 in a second declaration (both resolved -> still deduplicated in usage lists).
      createAttackDeclaredEvent(GAME_ID, 4, 1, 'p1', 'e2', ['ml-1'], 7, []),
      createAttackResolvedEvent(
        GAME_ID,
        5,
        1,
        'p1',
        'e2',
        'ml-1',
        8,
        7,
        true,
        'left_arm',
        5,
        3,
      ),
      // Multi-shot AMS (two interceptions on same mount in same turn).
      createAMSInterceptionEvent(
        GAME_ID,
        6,
        1,
        makeAmsPayload({
          defenderId: 'spotter',
          targetId: 'spotter',
          amsWeaponId: 'ams-1',
        }),
      ),
      createAMSInterceptionEvent(
        GAME_ID,
        7,
        1,
        makeAmsPayload({
          defenderId: 'spotter',
          targetId: 'spotter',
          amsWeaponId: 'ams-1',
        }),
      ),
    ];

    expect(deriveTurnWeaponUsage(events, 1, 'p1')).toEqual({
      offensiveWeaponIds: ['ml-1'],
      amsWeaponIds: [],
      attackedThisTurn: true,
      effectiveWeaponsFiredThisTurn: ['ml-1'],
    });

    expect(
      deriveTurnWeaponUsage(events, 1, 'spotter', {
        weaponsFiredThisTurn: ['ams-1', 'ams-1'],
      }),
    ).toEqual({
      offensiveWeaponIds: [],
      amsWeaponIds: ['ams-1'],
      attackedThisTurn: false,
      effectiveWeaponsFiredThisTurn: ['ams-1'],
    });
  });

  it('enforces strict turn boundaries for declarations, resolutions, rejections, and AMS', () => {
    const events: readonly IGameEvent[] = [
      // Turn 1 offensive fire + AMS on spotter.
      createAttackDeclaredEvent(GAME_ID, 1, 1, 'p1', 'e1', ['ml-1'], 7, []),
      createAttackResolvedEvent(
        GAME_ID,
        2,
        1,
        'p1',
        'e1',
        'ml-1',
        8,
        7,
        true,
        'center_torso',
        5,
        3,
      ),
      createAMSInterceptionEvent(
        GAME_ID,
        3,
        1,
        makeAmsPayload({
          defenderId: 'spotter',
          targetId: 'spotter',
          amsWeaponId: 'ams-1',
        }),
      ),
      // Turn 2 rejection must NOT affect Turn 1; Turn 2 has its own declaration for p2 only.
      createAttackInvalidEvent(GAME_ID, 4, 2, 'p1', 'e1', 'OutOfAmmo', 'ml-1'),
      createAttackDeclaredEvent(GAME_ID, 5, 2, 'p2', 'e1', ['ppc-1'], 7, []),
    ];

    expect(deriveTurnWeaponUsage(events, 1, 'p1')).toEqual({
      offensiveWeaponIds: ['ml-1'],
      amsWeaponIds: [],
      attackedThisTurn: true,
      effectiveWeaponsFiredThisTurn: ['ml-1'],
    });
    expect(deriveTurnWeaponUsage(events, 2, 'p1')).toEqual({
      offensiveWeaponIds: [],
      amsWeaponIds: [],
      attackedThisTurn: false,
      effectiveWeaponsFiredThisTurn: [],
    });
    expect(deriveTurnWeaponUsage(events, 2, 'spotter')).toEqual({
      offensiveWeaponIds: [],
      amsWeaponIds: [],
      attackedThisTurn: false,
      effectiveWeaponsFiredThisTurn: [],
    });
    expect(deriveTurnWeaponUsage(events, 2, 'p2')).toEqual({
      offensiveWeaponIds: ['ppc-1'],
      amsWeaponIds: [],
      attackedThisTurn: true,
      effectiveWeaponsFiredThisTurn: ['ppc-1'],
    });
  });

  it('preserves state-only synthetic fixtures while subtracting event-proven AMS mounts', () => {
    // Pure state-only fixture with empty events (e.g. SimulationRunner or legacy unit test).
    expect(
      deriveTurnWeaponUsage([], 1, 'p1', {
        weaponsFiredThisTurn: ['ml-1', 'ml-1'],
      }),
    ).toEqual({
      offensiveWeaponIds: [],
      amsWeaponIds: [],
      attackedThisTurn: true,
      effectiveWeaponsFiredThisTurn: ['ml-1'],
    });

    // Residual state weapon alongside event-recorded AMS mount.
    const amsOnlyEvent = createAMSInterceptionEvent(
      GAME_ID,
      1,
      1,
      makeAmsPayload({
        defenderId: 'p1',
        targetId: 'p1',
        amsWeaponId: 'ams-1',
      }),
    );
    expect(
      deriveTurnWeaponUsage([amsOnlyEvent], 1, 'p1', {
        weaponsFiredThisTurn: ['ams-1', 'legacy-ml-1'],
      }),
    ).toEqual({
      offensiveWeaponIds: [],
      amsWeaponIds: ['ams-1'],
      attackedThisTurn: true,
      effectiveWeaponsFiredThisTurn: ['ams-1', 'legacy-ml-1'],
    });
  });
});

describe('deriveTurnWeaponUsageForAllUnits (single-traversal spotter projection)', () => {
  it('projects offensive and AMS usage for all units in one turn matching deriveTurnWeaponUsage', () => {
    const events: readonly IGameEvent[] = [
      // Turn 1 noise that must be ignored on Turn 2.
      createAttackDeclaredEvent(
        GAME_ID,
        1,
        1,
        'spotter-idle',
        'e1',
        ['old-ml'],
        7,
        [],
      ),
      // Turn 2: spotter-attacking declares offensively; spotter-ams only intercepts;
      // spotter-rejected had OutOfAmmo; spotter-state-only has residual state fire.
      createAttackDeclaredEvent(
        GAME_ID,
        2,
        2,
        'spotter-attacking',
        'e1',
        ['ml-1'],
        7,
        [],
      ),
      createAttackDeclaredEvent(
        GAME_ID,
        3,
        2,
        'spotter-rejected',
        'e1',
        ['ac20-1'],
        7,
        [],
      ),
      createAttackInvalidEvent(
        GAME_ID,
        4,
        2,
        'spotter-rejected',
        'e1',
        'OutOfAmmo',
        'ac20-1',
      ),
      createAMSInterceptionEvent(
        GAME_ID,
        5,
        2,
        makeAmsPayload({
          defenderId: 'spotter-ams',
          targetId: 'spotter-ams',
          amsWeaponId: 'ams-1',
        }),
      ),
    ];

    const units: Readonly<
      Record<string, Pick<IUnitGameState, 'weaponsFiredThisTurn'>>
    > = {
      'spotter-idle': { weaponsFiredThisTurn: [] },
      'spotter-attacking': { weaponsFiredThisTurn: [] },
      'spotter-rejected': { weaponsFiredThisTurn: [] },
      'spotter-ams': { weaponsFiredThisTurn: ['ams-1'] },
      'spotter-state-only': { weaponsFiredThisTurn: ['synthetic-ml-1'] },
    };

    const summary = deriveTurnWeaponUsageForAllUnits(events, 2, units);

    expect(summary.turn).toBe(2);
    expect([...summary.attackingUnitIds].sort()).toEqual([
      'spotter-attacking',
      'spotter-state-only',
    ]);
    expect(summary.offensiveWeaponIdsByUnit).toEqual({
      'spotter-attacking': ['ml-1'],
    });
    expect(summary.amsWeaponIdsByUnit).toEqual({
      'spotter-ams': ['ams-1'],
    });

    for (const [unitId, unitState] of Object.entries(units)) {
      expect(summary.byUnit[unitId]).toEqual(
        deriveTurnWeaponUsage(events, 2, unitId, unitState),
      );
    }
  });

  it('works with events only when units map is omitted', () => {
    const events: readonly IGameEvent[] = [
      createAttackDeclaredEvent(GAME_ID, 1, 1, 'p1', 'e1', ['ml-1'], 7, []),
      createAMSInterceptionEvent(
        GAME_ID,
        2,
        1,
        makeAmsPayload({
          defenderId: 'p2',
          targetId: 'p2',
          amsWeaponId: 'ams-1',
        }),
      ),
    ];

    const summary = deriveTurnWeaponUsageForAllUnits(events, 1);

    expect(summary.attackingUnitIds.has('p1')).toBe(true);
    expect(summary.attackingUnitIds.has('p2')).toBe(false);
    expect(summary.byUnit['p1']).toEqual(
      deriveTurnWeaponUsage(events, 1, 'p1'),
    );
    expect(summary.byUnit['p2']).toEqual(
      deriveTurnWeaponUsage(events, 1, 'p2'),
    );
  });
});

describe('resolveEventsForState and lifecycle resolvedHeat', () => {
  it('resolves explicit events first, falls back to fold revision, and returns empty for unstamped or NOT_FOLDED states', () => {
    let session = createGameSession(makeConfig(), makeUnits());
    session = startGame(session, GameSide.Player);
    session = rollInitiative(session, GameSide.Player, () => 3);
    session = advancePhase(session); // Movement
    session = advancePhase(session); // WeaponAttack
    session = declareAttack(
      session,
      'p1',
      'e1',
      [
        {
          weaponId: 'ml-1',
          weaponName: 'Medium Laser',
          damage: 5,
          heat: 3,
          category: WeaponCategory.ENERGY,
          minRange: 0,
          shortRange: 3,
          mediumRange: 6,
          longRange: 9,
          isCluster: false,
        },
      ],
      6,
      RangeBracket.Short,
    );

    const foldedState = session.currentState;
    // Original state remains unmodified (no weaponsFiredThisTurn reducer pollution).
    expect(foldedState.units['p1']!.weaponsFiredThisTurn).toEqual([]);
    expect(
      deriveState(session.id, session.events).units['p1']!.weaponsFiredThisTurn,
    ).toEqual([]);

    // Explicit events win (even if explicitly empty).
    expect(resolveEventsForState(foldedState, [])).toEqual([]);

    // Folded state (stamped by appendEvent) resolves its events via WeakMap without mutating IGameState.
    const resolvedFromFold = resolveEventsForState(foldedState);
    expect(resolvedFromFold).toHaveLength(session.events.length);
    expect(
      deriveTurnWeaponUsage(
        resolvedFromFold,
        foldedState.turn,
        'p1',
        foldedState.units['p1'],
      ),
    ).toEqual({
      offensiveWeaponIds: ['ml-1'],
      amsWeaponIds: [],
      attackedThisTurn: true,
      effectiveWeaponsFiredThisTurn: ['ml-1'],
    });

    // Null / undefined state returns empty array when no explicit events are passed.
    expect(resolveEventsForState(null)).toEqual([]);
    expect(resolveEventsForState(undefined)).toEqual([]);

    // Unstamped clone (e.g. JSON roundtrip) returns empty array.
    const clonedState = JSON.parse(JSON.stringify(foldedState)) as IGameState;
    expect(resolveEventsForState(clonedState)).toEqual([]);

    // NOT_FOLDED state returns empty array.
    const gmState = JSON.parse(JSON.stringify(foldedState)) as IGameState;
    markNotFolded(gmState);
    expect(resolveEventsForState(gmState)).toEqual([]);
  });

  it('captures finite resolvedHeat on matched IDeclaredWeaponLifecycleSlot entries and ignores non-finite/unmatched heat', () => {
    const events: readonly IGameEvent[] = [
      createAttackDeclaredEvent(
        GAME_ID,
        1,
        1,
        'p1',
        'e1',
        ['ml-1', 'streak-1', 'nan-1', 'pending-1'],
        7,
        [],
      ),
      createAttackResolvedEvent(
        GAME_ID,
        2,
        1,
        'p1',
        'e1',
        'ml-1',
        8,
        7,
        true,
        'center_torso',
        5,
        3,
      ),
      createAttackResolvedEvent(
        GAME_ID,
        3,
        1,
        'p1',
        'e1',
        'streak-1',
        2,
        7,
        false,
        undefined,
        undefined,
        0,
      ),
      createAttackResolvedEvent(
        GAME_ID,
        4,
        1,
        'p1',
        'e1',
        'nan-1',
        8,
        7,
        true,
        'center_torso',
        5,
        Number.NaN,
      ),
    ];

    const lifecycle = analyzeTurnAttackLifecycle(events, 1);
    const slots = lifecycle.declarations[0]!.slots;

    expect(slots[0]!.resolvedHeat).toBe(3);
    expect(slots[1]!.resolvedHeat).toBe(0);
    expect(slots[2]!.resolvedHeat).toBeUndefined();
    expect(slots[3]!.resolvedHeat).toBeUndefined();
  });
});
