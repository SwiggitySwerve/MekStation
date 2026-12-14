import type {
  IGameSession,
  IGameUnit,
  IPhysicalAttackDeclaredPayload,
  IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import {
  Facing,
  GameEventType,
  GameSide,
  type IUnitGameState,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  createAMSInterceptionEvent,
  createAttackDeclaredEvent,
  createAttackInvalidEvent,
  createAttackResolvedEvent,
} from '../gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  declareMovement,
  goProne,
  rollInitiative,
  startGame,
} from '../gameSession';
import {
  declarePhysicalAttack,
  resolveAllPhysicalAttacks,
  type IPhysicalAttackContext,
} from '../gameSessionPhysical';
import {
  resolvePhysicalWeaponLocationById,
  resolveRuntimePhysicalWeaponUsage,
} from '../gameSessionPhysicalWeaponUsage';

const ATLAS_LIKE_WEAPONS = [
  { id: 'ct-ml-1', location: 'CENTER_TORSO' },
  { id: 'la-ml-1', location: 'LEFT_ARM' },
  { id: 'ra-ml-1', location: 'RIGHT_ARM' },
  { id: 'll-flamer-1', location: 'LEFT_LEG' },
  { id: 'rl-flamer-1', location: 'RIGHT_LEG' },
  { id: 'la-ams-1', location: 'LEFT_ARM' },
  { id: 'ct-ams-1', location: 'CENTER_TORSO' },
] as const;

const ATLAS_LIKE_MANIFEST: CriticalSlotManifest = {
  center_torso: [
    {
      slotIndex: 10,
      componentType: 'weapon',
      componentName: 'Medium Laser',
      destroyed: false,
      weaponId: 'ct-ml-1',
    },
  ],
  left_arm: [
    {
      slotIndex: 4,
      componentType: 'weapon',
      componentName: 'Medium Laser',
      destroyed: false,
      weaponId: 'la-ml-1',
    },
  ],
  right_arm: [
    {
      slotIndex: 4,
      componentType: 'weapon',
      componentName: 'Medium Laser',
      destroyed: false,
      weaponId: 'ra-ml-1',
    },
  ],
  left_leg: [
    {
      slotIndex: 4,
      componentType: 'weapon',
      componentName: 'Flamer',
      destroyed: false,
      weaponId: 'll-flamer-1',
    },
  ],
};

function makeOwnedPhysicalSession(options: {
  readonly attackerUnit?: Partial<IGameUnit>;
  readonly targetUnit?: Partial<IGameUnit>;
  readonly attackerPos?: { q: number; r: number };
  readonly targetPos?: { q: number; r: number };
  readonly attackerProne?: boolean;
  readonly firedWeaponIdsViaEvent?: readonly string[];
  readonly weaponPhaseEvents?: (session: IGameSession) => IGameSession;
}): IGameSession {
  const units: IGameUnit[] = [
    {
      id: 'attacker',
      name: 'Atlas AS7-D',
      side: GameSide.Player,
      unitType: UnitType.BATTLEMECH,
      gunnery: 4,
      piloting: 5,
      unitRef: 'attacker',
      pilotRef: 'attacker-pilot',
      ...options.attackerUnit,
    },
    {
      id: 'target',
      name: 'Hunchback HBK-4G',
      side: GameSide.Opponent,
      unitType: UnitType.BATTLEMECH,
      gunnery: 4,
      piloting: 5,
      unitRef: 'target',
      pilotRef: 'target-pilot',
      ...options.targetUnit,
    },
  ];

  let session = createGameSession(
    {
      mapRadius: 5,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    units,
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 4);
  // Advance Initiative -> Movement
  session = advancePhase(session);
  // Movement phase -> place attacker and target cleanly via canonical events
  const attackerPos = options.attackerPos ?? { q: 0, r: 0 };
  const targetPos = options.targetPos ?? { q: 1, r: 0 };
  session = declareMovement(
    session,
    'attacker',
    attackerPos,
    attackerPos,
    Facing.Southeast,
    MovementType.Stationary,
    0,
    0,
  );
  session = declareMovement(
    session,
    'target',
    targetPos,
    targetPos,
    Facing.Northwest,
    MovementType.Stationary,
    0,
    0,
  );
  if (options.attackerProne) {
    session = goProne(session, 'attacker');
  }
  // Advance Movement -> WeaponAttack
  session = advancePhase(session);

  if (options.weaponPhaseEvents) {
    session = options.weaponPhaseEvents(session);
  }

  // Record weapon fire onto attacker.weaponsFiredThisTurn through a canonical event
  for (const weaponId of options.firedWeaponIdsViaEvent ?? []) {
    session = appendEvent(
      session,
      createAMSInterceptionEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        {
          defenderId: 'attacker',
          attackerId: 'target',
          amsWeaponId: weaponId,
          targetId: 'attacker',
          incomingWeaponId: 'lrm-10',
          resolution: 'cluster-table',
          incomingProjectiles: 10,
          projectilesIntercepted: 2,
          projectilesRemaining: 8,
          roll: [3, 2],
          ammoConsumed: 1,
        },
      ),
    );
  }

  // Advance WeaponAttack -> PhysicalAttack
  return advancePhase(session);
}

