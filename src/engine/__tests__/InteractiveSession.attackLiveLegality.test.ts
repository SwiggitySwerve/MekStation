/**
 * Phase 2 live attack legality tests (A1, A2, A5, A6e).
 *
 * Exercises public interactive human, volley, and interactive AI attack paths
 * (`applyInteractiveSessionAttack`, `declareInteractiveSessionAttackGroup`,
 * `applyInteractiveSessionVolley`, `runInteractiveSessionAITurn`, and
 * `buildWeaponAttacks`) against event-sourced unit state.
 *
 * Pinned MegaMek reference (`config/reference-policy/derivation.json`
 * `goalPins.megamek` = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - Attacker operability (A2): `ComputeToHitIsImpossible.java:267-269`,
 *   `Entity.java:2296-2303`, `Mounted.java:1449-1453`.
 * - Per-mounted-equipment legality (A1, A6e): `ComputeToHitIsImpossible.java:1983-1992`,
 *   `Mounted.java:763-771,836-849,1438-1446`, `Entity.java:13871-13943`.
 * - Per-weapon indirect LOS gate (A5): `ComputeToHit.java:169,412-477`,
 *   `ComputeToHitIsImpossible.java:532-535`.
 */

import { describe, expect, it, jest } from '@jest/globals';

import type { IAttackEvent } from '@/simulation/ai/AIPlayerEvents';
import type { BotPlayer } from '@/simulation/ai/BotPlayer';
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
  IGameSession,
  IHexGrid,
} from '@/types/gameplay';

import { Facing, GameEventType, GameSide, LockState } from '@/types/gameplay';
import {
  applyLiveWeaponLegalityToWeapons,
  getLiveWeaponLegality,
} from '@/utils/gameplay/attackLegality';
import {
  createCriticalHitResolvedEvent,
  createDamageAppliedEvent,
  createPilotHitEvent,
  createShutdownCheckEvent,
  createUnitDestroyedEvent,
  createUnitEjectedEvent,
  createUnitRetreatedEvent,
} from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSession';
import {
  buildWeaponAttack,
  buildWeaponAttacks,
} from '@/utils/gameplay/weaponAttackBuilder';
import { attackerArcContextFromUnitState } from '@/utils/gameplay/weaponMountFiringArc';
import { logger } from '@/utils/logger';

import {
  applyInteractiveSessionAttack,
  applyInteractiveSessionVolley,
  declareInteractiveSessionAttackGroup,
} from '../InteractiveSession.actions';
import {
  classifyInteractiveAttackWeapons,
  initialAttackInvalidSession,
} from '../InteractiveSession.actions.attackValidation';
import {
  runInteractiveSessionAITurn,
  type IInteractiveSessionAIContext,
} from '../InteractiveSession.ai';
import {
  makeMediumLaser,
  makeUac5,
  makeLrm10,
  makeGrid,
  newEvents,
  buildWeaponAttackSession,
  makeStandardCombatSession,
} from './attackSessionFixtures';

function makeAIContext(options: {
  readonly getSession: () => IGameSession;
  readonly setSession: (s: IGameSession) => void;
  readonly side: GameSide;
  readonly weaponsByUnit: Map<string, readonly IWeapon[]>;
  readonly grid: IHexGrid;
  readonly botPlayer: BotPlayer;
}): IInteractiveSessionAIContext {
  return {
    side: options.side,
    getSession: options.getSession,
    setSession: options.setSession,
    appendAndPersistEvent: (event) => {
      options.setSession(appendEvent(options.getSession(), event));
    },
    weaponsByUnit: options.weaponsByUnit,
    movementByUnit: new Map(),
    gunneryByUnit: new Map(),
    pilotingByUnit: new Map(),
    tonnageByUnit: new Map(),
    grid: options.grid,
    botPlayer: options.botPlayer,
  };
}

