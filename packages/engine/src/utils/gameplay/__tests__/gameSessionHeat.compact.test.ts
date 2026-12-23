/**
 * Phase 2 — Compact `AttackDeclared` firing heat fallback (A9e) & legacy controls.
 *
 * Verifies that `resolveHeatPhase` (`gameSessionHeat.sources.ts`) accumulates
 * firing heat for compact `AttackDeclared` logs (where `weaponAttacks` is
 * omitted, e.g. `SimulationRunner` / v1 compact schema) from matching paired
 * `AttackResolved.payload.heat` slots ONLY — without inventing heat for
 * unresolved compact slots, without double-charging enriched declarations, and
 * while excluding resolution-rejected shots and preserving Streak 0-heat misses.
 *
 * Pinned MegaMek reference (`config/reference-policy/derivation.json`
 * `goalPins.megamek = 48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - Impossible / rejected shots generate no heat; normal misses generate heat:
 *   `megamek/src/megamek/common/weapons/handlers/WeaponHandler.java:982-988,1039-1042,2075-2094`.
 * - Streak miss generates no heat (while still marking weapon used for physical):
 *   `megamek/src/megamek/common/weapons/handlers/StreakHandler.java:181-185,195-199`.
 */

import type {
  IGameConfig,
  IGameEvent,
  IGameSession,
  IGameUnit,
  IHeatPayload,
  IWeaponAttack,
} from '@/types/gameplay';

import {
  GameEventType,
  GameSide,
  RangeBracket,
  WeaponCategory,
} from '@/types/gameplay';
import { logger } from '@/utils/logger';

import { type DiceRoller } from '../diceTypes';
import {
  createAttackDeclaredEvent,
  createAttackInvalidEvent,
  createAttackLockedEvent,
  createAttackResolvedEvent,
} from '../gameEvents';
import {
  advancePhase,
  createGameSession,
  declareAttack,
  lockAttack,
  resolveHeatPhase,
  rollInitiative,
  startGame,
} from '../gameSession';
import { appendEvent } from '../gameSessionCore';
import { WEAPON_QUIRK_IDS } from '../quirkModifiers';

const fixedRoller: DiceRoller = () => ({
  dice: [6, 6],
  total: 12,
  isSnakeEyes: false,
  isBoxcars: true,
});

function makeConfig(): IGameConfig {
  return {
    mapRadius: 10,
    turnLimit: 0,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
}

function makeUnits(options?: {
  readonly weaponQuirks?: Readonly<Record<string, readonly string[]>>;
}): readonly IGameUnit[] {
  return [
    {
      id: 'p1',
      name: 'Atlas',
      side: GameSide.Player,
      unitRef: 'atlas-as7-d',
      pilotRef: 'pilot-p1',
      gunnery: 4,
      piloting: 5,
      heatSinks: 0,
      ...(options?.weaponQuirks ? { weaponQuirks: options.weaponQuirks } : {}),
    },
    {
      id: 'e1',
      name: 'Marauder',
      side: GameSide.Opponent,
      unitRef: 'marauder-mad-3r',
      pilotRef: 'pilot-e1',
      gunnery: 4,
      piloting: 5,
      heatSinks: 10,
    },
  ];
}

function setupWeaponAttackSession(options?: {
  readonly weaponQuirks?: Readonly<Record<string, readonly string[]>>;
}): IGameSession {
  let session = createGameSession(makeConfig(), makeUnits(options));
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 3);
  session = advancePhase(session); // Movement
  session = advancePhase(session); // WeaponAttack
  return session;
}

function advanceToHeatPhase(session: IGameSession): IGameSession {
  let next = advancePhase(session); // PhysicalAttack
  next = advancePhase(next); // Heat
  return next;
}

function advanceHeatToNextTurnWeaponAttack(
  session: IGameSession,
): IGameSession {
  let next = advancePhase(session); // End
  next = advancePhase(next); // Next turn Initiative
  next = rollInitiative(next, GameSide.Player, () => 3);
  next = advancePhase(next); // Movement
  next = advancePhase(next); // WeaponAttack
  return next;
}

function firingHeatFor(
  session: IGameSession,
  unitId: string,
  turn: number = session.currentState.turn,
): number {
  return session.events
    .filter(
      (event) =>
        event.type === GameEventType.HeatGenerated &&
        event.turn === turn &&
        event.actorId === unitId,
    )
    .map((event) => event.payload as IHeatPayload)
    .filter((payload) => payload.source === 'firing')
    .reduce((sum, payload) => sum + payload.amount, 0);
}

function makeEnrichedMediumLaser(weaponId = 'ml-1'): IWeaponAttack {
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
  };
}