function physicalContext(
  overrides: Partial<IPhysicalAttackContext> = {},
): IPhysicalAttackContext {
  return {
    attackerTonnage: 100,
    targetTonnage: 50,
    pilotingSkill: 5,
    targetMovementComplete: true,
    ...overrides,
  };
}

function makeUnit(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
  return {
    id: 'attacker',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.Southeast,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    gunnery: 4,
    piloting: 5,
    armor: {},
    structure: {},
    startingInternalStructure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    damageThisPhase: 0,
    prone: false,
    shutdown: false,
    pendingPSRs: [],
    weaponsFiredThisTurn: [],
    jammedWeapons: [],
    ...overrides,
  };
}

describe('gameSessionPhysicalWeaponUsage (single pure runtime owner)', () => {
  it('resolves weaponLocationById from explicit override, unit state, weapons list, and criticalSlotManifest without dropping missing-map fallback', () => {
    // Missing all sources -> undefined (preserves conservative legacy behavior)
    expect(
      resolvePhysicalWeaponLocationById({ unit: makeUnit() }),
    ).toBeUndefined();

    // Manifest hydration fallback (when GameCreated omitted weaponLocationById)
    expect(
      resolvePhysicalWeaponLocationById({
        unit: makeUnit({ criticalSlotManifest: ATLAS_LIKE_MANIFEST }),
      }),
    ).toEqual({
      'ct-ml-1': 'center_torso',
      'la-ml-1': 'left_arm',
      'ra-ml-1': 'right_arm',
      'll-flamer-1': 'left_leg',
    });

    // Weapons list via weaponLocationByIdFromWeapons supplements manifest
    expect(
      resolvePhysicalWeaponLocationById({
        unit: makeUnit({ criticalSlotManifest: ATLAS_LIKE_MANIFEST }),
        weapons: ATLAS_LIKE_WEAPONS,
      }),
    ).toMatchObject({
      'ct-ml-1': 'CENTER_TORSO',
      'la-ams-1': 'LEFT_ARM',
      'rl-flamer-1': 'RIGHT_LEG',
    });

    // Explicit runtime override wins over unit state and weapons list
    expect(
      resolvePhysicalWeaponLocationById({
        unit: makeUnit({ weaponLocationById: { 'ct-ml-1': 'CENTER_TORSO' } }),
        weapons: [{ id: 'ct-ml-1', location: 'RIGHT_TORSO' }],
        weaponLocationById: { 'ct-ml-1': 'LEFT_ARM' },
      }),
    ).toEqual({ 'ct-ml-1': 'LEFT_ARM' });
  });

  it('CE-4: CT weapon fire does not lock arms or legs when locations resolve from context, weapons, or criticalSlotManifest', () => {
    // Via criticalSlotManifest (real InteractiveSession battlemech hydration without weaponLocationById)
    const fromManifest = resolveRuntimePhysicalWeaponUsage({
      unit: makeUnit({
        weaponsFiredThisTurn: ['ct-ml-1'],
        criticalSlotManifest: ATLAS_LIKE_MANIFEST,
      }),
    });
    expect(fromManifest).toMatchObject({
      weaponsFiredThisTurn: ['ct-ml-1'],
      weaponsFiredFromLeftArm: [],
      weaponsFiredFromRightArm: [],
      weaponsFiredFromEitherArm: [],
      leftLegWeaponFiredThisTurn: false,
      rightLegWeaponFiredThisTurn: false,
    });

    // Via runtime weapons list (reusing weaponLocationByIdFromWeapons)
    const fromWeapons = resolveRuntimePhysicalWeaponUsage({
      unit: makeUnit({ weaponsFiredThisTurn: ['ct-ml-1'] }),
      weapons: ATLAS_LIKE_WEAPONS,
    });
    expect(fromWeapons.weaponsFiredFromLeftArm).toEqual([]);
    expect(fromWeapons.weaponsFiredFromRightArm).toEqual([]);
    expect(fromWeapons.leftLegWeaponFiredThisTurn).toBe(false);
    expect(fromWeapons.rightLegWeaponFiredThisTurn).toBe(false);

    // Session declarePhysicalAttack: CT shot with context.weaponLocationById allows left punch & JJ attack
    const baseSession = makeOwnedPhysicalSession({
      firedWeaponIdsViaEvent: ['ct-ml-1'],
    });

    const punchSession = declarePhysicalAttack(
      baseSession,
      'attacker',
      'target',
      'punch',
      physicalContext({
        arm: 'left',
        limb: 'leftArm',
        weaponLocationById: { 'ct-ml-1': 'CENTER_TORSO' },
      }),
    );
    expect(
      punchSession.events.filter(
        (e) => e.type === GameEventType.PhysicalAttackDeclared,
      ),
    ).toHaveLength(1);

    const jjSession = declarePhysicalAttack(
      baseSession,
      'attacker',
      'target',
      'jump-jet-attack',
      physicalContext({
        optionalRules: ['tacops_jump_jet_attack'],
        limb: 'leftLeg',
        leftReadyJumpJetCount: 2,
        standingAttackerHeightAboveTargetHeight: 1,
        weaponLocationById: { 'ct-ml-1': 'CENTER_TORSO' },
      }),
    );
    expect(
      jjSession.events.filter(
        (e) => e.type === GameEventType.PhysicalAttackDeclared,
      ),
    ).toHaveLength(1);
  });

  it('arm weapon fire precludes ONLY that arm across declaration AND resolution (and blocks two-arm push)', () => {
    const baseSession = makeOwnedPhysicalSession({
      attackerUnit: { criticalSlotManifest: ATLAS_LIKE_MANIFEST },
      firedWeaponIdsViaEvent: ['la-ml-1'],
    });

    // Left arm punch is blocked
    const leftPunch = declarePhysicalAttack(
      baseSession,
      'attacker',
      'target',
      'punch',
      physicalContext({ arm: 'left', limb: 'leftArm' }),
    );
    expect(
      leftPunch.events.filter(
        (e) => e.type === GameEventType.PhysicalAttackDeclared,
      ),
    ).toHaveLength(0);
    const leftRejection = leftPunch.events.find(
      (e) => e.type === GameEventType.PhysicalAttackResolved,
    )?.payload as IPhysicalAttackResolvedPayload;
    expect(leftRejection?.location).toBe('WeaponFiredThisTurn');

    // Right arm punch is ALLOWED both at declaration (with limb only, no context.arm)
    // AND at resolution (where contextByAttacker has no context.arm, only payload.limb === 'rightArm')
    const rightPunchDeclared = declarePhysicalAttack(
      baseSession,
      'attacker',
      'target',
      'punch',
      physicalContext({ limb: 'rightArm' }),
    );
    const declared = rightPunchDeclared.events.find(
      (e) => e.type === GameEventType.PhysicalAttackDeclared,
    )?.payload as IPhysicalAttackDeclaredPayload | undefined;
    expect(declared?.limb).toBe('rightArm');

    const contextByAttacker = new Map<string, IPhysicalAttackContext>([
      ['attacker', physicalContext()],
      ['target', physicalContext()],
    ]);
    const resolved = resolveAllPhysicalAttacks(
      rightPunchDeclared,
      contextByAttacker,
      () => ({ dice: [5, 5], total: 10, isSnakeEyes: false, isBoxcars: false }),
    );
    const resolvedPayload = resolved.events.find(
      (e) => e.type === GameEventType.PhysicalAttackResolved,
    )?.payload as IPhysicalAttackResolvedPayload | undefined;
    expect(resolvedPayload?.hit).toBe(true);
    expect(resolvedPayload?.location).not.toBe('WeaponFiredThisTurn');

    // Push requires both arms -> blocked by left-arm fire
    const pushSession = declarePhysicalAttack(
      baseSession,
      'attacker',
      'target',
      'push',
      physicalContext({ pushDestinationValid: true }),
    );
    expect(
      pushSession.events.filter(
        (e) => e.type === GameEventType.PhysicalAttackDeclared,
      ),
    ).toHaveLength(0);
  });

  it.each(['leftLeg', 'rightLeg'] as const)(
    'checks the selected %s for a kick after a left leg shot',
    (limb) => {
      const base = makeOwnedPhysicalSession({
        firedWeaponIdsViaEvent: ['ll-flamer-1'],
      });
      const result = declarePhysicalAttack(
        base,
        'attacker',
        'target',
        'kick',
        physicalContext({
          limb,
          weaponLocationById: { 'll-flamer-1': 'LEFT_LEG' },
        }),
      );
      const events = result.events.slice(base.events.length);
      if (limb === 'leftLeg') {
        expect(events).toContainEqual(
          expect.objectContaining({
            type: GameEventType.PhysicalAttackResolved,
            payload: expect.objectContaining({
              location: 'LegWeaponFiredThisTurn',
            }),
          }),
        );
      } else {
        expect(events).toContainEqual(
          expect.objectContaining({
            type: GameEventType.PhysicalAttackDeclared,
            payload: expect.objectContaining({ limb }),
          }),
        );
      }
    },
  );

  it('leg weapon fire precludes ONLY that leg for jump-jet-attack while leaving the other leg and both arms free', () => {
    const baseSession = makeOwnedPhysicalSession({
      attackerUnit: { criticalSlotManifest: ATLAS_LIKE_MANIFEST },
      firedWeaponIdsViaEvent: ['ll-flamer-1'],
    });

    const leftJJ = declarePhysicalAttack(
      baseSession,
      'attacker',
      'target',
      'jump-jet-attack',
      physicalContext({
        optionalRules: ['tacops_jump_jet_attack'],
        limb: 'leftLeg',
        leftReadyJumpJetCount: 2,
        standingAttackerHeightAboveTargetHeight: 1,
      }),
    );
    const leftJJRejection = leftJJ.events.find(
      (e) => e.type === GameEventType.PhysicalAttackResolved,
    )?.payload as IPhysicalAttackResolvedPayload | undefined;
    expect(leftJJRejection?.location).toBe('LegWeaponFiredThisTurn');

    const rightJJ = declarePhysicalAttack(
      baseSession,
      'attacker',
      'target',
      'jump-jet-attack',
      physicalContext({
        optionalRules: ['tacops_jump_jet_attack'],
        limb: 'rightLeg',
        rightReadyJumpJetCount: 2,
        standingAttackerHeightAboveTargetHeight: 1,
      }),
    );
    expect(
      rightJJ.events.filter(
        (e) => e.type === GameEventType.PhysicalAttackDeclared,
      ),
    ).toHaveLength(1);

    const leftPunch = declarePhysicalAttack(
      baseSession,
      'attacker',
      'target',
      'punch',
      physicalContext({ limb: 'leftArm' }),
    );
    expect(
      leftPunch.events.filter(
        (e) => e.type === GameEventType.PhysicalAttackDeclared,
      ),
    ).toHaveLength(1);
  });

  it('retains conservative legacy lockout when weapon mappings are absent or fired weapon id is unmapped', () => {
    // Missing all mappings -> blocks both arms and both legs
    const noMapSession = makeOwnedPhysicalSession({
      firedWeaponIdsViaEvent: ['unknown-weapon-1'],
    });

    const leftPunch = declarePhysicalAttack(
      noMapSession,
      'attacker',
      'target',
      'punch',
      physicalContext({ arm: 'left', limb: 'leftArm' }),
    );
    expect(
      (
        leftPunch.events.find(
          (e) => e.type === GameEventType.PhysicalAttackResolved,
        )?.payload as IPhysicalAttackResolvedPayload | undefined
      )?.location,
    ).toBe('WeaponFiredThisTurn');

    const leftJJ = declarePhysicalAttack(
      noMapSession,
      'attacker',
      'target',
      'jump-jet-attack',
      physicalContext({
        optionalRules: ['tacops_jump_jet_attack'],
        limb: 'leftLeg',
        leftReadyJumpJetCount: 2,
        standingAttackerHeightAboveTargetHeight: 1,
      }),
    );
    expect(
      (
        leftJJ.events.find(
          (e) => e.type === GameEventType.PhysicalAttackResolved,
        )?.payload as IPhysicalAttackResolvedPayload | undefined
      )?.location,
    ).toBe('LegWeaponFiredThisTurn');

    // Partial mapping missing the fired id -> still conservatively blocks
    const partialMapSession = makeOwnedPhysicalSession({
      attackerUnit: { weaponLocationById: { 'ct-ml-1': 'CENTER_TORSO' } },
      firedWeaponIdsViaEvent: ['unmapped-laser'],
    });
    const partialPunch = declarePhysicalAttack(
      partialMapSession,
      'attacker',
      'target',
      'punch',
      physicalContext({ arm: 'right', limb: 'rightArm' }),
    );
    expect(
      (
        partialPunch.events.find(
          (e) => e.type === GameEventType.PhysicalAttackResolved,
        )?.payload as IPhysicalAttackResolvedPayload | undefined
      )?.location,
    ).toBe('WeaponFiredThisTurn');
  });

  it('still blocks thrash and grapple when ANY weapon fired (including CT weapon)', () => {
    const thrashSession = makeOwnedPhysicalSession({
      attackerUnit: { criticalSlotManifest: ATLAS_LIKE_MANIFEST },
      attackerPos: { q: 0, r: 0 },
      targetPos: { q: 0, r: 0 },
      attackerProne: true,
      firedWeaponIdsViaEvent: ['ct-ml-1'],
    });
    const thrash = declarePhysicalAttack(
      thrashSession,
      'attacker',
      'target',
      'thrash',
      physicalContext({
        targetUnitType: UnitType.INFANTRY,
        thrashBlockingTerrains: [],
      }),
    );
    expect(
      (
        thrash.events.find(
          (e) => e.type === GameEventType.PhysicalAttackResolved,
        )?.payload as IPhysicalAttackResolvedPayload | undefined
      )?.location,
    ).toBe('WeaponFiredThisTurn');

    const grappleSession = makeOwnedPhysicalSession({
      attackerUnit: { criticalSlotManifest: ATLAS_LIKE_MANIFEST },
      firedWeaponIdsViaEvent: ['ct-ml-1'],
    });
    const grapple = declarePhysicalAttack(
      grappleSession,
      'attacker',
      'target',
      'grapple',
      physicalContext({
        optionalRules: ['tacops_grappling'],
        targetInFrontArc: true,
      }),
    );
    expect(
      (
        grapple.events.find(
          (e) => e.type === GameEventType.PhysicalAttackResolved,
        )?.payload as IPhysicalAttackResolvedPayload | undefined
      )?.location,
    ).toBe('WeaponFiredThisTurn');
  });

  it('uses actual defensive interceptions to restrict just the arm that fired', () => {
    const baseSession = makeOwnedPhysicalSession({
      firedWeaponIdsViaEvent: ['la-ams-1'],
    });
    const leftPunch = declarePhysicalAttack(
      baseSession,
      'attacker',
      'target',
      'punch',
      physicalContext({
        limb: 'leftArm',
        weaponLocationById: {
          'la-ams-1': 'LEFT_ARM',
          'ra-ml-1': 'RIGHT_ARM',
        },
      }),
    );
    expect(
      (
        leftPunch.events.find(
          (e) => e.type === GameEventType.PhysicalAttackResolved,
        )?.payload as IPhysicalAttackResolvedPayload | undefined
      )?.location,
    ).toBe('WeaponFiredThisTurn');

    const rightPunch = declarePhysicalAttack(
      baseSession,
      'attacker',
      'target',
      'punch',
      physicalContext({
        limb: 'rightArm',
        weaponLocationById: {
          'la-ams-1': 'LEFT_ARM',
          'ra-ml-1': 'RIGHT_ARM',
        },
      }),
    );
    expect(
      rightPunch.events.filter(
        (e) => e.type === GameEventType.PhysicalAttackDeclared,
      ),
    ).toHaveLength(1);

    // CT-mounted AMS does NOT lock left arm punch
    const ctAmsPunch = declarePhysicalAttack(
      makeOwnedPhysicalSession({ firedWeaponIdsViaEvent: ['ct-ams-1'] }),
      'attacker',
      'target',
      'punch',
      physicalContext({
        limb: 'leftArm',
        weaponLocationById: { 'ct-ams-1': 'CENTER_TORSO' },
      }),
    );
    expect(
      ctAmsPunch.events.filter(
        (e) => e.type === GameEventType.PhysicalAttackDeclared,
      ),
    ).toHaveLength(1);
  });

  it('reuses live deriveTurnWeaponUsage from attackResolutionLifecycle for AttackDeclared, OutOfAmmo rejection, miss, and reactive AMS events', () => {
    const liveSession = makeOwnedPhysicalSession({
      attackerUnit: {
        weaponLocationById: {
          'ct-ml-1': 'CENTER_TORSO',
          'la-ml-1': 'LEFT_ARM',
          'ra-ac5-1': 'RIGHT_ARM',
        },
      },
      weaponPhaseEvents: (session) => {
        let next = appendEvent(
          session,
          createAttackDeclaredEvent(
            session.id,
            session.events.length,
            session.currentState.turn,
            'attacker',
            'target',
            ['ct-ml-1', 'la-ml-1', 'ra-ac5-1'],
            7,
            [],
          ),
        );
        // CT laser fires and misses (still counts as fired for thrash/grapple, NOT arms/legs)
        next = appendEvent(
          next,
          createAttackResolvedEvent(
            next.id,
            next.events.length,
            next.currentState.turn,
            'attacker',
            'target',
            'ct-ml-1',
            2,
            8,
            false,
            undefined,
            0,
            3,
          ),
        );
        // Left arm laser fires and hits -> locks left arm ONLY
        next = appendEvent(
          next,
          createAttackResolvedEvent(
            next.id,
            next.events.length,
            next.currentState.turn,
            'attacker',
            'target',
            'la-ml-1',
            10,
            7,
            true,
            'center_torso',
            5,
            3,
          ),
        );
        // Right arm AC/5 rejected at resolution due to OutOfAmmo -> MUST NOT lock right arm!
        next = appendEvent(
          next,
          createAttackInvalidEvent(
            next.id,
            next.events.length,
            next.currentState.turn,
            'attacker',
            'target',
            'OutOfAmmo',
            'ra-ac5-1',
          ),
        );
        return next;
      },
    });

    // Left arm punch is blocked because la-ml-1 fired (via deriveTurnWeaponUsage, even though unit.weaponsFiredThisTurn is [])
    expect(
      liveSession.currentState.units['attacker']?.weaponsFiredThisTurn,
    ).toEqual([]);
    const leftPunch = declarePhysicalAttack(
      liveSession,
      'attacker',
      'target',
      'punch',
      physicalContext({ limb: 'leftArm' }),
    );
    expect(
      (
        leftPunch.events.find(
          (e) => e.type === GameEventType.PhysicalAttackResolved,
        )?.payload as IPhysicalAttackResolvedPayload | undefined
      )?.location,
    ).toBe('WeaponFiredThisTurn');

    // Right arm punch is ALLOWED because ra-ac5-1 was rejected (OutOfAmmo) and ct-ml-1 is in CT
    const rightPunch = declarePhysicalAttack(
      liveSession,
      'attacker',
      'target',
      'punch',
      physicalContext({ limb: 'rightArm' }),
    );
    expect(
      rightPunch.events.filter(
        (e) => e.type === GameEventType.PhysicalAttackDeclared,
      ),
    ).toHaveLength(1);
  });
});