describe('A2 — live attacker operability and on-field targets', () => {
  const grid = makeGrid(8);
  const ml1 = makeMediumLaser('ml-1', { location: 'right_arm' });
  const ml2 = makeMediumLaser('ml-2', { location: 'left_arm' });
  const weaponsByUnit = new Map<string, readonly IWeapon[]>([
    ['p1', [ml1]],
    ['p2', [ml2]],
    ['e1', [makeMediumLaser('e1-ml-1')]],
    ['e2', [makeMediumLaser('e2-ml-1')]],
  ]);

  const inoperableCases: readonly {
    readonly label: string;
    readonly mutate: (session: IGameSession) => IGameSession;
    readonly onTurn1?: boolean;
  }[] = [
    {
      label: 'shutdown',
      mutate: (s) =>
        appendEvent(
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
        ),
    },
    {
      label: 'pilotUnconscious',
      mutate: (s) =>
        appendEvent(
          s,
          createPilotHitEvent(
            s.id,
            s.events.length,
            s.currentState.turn,
            s.currentState.phase,
            'p1',
            1,
            1,
            'head_hit',
            true,
            false,
          ),
        ),
    },
    {
      label: 'hasRetreated',
      mutate: (s) =>
        appendEvent(
          s,
          createUnitRetreatedEvent(
            s.id,
            s.events.length,
            s.currentState.turn,
            s.currentState.phase,
            'p1',
            'south',
          ),
        ),
    },
    {
      label: 'hasEjected (prior phase, lockState reset on next turn)',
      onTurn1: true,
      mutate: (s) =>
        appendEvent(
          s,
          createUnitEjectedEvent(
            s.id,
            s.events.length,
            s.currentState.turn,
            s.currentState.phase,
            'p1',
            'player_declared',
          ),
        ),
    },
    {
      label: 'destroyed',
      mutate: (s) =>
        appendEvent(
          s,
          createUnitDestroyedEvent(
            s.id,
            s.events.length,
            s.currentState.turn,
            s.currentState.phase,
            'p1',
            'ct_destroyed',
          ),
        ),
    },
  ];

  it.each(inoperableCases)(
    'rejects interactive human attack when attacker is $label while legal sibling fires',
    ({ mutate, onTurn1 }) => {
      let session = makeStandardCombatSession(onTurn1 ? mutate : undefined);
      if (!onTurn1) session = mutate(session);

      // Negative: inoperable attacker p1 must be rejected and not locked.
      const rejected = applyInteractiveSessionAttack({
        session,
        weaponsByUnit,
        attackerId: 'p1',
        targetId: 'e1',
        weaponIds: ['ml-1'],
        grid,
      });
      const rejectedEvents = newEvents(session, rejected);
      expect(
        rejectedEvents.some((e) => e.type === GameEventType.AttackDeclared),
      ).toBe(false);
      expect(
        rejectedEvents.some((e) => e.type === GameEventType.AttackLocked),
      ).toBe(false);
      const invalid = rejectedEvents.find(
        (e) => e.type === GameEventType.AttackInvalid,
      )?.payload as IAttackInvalidPayload | undefined;
      expect(invalid?.reason).toBe('InvalidTarget');

      // Legal sibling: operational p2 on the same side declares and locks cleanly.
      const legal = applyInteractiveSessionAttack({
        session,
        weaponsByUnit,
        attackerId: 'p2',
        targetId: 'e1',
        weaponIds: ['ml-2'],
        grid,
      });
      const legalEvents = newEvents(session, legal);
      expect(
        legalEvents.some((e) => e.type === GameEventType.AttackDeclared),
      ).toBe(true);
      expect(legal.currentState.units.p2.lockState).toBe(LockState.Locked);
    },
  );

  it.each(inoperableCases)(
    'skips inoperable AI attacker ($label) in runInteractiveSessionAITurn while legal sibling fires',
    ({ mutate, onTurn1 }) => {
      let session = makeStandardCombatSession(onTurn1 ? mutate : undefined);
      if (!onTurn1) session = mutate(session);

      const playAttackPhase = jest.fn(
        (attacker: {
          unitId: string;
          weapons: readonly IWeapon[];
        }): IAttackEvent => ({
          type: GameEventType.AttackDeclared,
          payload: {
            attackerId: attacker.unitId,
            targetId: 'e1',
            weapons: attacker.weapons.map((w) => w.id),
          },
        }),
      );
      const botPlayer = {
        evaluateRetreat: jest.fn(() => null),
        playAttackPhase,
      } as unknown as BotPlayer;

      runInteractiveSessionAITurn(
        makeAIContext({
          getSession: () => session,
          setSession: (next) => {
            session = next;
          },
          side: GameSide.Player,
          weaponsByUnit,
          grid,
          botPlayer,
        }),
      );

      const declaredAttackers = session.events
        .filter((e) => e.type === GameEventType.AttackDeclared)
        .map((e) => (e.payload as IAttackDeclaredPayload).attackerId);
      expect(declaredAttackers).toEqual(['p2']);
      expect(playAttackPhase).toHaveBeenCalledTimes(1);
      expect(playAttackPhase).toHaveBeenCalledWith(
        expect.objectContaining({ unitId: 'p2' }),
        expect.any(Array),
        undefined,
        grid,
      );
    },
  );

  it('excludes retreated and ejected enemies from Interactive AI target list and interactive declarations', () => {
    let session = makeStandardCombatSession();
    session = appendEvent(
      session,
      createUnitRetreatedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        session.currentState.phase,
        'e1',
        'north',
      ),
    );

    // Human targeting retreated enemy e1 is rejected.
    const rejected = applyInteractiveSessionAttack({
      session,
      weaponsByUnit,
      attackerId: 'p1',
      targetId: 'e1',
      weaponIds: ['ml-1'],
      grid,
    });
    const invalid = newEvents(session, rejected).find(
      (e) => e.type === GameEventType.AttackInvalid,
    )?.payload as IAttackInvalidPayload | undefined;
    expect(invalid?.reason).toBe('InvalidTarget');
    expect(
      newEvents(session, rejected).some(
        (e) => e.type === GameEventType.AttackDeclared,
      ),
    ).toBe(false);

    // Interactive AI enemy list excludes retreated e1 and keeps live sibling e2.
    const playAttackPhase = jest.fn(() => null);
    let aiSession = session;
    runInteractiveSessionAITurn(
      makeAIContext({
        getSession: () => aiSession,
        setSession: (next) => {
          aiSession = next;
        },
        side: GameSide.Player,
        weaponsByUnit,
        grid,
        botPlayer: {
          evaluateRetreat: jest.fn(() => null),
          playAttackPhase,
        } as unknown as BotPlayer,
      }),
      'p1',
    );
    expect(playAttackPhase).toHaveBeenCalledWith(
      expect.objectContaining({ unitId: 'p1' }),
      [expect.objectContaining({ unitId: 'e2' })],
      undefined,
      grid,
    );
  });
});