describe('A9e — compact AttackDeclared firing heat from matching AttackResolved payloads', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('accumulates firing heat from paired AttackResolved.payload.heat without warning for compact hits and misses', () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    let session = setupWeaponAttackSession();

    // Compact AttackDeclared (weaponAttacks omitted, matching SimulationRunner v1 logs).
    session = appendEvent(
      session,
      createAttackDeclaredEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        ['ml-1', 'ppc-1'],
        7,
        [],
      ),
    );
    // ml-1 hit (heat 3), ppc-1 normal miss (heat 10).
    session = appendEvent(
      session,
      createAttackResolvedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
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
    );
    session = appendEvent(
      session,
      createAttackResolvedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        'ppc-1',
        2,
        7,
        false,
        undefined,
        undefined,
        10,
      ),
    );

    session = advanceToHeatPhase(session);
    const resolved = resolveHeatPhase(session, fixedRoller);

    expect(firingHeatFor(resolved, 'p1')).toBe(13);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('keeps Streak miss (resolvedHeat: 0) at 0 heat even with weapon cooling quirks', () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    let session = setupWeaponAttackSession({
      weaponQuirks: {
        'streak-srm-2-1': [
          WEAPON_QUIRK_IDS.IMPROVED_COOLING,
          WEAPON_QUIRK_IDS.POOR_COOLING,
        ],
        'ml-1': [WEAPON_QUIRK_IDS.IMPROVED_COOLING],
        'ppc-1': [WEAPON_QUIRK_IDS.POOR_COOLING],
      },
    });

    session = appendEvent(
      session,
      createAttackDeclaredEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        ['streak-srm-2-1', 'ml-1', 'ppc-1'],
        7,
        [],
      ),
    );
    // Streak miss -> 0 heat (must NOT gain quirk heat).
    session = appendEvent(
      session,
      createAttackResolvedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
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
    );
    // ml-1 base 3 with improved_cooling -> 2.
    session = appendEvent(
      session,
      createAttackResolvedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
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
    );
    // ppc-1 base 10 with poor_cooling -> 11.
    session = appendEvent(
      session,
      createAttackResolvedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        'ppc-1',
        8,
        7,
        true,
        'center_torso',
        10,
        10,
      ),
    );

    session = advanceToHeatPhase(session);
    const resolved = resolveHeatPhase(session, fixedRoller);

    expect(firingHeatFor(resolved, 'p1')).toBe(13);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('excludes rejected compact slots and emits no warning when every slot is resolved or rejected', () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    let session = setupWeaponAttackSession();

    session = appendEvent(
      session,
      createAttackDeclaredEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        ['ac20-1', 'ml-1'],
        7,
        [],
      ),
    );
    session = appendEvent(
      session,
      createAttackLockedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
      ),
    );
    session = appendEvent(
      session,
      createAttackInvalidEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        'OutOfAmmo',
        'ac20-1',
      ),
    );
    session = appendEvent(
      session,
      createAttackInvalidEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        'WeaponDestroyed',
        'ml-1',
      ),
    );
    // Whole-attack resolution SameHex rejection on a second compact declaration.
    session = appendEvent(
      session,
      createAttackDeclaredEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        ['ppc-1'],
        7,
        [],
      ),
    );
    session = appendEvent(
      session,
      createAttackInvalidEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        'SameHex',
      ),
    );

    session = advanceToHeatPhase(session);
    const resolved = resolveHeatPhase(session, fixedRoller);

    expect(firingHeatFor(resolved, 'p1')).toBe(0);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('never invents heat and warns only for genuinely unresolved compact slots', () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    let session = setupWeaponAttackSession();

    // Two compact weapons: ml-1 resolves with heat 3; ml-2 remains unresolved.
    session = appendEvent(
      session,
      createAttackDeclaredEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        ['ml-1', 'ml-2'],
        7,
        [],
      ),
    );
    session = appendEvent(
      session,
      createAttackResolvedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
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
    );

    session = advanceToHeatPhase(session);
    const resolved = resolveHeatPhase(session, fixedRoller);

    expect(firingHeatFor(resolved, 'p1')).toBe(3);
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it('handles duplicate compact weapon IDs per slot and ignores orphan/extra AttackResolved without double charging', () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    let session = setupWeaponAttackSession();

    // Two slots for the same weaponId; first rejected OutOfAmmo, second resolved (heat 3),
    // followed by an extra orphan AttackResolved (heat 3) that must NOT be charged.
    session = appendEvent(
      session,
      createAttackDeclaredEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        ['uac-5-1', 'uac-5-1'],
        7,
        [],
      ),
    );
    session = appendEvent(
      session,
      createAttackInvalidEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        'OutOfAmmo',
        'uac-5-1',
      ),
    );
    session = appendEvent(
      session,
      createAttackResolvedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        'uac-5-1',
        9,
        7,
        true,
        'center_torso',
        5,
        3,
      ),
    );
    session = appendEvent(
      session,
      createAttackResolvedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        'uac-5-1',
        9,
        7,
        true,
        'center_torso',
        5,
        3,
      ),
    );

    session = advanceToHeatPhase(session);
    const resolved = resolveHeatPhase(session, fixedRoller);

    expect(firingHeatFor(resolved, 'p1')).toBe(3);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('preserves enriched AttackDeclared without double charging and honors turn boundaries', () => {
    let session = setupWeaponAttackSession();

    // Turn 1: enriched AttackDeclared + matching AttackResolved (must charge 3 ONCE, never 6).
    session = declareAttack(
      session,
      'p1',
      'e1',
      [makeEnrichedMediumLaser('ml-1')],
      6,
      RangeBracket.Short,
    );
    session = lockAttack(session, 'p1');
    session = appendEvent(
      session,
      createAttackResolvedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        'ml-1',
        8,
        6,
        true,
        'center_torso',
        5,
        3,
      ),
    );

    session = advanceToHeatPhase(session);
    session = resolveHeatPhase(session, fixedRoller);
    expect(firingHeatFor(session, 'p1', 1)).toBe(3);

    // Turn 2: no declarations -> Turn 1 compact/enriched heat must NOT bleed into Turn 2.
    session = advanceHeatToNextTurnWeaponAttack(session);
    // Compact declaration with actorId omitted (only payload.attackerId present).
    const compactWithoutActorId: IGameEvent = {
      ...createAttackDeclaredEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        ['ppc-1'],
        7,
        [],
      ),
      actorId: undefined,
    };
    session = appendEvent(session, compactWithoutActorId);
    session = appendEvent(
      session,
      createAttackResolvedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'p1',
        'e1',
        'ppc-1',
        9,
        7,
        true,
        'center_torso',
        10,
        10,
      ),
    );

    session = advanceToHeatPhase(session);
    session = resolveHeatPhase(session, fixedRoller);
    expect(firingHeatFor(session, 'p1', 2)).toBe(10);
  });
});