describe('A1 — live per-mounted-equipment legality (destroyed, location destroyed, jammed)', () => {
  const grid = makeGrid(8);

  it('rejects crit-destroyed weapon alone with WeaponDestroyed and fires only legal sibling in mixed volley', () => {
    const ml1 = makeMediumLaser('ml-1', { location: 'right_arm' });
    const ml2 = makeMediumLaser('ml-2', { location: 'left_arm' });
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['p1', [ml1, ml2]],
      ['e1', [makeMediumLaser('e1-ml-1')]],
    ]);

    let session = makeStandardCombatSession();
    session = appendEvent(
      session,
      createCriticalHitResolvedEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        phase: session.currentState.phase,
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
    expect(
      session.currentState.units.p1.componentDamage?.weaponsDestroyed,
    ).toContain('ml-1');

    // Sole destroyed weapon -> WeaponDestroyed, not declared, not locked.
    const solo = applyInteractiveSessionAttack({
      session,
      weaponsByUnit,
      attackerId: 'p1',
      targetId: 'e1',
      weaponIds: ['ml-1'],
      grid,
    });
    const soloInvalid = newEvents(session, solo).find(
      (e) => e.type === GameEventType.AttackInvalid,
    )?.payload as IAttackInvalidPayload | undefined;
    expect(soloInvalid?.reason).toBe('WeaponDestroyed');
    expect(soloInvalid?.weaponId).toBe('ml-1');
    expect(
      newEvents(session, solo).some(
        (e) => e.type === GameEventType.AttackDeclared,
      ),
    ).toBe(false);
    expect(solo.currentState.units.p1.lockState).not.toBe(LockState.Locked);

    // Mixed volley [ml-1, ml-2] -> drops ml-1, fires ONLY legal sibling ml-2.
    const mixed = applyInteractiveSessionAttack({
      session,
      weaponsByUnit,
      attackerId: 'p1',
      targetId: 'e1',
      weaponIds: ['ml-1', 'ml-2'],
      grid,
    });
    const declared = newEvents(session, mixed).find(
      (e) => e.type === GameEventType.AttackDeclared,
    )?.payload as IAttackDeclaredPayload | undefined;
    expect(declared?.weapons).toEqual(['ml-2']);
    expect(declared?.weaponAttacks?.map((w) => w.weaponId)).toEqual(['ml-2']);
  });

  it('rejects weapons in destroyed locations (including location aliases and side-torso arm cascade) while intact sibling fires', () => {
    const mlRightArm = makeMediumLaser('ml-ra', { location: 'RA' });
    const mlLeftArm = makeMediumLaser('ml-la', { location: 'left_arm' });
    const mlCenter = makeMediumLaser('ml-ct', { location: 'center_torso' });
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['p1', [mlRightArm, mlLeftArm, mlCenter]],
      ['e1', [makeMediumLaser('e1-ml-1')]],
    ]);

    let session = makeStandardCombatSession();
    // Destroy right_arm directly and left_torso (which cascades to left_arm).
    session = appendEvent(
      session,
      createDamageAppliedEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        phase: session.currentState.phase,
        unitId: 'p1',
        location: 'right_arm',
        damage: 30,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
    );
    session = appendEvent(
      session,
      createDamageAppliedEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        phase: session.currentState.phase,
        unitId: 'p1',
        location: 'left_torso',
        damage: 40,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
    );

    const soloRa = applyInteractiveSessionAttack({
      session,
      weaponsByUnit,
      attackerId: 'p1',
      targetId: 'e1',
      weaponIds: ['ml-ra'],
      grid,
    });
    const soloInvalid = newEvents(session, soloRa).find(
      (e) => e.type === GameEventType.AttackInvalid,
    )?.payload as IAttackInvalidPayload | undefined;
    expect(soloInvalid?.reason).toBe('WeaponDestroyed');
    expect(soloInvalid?.weaponId).toBe('ml-ra');

    const mixed = applyInteractiveSessionAttack({
      session,
      weaponsByUnit,
      attackerId: 'p1',
      targetId: 'e1',
      weaponIds: ['ml-ra', 'ml-la', 'ml-ct'],
      grid,
    });
    const declared = newEvents(session, mixed).find(
      (e) => e.type === GameEventType.AttackDeclared,
    )?.payload as IAttackDeclaredPayload | undefined;
    expect(declared?.weapons).toEqual(['ml-ct']);
  });

  it('rejects weapons recorded in destroyedEquipment via DamageApplied criticals while intact sibling fires', () => {
    const ml1 = makeMediumLaser('ml-1', { location: 'right_arm' });
    const ml2 = makeMediumLaser('ml-2', { location: 'left_arm' });
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['p1', [ml1, ml2]],
      ['e1', [makeMediumLaser('e1-ml-1')]],
    ]);

    let session = makeStandardCombatSession();
    session = appendEvent(
      session,
      createDamageAppliedEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        phase: session.currentState.phase,
        unitId: 'p1',
        location: 'right_arm',
        damage: 5,
        armorRemaining: 0,
        structureRemaining: 5,
        locationDestroyed: false,
        criticals: ['ml-1'],
      }),
    );

    const solo = applyInteractiveSessionAttack({
      session,
      weaponsByUnit,
      attackerId: 'p1',
      targetId: 'e1',
      weaponIds: ['ml-1'],
      grid,
    });
    const soloInvalid = newEvents(session, solo).find(
      (e) => e.type === GameEventType.AttackInvalid,
    )?.payload as IAttackInvalidPayload | undefined;
    expect(soloInvalid?.reason).toBe('WeaponDestroyed');
    expect(soloInvalid?.weaponId).toBe('ml-1');

    const mixed = applyInteractiveSessionAttack({
      session,
      weaponsByUnit,
      attackerId: 'p1',
      targetId: 'e1',
      weaponIds: ['ml-1', 'ml-2'],
      grid,
    });
    const declared = newEvents(session, mixed).find(
      (e) => e.type === GameEventType.AttackDeclared,
    )?.payload as IAttackDeclaredPayload | undefined;
    expect(declared?.weapons).toEqual(['ml-2']);
  });

  it('rejects live jammed weapons with WeaponJammed while unjammed sibling survives across validation, builder, and AI projection', () => {
    const uac1 = makeUac5('uac5-1', { location: 'right_torso' });
    const uac2 = makeUac5('uac5-2', { location: 'left_torso' });
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['p1', [uac1, uac2]],
      ['e1', [makeMediumLaser('e1-ml-1')]],
    ]);

    const session = makeStandardCombatSession();
    const jammedAttacker = {
      ...session.currentState.units.p1,
      jammedWeapons: ['uac5-1'] as const,
    };
    const targetUnit = session.currentState.units.e1;

    // Validation owner rejects sole jammed weapon with WeaponJammed (even if caller omitted attackerUnit from buildWeaponAttacks).
    const soloAttacks = buildWeaponAttacks(['uac5-1'], [uac1, uac2], 'p1');
    const soloInvalidSession = initialAttackInvalidSession({
      input: {
        session,
        weaponsByUnit,
        attackerId: 'p1',
        targetId: 'e1',
        weaponIds: ['uac5-1'],
        grid,
      },
      weaponAttacks: soloAttacks,
      attackerUnit: jammedAttacker,
      targetUnit,
    });
    expect(soloInvalidSession).toBeDefined();
    const soloInvalid = newEvents(session, soloInvalidSession!).find(
      (e) => e.type === GameEventType.AttackInvalid,
    )?.payload as IAttackInvalidPayload | undefined;
    expect(soloInvalid?.reason).toBe('WeaponJammed');
    expect(soloInvalid?.weaponId).toBe('uac5-1');

    // Also produces identical WeaponJammed when builder already filtered out the jammed weapon (post-parent-splice path).
    const postSpliceSoloAttacks = buildWeaponAttacks(
      ['uac5-1'],
      [uac1, uac2],
      'p1',
      undefined,
      { attackerUnit: jammedAttacker },
    );
    expect(postSpliceSoloAttacks).toEqual([]);
    const postSpliceInvalidSession = initialAttackInvalidSession({
      input: {
        session,
        weaponsByUnit,
        attackerId: 'p1',
        targetId: 'e1',
        weaponIds: ['uac5-1'],
        grid,
      },
      weaponAttacks: postSpliceSoloAttacks,
      attackerUnit: jammedAttacker,
      targetUnit,
    });
    const postSpliceInvalid = newEvents(
      session,
      postSpliceInvalidSession!,
    ).find((e) => e.type === GameEventType.AttackInvalid)?.payload as
      | IAttackInvalidPayload
      | undefined;
    expect(postSpliceInvalid?.reason).toBe('WeaponJammed');
    expect(postSpliceInvalid?.weaponId).toBe('uac5-1');

    // Mixed volley [uac5-1, uac5-2] drops jammed uac5-1 and keeps unjammed sibling uac5-2.
    const mixedAttacks = buildWeaponAttacks(
      ['uac5-1', 'uac5-2'],
      [uac1, uac2],
      'p1',
    );
    const classified = classifyInteractiveAttackWeapons({
      input: {
        session,
        weaponsByUnit,
        attackerId: 'p1',
        targetId: 'e1',
        weaponIds: ['uac5-1', 'uac5-2'],
        grid,
      },
      weaponAttacks: mixedAttacks,
      attackRange: 2,
      arcContext: attackerArcContextFromUnitState('p1', jammedAttacker),
      attackerUnit: jammedAttacker,
      targetUnit,
      attackerIsRepresentedVehicle: false,
      resolvedTargetHex: targetUnit.position,
    });
    expect(classified.usableWeaponAttacks.map((w) => w.weaponId)).toEqual([
      'uac5-2',
    ]);

    // Builder + AI projection also drop jammed uac5-1 and keep uac5-2.
    expect(
      buildWeaponAttack('uac5-1', [uac1, uac2], 'p1', undefined, {
        attackerUnit: jammedAttacker,
      }),
    ).toBeNull();
    expect(
      buildWeaponAttack('uac5-2', [uac1, uac2], 'p1', undefined, {
        attackerUnit: jammedAttacker,
      })?.weaponId,
    ).toBe('uac5-2');
    const projectedForAI = applyLiveWeaponLegalityToWeapons(jammedAttacker, [
      uac1,
      uac2,
    ]);
    expect(projectedForAI.find((w) => w.id === 'uac5-1')?.destroyed).toBe(true);
    expect(projectedForAI.find((w) => w.id === 'uac5-2')?.destroyed).toBe(
      false,
    );
    expect(getLiveWeaponLegality(uac1, jammedAttacker)).toEqual(
      expect.objectContaining({ legal: false, reason: 'WeaponJammed' }),
    );
  });

  it('propagates live weapon legality to Interactive AI planning and rejects stale bot proposals', () => {
    const ml1 = makeMediumLaser('ml-1', { location: 'right_arm' });
    const ml2 = makeMediumLaser('ml-2', { location: 'center_torso' });
    const ml3 = makeMediumLaser('ml-3', { location: 'left_torso' });
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['p1', [ml1, ml2, ml3]],
      ['e1', [makeMediumLaser('e1-ml-1')]],
    ]);

    let session = makeStandardCombatSession();
    session = appendEvent(
      session,
      createCriticalHitResolvedEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        phase: session.currentState.phase,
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
    session = appendEvent(
      session,
      createDamageAppliedEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        phase: session.currentState.phase,
        unitId: 'p1',
        location: 'left_torso',
        damage: 40,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
    );

    let seenWeapons: readonly IWeapon[] = [];
    const botPlayer = {
      evaluateRetreat: jest.fn(() => null),
      playAttackPhase: jest.fn(
        (attacker: {
          unitId: string;
          weapons: readonly IWeapon[];
        }): IAttackEvent => {
          seenWeapons = attacker.weapons;
          // Stale bot still tries to propose all three weapons (ml-1 crit destroyed, ml-3 left_torso destroyed, ml-2 intact in center_torso).
          return {
            type: GameEventType.AttackDeclared,
            payload: {
              attackerId: attacker.unitId,
              targetId: 'e1',
              weapons: ['ml-1', 'ml-3', 'ml-2'],
            },
          };
        },
      ),
    } as unknown as BotPlayer;

    runInteractiveSessionAITurn(
      makeAIContext({
        getSession: () => session,
        setSession: (next) => {
          session = next;
        },
        side: GameSide.Player,
        weaponsByUnit,
        grid,
        botPlayer,
      }),
      'p1',
    );

    // Bot planning snapshot saw ml-1 (crit) and ml-3 (destroyed left_torso) marked unavailable, ml-2 intact.
    expect(seenWeapons.find((w) => w.id === 'ml-1')?.destroyed).toBe(true);
    expect(seenWeapons.find((w) => w.id === 'ml-3')?.destroyed).toBe(true);
    expect(seenWeapons.find((w) => w.id === 'ml-2')?.destroyed).toBe(false);

    // Authoritative declaration emitted ONLY legal sibling ml-2.
    const declared = session.events.find(
      (e) => e.type === GameEventType.AttackDeclared,
    )?.payload as IAttackDeclaredPayload | undefined;
    expect(declared?.weapons).toEqual(['ml-2']);
  });
});

describe('A6e — duplicate weapon instance IDs', () => {
  const grid = makeGrid(8);
  const ml1 = makeMediumLaser('ml-1', { location: 'right_arm' });
  const ml2 = makeMediumLaser('ml-2', { location: 'left_arm' });
  const weaponsByUnit = new Map<string, readonly IWeapon[]>([
    ['p1', [ml1, ml2]],
    ['e1', [makeMediumLaser('e1-ml-1')]],
    ['e2', [makeMediumLaser('e2-ml-1')]],
  ]);

  it('rejects duplicate weapon instance IDs in applyInteractiveSessionAttack while distinct siblings succeed', () => {
    const session = makeStandardCombatSession();

    const dupSolo = applyInteractiveSessionAttack({
      session,
      weaponsByUnit,
      attackerId: 'p1',
      targetId: 'e1',
      weaponIds: ['ml-1', 'ml-1'],
      grid,
    });
    const dupEvents = newEvents(session, dupSolo);
    expect(dupEvents.some((e) => e.type === GameEventType.AttackDeclared)).toBe(
      false,
    );
    expect(dupSolo.currentState.units.p1.lockState).not.toBe(LockState.Locked);
    const dupInvalid = dupEvents.find(
      (e) => e.type === GameEventType.AttackInvalid,
    )?.payload as IAttackInvalidPayload | undefined;
    expect(dupInvalid?.reason).toBe('InvalidTarget');
    expect(dupInvalid?.weaponId).toBe('ml-1');

    // Mixed duplicate [ml-1, ml-2, ml-1] must also be rejected.
    const dupMixed = declareInteractiveSessionAttackGroup({
      session,
      weaponsByUnit,
      attackerId: 'p1',
      targetId: 'e1',
      weaponIds: ['ml-1', 'ml-2', 'ml-1'],
      grid,
    });
    expect(
      newEvents(session, dupMixed).some(
        (e) => e.type === GameEventType.AttackDeclared,
      ),
    ).toBe(false);

    // Distinct same-name siblings [ml-1, ml-2] succeed.
    const legal = applyInteractiveSessionAttack({
      session,
      weaponsByUnit,
      attackerId: 'p1',
      targetId: 'e1',
      weaponIds: ['ml-1', 'ml-2'],
      grid,
    });
    const declared = newEvents(session, legal).find(
      (e) => e.type === GameEventType.AttackDeclared,
    )?.payload as IAttackDeclaredPayload | undefined;
    expect(declared?.weapons).toEqual(['ml-1', 'ml-2']);
  });

  it('rejects reusing the same weapon instance across split-volley target groups', () => {
    const session = makeStandardCombatSession();
    const volley = applyInteractiveSessionVolley(
      { session, weaponsByUnit, attackerId: 'p1', grid },
      [
        { targetId: 'e1', weaponIds: ['ml-1'], modesByWeaponId: {} },
        { targetId: 'e2', weaponIds: ['ml-1'], modesByWeaponId: {} },
      ],
    );
    const events = newEvents(session, volley);
    const declaredEvents = events.filter(
      (e) => e.type === GameEventType.AttackDeclared,
    );
    expect(declaredEvents).toHaveLength(0);
    expect(events.some((e) => e.type === GameEventType.AttackInvalid)).toBe(
      true,
    );
    expect(volley.currentState.units.p1.lockState).not.toBe(LockState.Locked);
  });

  it('deduplicates repeated weapon IDs defensively inside buildWeaponAttacks', () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    const built = buildWeaponAttacks(
      ['ml-1', 'ml-1', 'ml-2'],
      [ml1, ml2],
      'p1',
    );
    expect(built.map((w) => w.weaponId)).toEqual(['ml-1', 'ml-2']);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('Duplicate weapon "ml-1"'),
    );
    warnSpy.mockRestore();
  });
});

describe('A5 — blocked direct-only weapons cannot ride an indirect shot', () => {
  const ml1 = makeMediumLaser('ml-1', { location: 'right_arm' });
  const lrm10 = makeLrm10('lrm-10-1', { location: 'left_torso' });
  const weaponsByUnit = new Map<string, readonly IWeapon[]>([
    ['p1', [ml1, lrm10]],
    ['spotter', [makeMediumLaser('spot-ml-1')]],
    ['e1', [makeMediumLaser('e1-ml-1')]],
  ]);

  function makeBlockedIndirectSession(): {
    readonly session: IGameSession;
    readonly blockedGrid: IHexGrid;
    readonly clearGrid: IHexGrid;
  } {
    const session = buildWeaponAttackSession({
      units: [
        {
          id: 'p1',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          facing: Facing.North,
        },
        {
          id: 'spotter',
          side: GameSide.Player,
          position: { q: 2, r: -2 },
          facing: Facing.Southwest,
        },
        {
          id: 'e1',
          side: GameSide.Opponent,
          position: { q: 0, r: -2 },
          facing: Facing.South,
        },
      ],
    });
    const blockedGrid = makeGrid(8, [{ coord: { q: 0, r: -1 }, elevation: 4 }]);
    const clearGrid = makeGrid(8);
    return { session, blockedGrid, clearGrid };
  }

  it('allows only the spotted LRM in a mixed group on blocked sight', () => {
    const { session, blockedGrid } = makeBlockedIndirectSession();
    const input = {
      session,
      weaponsByUnit,
      attackerId: 'p1',
      targetId: 'e1',
      grid: blockedGrid,
    };
    // A request cannot give the laser an indirect trajectory. A legal sibling
    // still fires (MegaMek 48fcb2f64, ComputeToHit.java:405-447).
    for (const mode of ['Direct', 'Indirect'] as const) {
      const attack = {
        ...input,
        weaponModesByWeaponId: {
          'ml-1': mode,
          'lrm-10-1': 'Indirect' as const,
        },
      };
      const mixed = applyInteractiveSessionAttack({
        ...attack,
        weaponIds: ['ml-1', 'lrm-10-1'],
      });
      const events = newEvents(session, mixed);
      expect(
        events.filter((e) => e.type === GameEventType.AttackDeclared),
      ).toMatchObject([{ payload: { weapons: ['lrm-10-1'] } }]);
      expect(
        events.filter(
          (e) => e.type === GameEventType.IndirectFireSpotterSelected,
        ),
      ).toMatchObject([{ payload: { weaponId: 'lrm-10-1' } }]);
      expect(mixed.currentState.units.p1.lockState).toBe(LockState.Locked);

      const blocked = applyInteractiveSessionAttack({
        ...attack,
        weaponIds: ['ml-1'],
      });
      expect(newEvents(session, blocked)).toMatchObject([
        {
          type: GameEventType.AttackInvalid,
          payload: { reason: 'NoLineOfSight', weaponId: 'ml-1' },
        },
      ]);
      expect(blocked.currentState.units.p1.lockState).not.toBe(
        LockState.Locked,
      );
    }
  });

  it('rejects an LRM explicitly forced into Direct mode when direct LOS is blocked, while allowing mixed volley when direct LOS is clear', () => {
    const { session, blockedGrid, clearGrid } = makeBlockedIndirectSession();

    const explicitDirectLrm = applyInteractiveSessionAttack({
      session,
      weaponsByUnit,
      attackerId: 'p1',
      targetId: 'e1',
      weaponIds: ['lrm-10-1'],
      weaponModesByWeaponId: { 'lrm-10-1': 'Direct' },
      grid: blockedGrid,
    });
    const explicitInvalid = newEvents(session, explicitDirectLrm).find(
      (e) => e.type === GameEventType.AttackInvalid,
    )?.payload as IAttackInvalidPayload | undefined;
    expect(explicitInvalid?.reason).toBe('NoLineOfSight');
    expect(explicitInvalid?.weaponId).toBe('lrm-10-1');

    // Clear LOS: mixed [ml-1, lrm-10-1] fires directly with both weapons.
    const clearMixed = applyInteractiveSessionAttack({
      session,
      weaponsByUnit,
      attackerId: 'p1',
      targetId: 'e1',
      weaponIds: ['ml-1', 'lrm-10-1'],
      grid: clearGrid,
    });
    const declared = newEvents(session, clearMixed).find(
      (e) => e.type === GameEventType.AttackDeclared,
    )?.payload as IAttackDeclaredPayload | undefined;
    expect(declared?.weapons).toEqual(['ml-1', 'lrm-10-1']);
  });

  it('allows legal indirect LRM-10 when the direct-only ml-1 in the same selection is already live-destroyed', () => {
    const { session: base, blockedGrid } = makeBlockedIndirectSession();
    const session = appendEvent(
      base,
      createCriticalHitResolvedEvent({
        gameId: base.id,
        sequence: base.events.length,
        turn: base.currentState.turn,
        phase: base.currentState.phase,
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

    const result = applyInteractiveSessionAttack({
      session,
      weaponsByUnit,
      attackerId: 'p1',
      targetId: 'e1',
      weaponIds: ['ml-1', 'lrm-10-1'],
      weaponModesByWeaponId: { 'lrm-10-1': 'Indirect' },
      grid: blockedGrid,
    });
    const declared = newEvents(session, result).find(
      (e) => e.type === GameEventType.AttackDeclared,
    )?.payload as IAttackDeclaredPayload | undefined;
    expect(declared?.weapons).toEqual(['lrm-10-1']);
  });
});
