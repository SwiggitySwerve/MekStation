/**
 * Focused reactive AMS eligibility & selection tests (CJ-5).
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `MissileWeaponHandler.java:511-543,586-616`
 * - `MRMSaturationHandler.java:185-193,238-255`
 * - `Entity.java:8408-8446,8470-8540,13871-13943`
 * - `TWGameManager.java:10732-10739,10901-10904`
 * - `Mounted.java:759-771,986-991`
 * - `Game.java:1453-1456,1620-1641`
 */

import type { IWeapon } from '@/simulation/ai/types';

import { buildSelectedAMSWeaponMounts } from '@/engine/InteractiveSession.actions.attackAms';
import {
  resolveAMSInterception,
  resolveSingleMissileAMSInterception,
  resolveSingleMissileAMSWeaponHit,
} from '@/simulation/runner/phases/weaponAttackAMS';
import {
  Facing,
  FiringArc,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
  RangeBracket,
  WeaponCategory,
  type IAmmoSlotState,
  type IAttackDeclaredPayload,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IUnitGameState,
  type IWeaponAttack,
} from '@/types/gameplay';

import {
  createCriticalHitResolvedEvent,
  createDamageAppliedEvent,
  createPilotHitEvent,
  createShutdownCheckEvent,
  createUnitDestroyedEvent,
  createUnitEjectedEvent,
  createUnitRetreatedEvent,
} from '../gameEvents';
import {
  declareAttack,
  lockAttack,
  startGame,
  createGameSession,
  rollInitiative,
  advancePhase,
  declareMovement,
  lockMovement,
} from '../gameSession';
import { resolveSelectedAMSCluster } from '../gameSessionAttackResolution.ams';
import { appendEvent } from '../gameSessionCore';
import { createDiceRoll } from '../hitLocation';

function makeAmmoBin(overrides: Partial<IAmmoSlotState> = {}): IAmmoSlotState {
  return {
    binId: 'ams-bin-1',
    weaponType: 'ams',
    location: 'center_torso',
    remainingRounds: 12,
    maxRounds: 12,
    isExplosive: true,
    ...overrides,
  };
}

function makeAmsWeapon(
  id: string = 'ams-1',
  overrides: Partial<IWeapon> = {},
): IWeapon {
  return {
    id,
    name: 'Anti-Missile System',
    damage: 0,
    heat: 1,
    minRange: 0,
    shortRange: 0,
    mediumRange: 0,
    longRange: 0,
    ammoPerTon: 12,
    location: 'center_torso',
    destroyed: false,
    ...overrides,
  };
}

function makeLaserAmsWeapon(
  id: string = 'laser-ams-1',
  overrides: Partial<IWeapon> = {},
): IWeapon {
  return makeAmsWeapon(id, {
    name: 'Laser Anti-Missile System',
    heat: 7,
    ammoPerTon: -1,
    ...overrides,
  });
}

function makeThunderboltWeapon(
  id: string = 'thunderbolt-10-1',
  overrides: Partial<IWeapon> = {},
): IWeapon {
  return {
    id,
    name: 'Thunderbolt-10',
    damage: 10,
    heat: 5,
    minRange: 5,
    shortRange: 6,
    mediumRange: 12,
    longRange: 18,
    ammoPerTon: 12,
    destroyed: false,
    ...overrides,
  };
}

function makeLrmAttack(
  weaponId: string = 'lrm-10-1',
  weaponName: string = 'LRM-10',
): IWeaponAttack {
  return {
    weaponId,
    weaponName,
    damage: 10,
    heat: 4,
    category: WeaponCategory.MISSILE,
    minRange: 0,
    shortRange: 7,
    mediumRange: 14,
    longRange: 21,
    isCluster: false,
  };
}

function makeDefenderState(
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  const bin = makeAmmoBin();
  return {
    id: 'defender-1',
    side: GameSide.Opponent,
    position: { q: 3, r: 0 },
    facing: Facing.Northwest,
    armor: { center_torso: 30, left_torso: 20, right_torso: 20 },
    structure: { center_torso: 20, left_torso: 15, right_torso: 15 },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: { ams: bin.remainingRounds },
    componentDamage: {
      engineHits: 0,
      gyroHits: 0,
      sensorHits: 0,
      lifeSupport: 0,
      cockpitHit: false,
      heatSinksDestroyed: 0,
      jumpJetsDestroyed: 0,
      weaponsDestroyed: [],
      actuators: {},
    },
    heat: 0,
    shutdown: false,
    prone: false,
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    weaponsFiredThisTurn: [],
    lockState: LockState.Pending,
    ammoState: { [bin.binId]: bin },
    ...overrides,
  };
}

function createResolutionSession(options?: {
  readonly defenderAmmoConstruction?: IGameUnit['ammoConstruction'];
  readonly defenderCriticalSlotManifest?: IGameUnit['criticalSlotManifest'];
  readonly defenderStateOverrides?: Partial<IUnitGameState>;
  readonly defenderEvents?: (session: IGameSession) => readonly IGameEvent[];
  readonly optionalRules?: readonly string[];
  readonly selectedAMSWeaponIds?: Readonly<Record<string, string>>;
  readonly selectedAMSWeaponMounts?: IAttackDeclaredPayload['selectedAMSWeaponMounts'];
  readonly incomingWeapons?: readonly IWeaponAttack[];
}): {
  readonly session: IGameSession;
  readonly payload: IAttackDeclaredPayload;
} {
  let session = createGameSession(
    {
      mapRadius: 10,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [...(options?.optionalRules ?? [])],
    },
    [
      {
        id: 'attacker-1',
        name: 'Catapult',
        side: GameSide.Player,
        unitRef: 'cpl-c1',
        pilotRef: 'pilot-1',
        gunnery: 4,
        piloting: 5,
        ammoConstruction: [
          {
            binId: 'lrm-bin-1',
            weaponType: 'LRM-10',
            location: 'lt',
            maxRounds: 24,
            damagePerRound: 1,
            isExplosive: true,
          },
        ],
      },
      {
        id: 'defender-1',
        name: 'Atlas',
        side: GameSide.Opponent,
        unitRef: 'as7-k',
        pilotRef: 'pilot-2',
        gunnery: 4,
        piloting: 5,
        ammoConstruction: options?.defenderAmmoConstruction ?? [
          {
            binId: 'ams-bin-1',
            weaponType: 'ams',
            location: 'center_torso',
            maxRounds: 12,
            damagePerRound: 1,
            isExplosive: true,
          },
        ],
        ...(options?.defenderCriticalSlotManifest
          ? { criticalSlotManifest: options.defenderCriticalSlotManifest }
          : {}),
      },
    ],
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session);
  session = advancePhase(session);
  session = declareMovement(
    session,
    'attacker-1',
    { q: 0, r: 0 },
    { q: 1, r: 0 },
    Facing.Southeast,
    MovementType.Walk,
    1,
    1,
  );
  session = lockMovement(session, 'attacker-1');
  session = declareMovement(
    session,
    'defender-1',
    { q: 4, r: 0 },
    { q: 3, r: 0 },
    Facing.Northwest,
    MovementType.Walk,
    1,
    1,
  );
  session = lockMovement(session, 'defender-1');
  session = advancePhase(session);

  const incomingWeapons = options?.incomingWeapons ?? [makeLrmAttack()];
  const selectedAMSWeaponIds = options?.selectedAMSWeaponIds ?? {
    'lrm-10-1': 'ams-1',
  };
  const selectedAMSWeaponMounts = options?.selectedAMSWeaponMounts ?? {
    'lrm-10-1': {
      weaponId: 'ams-1',
      weaponName: 'Anti-Missile System',
      heat: 1,
      ammoWeaponType: 'ams',
    },
  };
  session = declareAttack(
    session,
    'attacker-1',
    'defender-1',
    incomingWeapons,
    2,
    RangeBracket.Short,
    undefined,
    undefined,
    false,
    [],
    null,
    selectedAMSWeaponIds,
    selectedAMSWeaponMounts,
  );
  session = lockAttack(session, 'attacker-1');
  session = lockAttack(session, 'defender-1');

  if (options?.defenderEvents) {
    for (const event of options.defenderEvents(session)) {
      session = appendEvent(session, event);
    }
  }

  const declaredEvent = [...session.events]
    .reverse()
    .find((event) => event.type === GameEventType.AttackDeclared)!;

  if (options?.defenderStateOverrides) {
    session = {
      ...session,
      currentState: {
        ...session.currentState,
        units: {
          ...session.currentState.units,
          'defender-1': {
            ...session.currentState.units['defender-1'],
            ...options.defenderStateOverrides,
          },
        },
      },
    };
  }

  return {
    session,
    payload: declaredEvent.payload as IAttackDeclaredPayload,
  };
}

describe('Reactive AMS live eligibility (CJ-5)', () => {
  describe('Interactive validation (buildSelectedAMSWeaponMounts)', () => {
    it('rejects critically destroyed, equipment-destroyed, location-destroyed, manifest-destroyed, and jammed AMS mounts', () => {
      const incomingWeapons = [makeLrmAttack()];
      const ams = makeAmsWeapon('ams-1', { location: 'left_torso' });

      const critDestroyed = buildSelectedAMSWeaponMounts({
        selectedAMSWeaponIds: { 'lrm-10-1': 'ams-1' },
        incomingWeapons,
        targetWeapons: [ams],
        targetState: makeDefenderState({
          componentDamage: {
            ...makeDefenderState().componentDamage!,
            weaponsDestroyed: ['ams-1'],
          },
        }),
        incomingAttackArc: FiringArc.Front,
        optionalRules: [],
      });
      expect(critDestroyed.invalid?.incomingWeaponId).toBe('lrm-10-1');
      expect(critDestroyed.mounts).toBeUndefined();

      const equipDestroyed = buildSelectedAMSWeaponMounts({
        selectedAMSWeaponIds: { 'lrm-10-1': 'ams-1' },
        incomingWeapons,
        targetWeapons: [ams],
        targetState: makeDefenderState({
          destroyedEquipment: ['Anti-Missile System'],
        }),
        incomingAttackArc: FiringArc.Front,
        optionalRules: [],
      });
      expect(equipDestroyed.invalid?.incomingWeaponId).toBe('lrm-10-1');

      const locDestroyed = buildSelectedAMSWeaponMounts({
        selectedAMSWeaponIds: { 'lrm-10-1': 'ams-1' },
        incomingWeapons,
        targetWeapons: [ams],
        targetState: makeDefenderState({
          destroyedLocations: ['left_torso'],
        }),
        incomingAttackArc: FiringArc.Front,
        optionalRules: [],
      });
      expect(locDestroyed.invalid?.incomingWeaponId).toBe('lrm-10-1');

      const manifestSlotDestroyed = buildSelectedAMSWeaponMounts({
        selectedAMSWeaponIds: { 'lrm-10-1': 'ams-1' },
        incomingWeapons,
        targetWeapons: [makeAmsWeapon('ams-1', { location: undefined })],
        targetState: makeDefenderState({
          criticalSlotManifest: {
            left_torso: [
              {
                slotIndex: 0,
                componentType: 'weapon',
                componentName: 'Anti-Missile System',
                weaponId: 'ams-1',
                destroyed: true,
              },
            ],
          },
        }),
        incomingAttackArc: FiringArc.Front,
        optionalRules: [],
      });
      expect(manifestSlotDestroyed.invalid?.incomingWeaponId).toBe('lrm-10-1');

      const jammed = buildSelectedAMSWeaponMounts({
        selectedAMSWeaponIds: { 'lrm-10-1': 'ams-1' },
        incomingWeapons,
        targetWeapons: [ams],
        targetState: makeDefenderState({
          jammedWeapons: ['ams-1'],
        }),
        incomingAttackArc: FiringArc.Front,
        optionalRules: [],
      });
      expect(jammed.invalid?.incomingWeaponId).toBe('lrm-10-1');
    });

    it('blocks off-field and shut-down defenders while preserving unconscious-pilot reactive AMS (MegaMek native exception)', () => {
      const incomingWeapons = [makeLrmAttack()];
      const ams = makeAmsWeapon('ams-1');

      for (const override of [
        { destroyed: true },
        { hasEjected: true },
        { hasRetreated: true },
        { shutdown: true },
      ] satisfies Partial<IUnitGameState>[]) {
        const result = buildSelectedAMSWeaponMounts({
          selectedAMSWeaponIds: { 'lrm-10-1': 'ams-1' },
          incomingWeapons,
          targetWeapons: [ams],
          targetState: makeDefenderState(override),
          incomingAttackArc: FiringArc.Front,
          optionalRules: [],
        });
        expect(result.invalid?.incomingWeaponId).toBe('lrm-10-1');
        expect(result.mounts).toBeUndefined();
      }

      // MegaMek MissileWeaponHandler.java:536-543, Entity.java:8408-8446,
      // TWGameManager.java:10901-10904: reactive AMS is automated and stays
      // active when the pilot is unconscious as long as the unit is on field
      // and powered on.
      const unconsciousAllowed = buildSelectedAMSWeaponMounts({
        selectedAMSWeaponIds: { 'lrm-10-1': 'ams-1' },
        incomingWeapons,
        targetWeapons: [ams],
        targetState: makeDefenderState({
          pilotConscious: false,
          shutdown: false,
          destroyed: false,
        }),
        incomingAttackArc: FiringArc.Front,
        optionalRules: [],
      });
      expect(unconsciousAllowed.invalid).toBeUndefined();
      expect(unconsciousAllowed.mounts?.['lrm-10-1']?.weaponId).toBe('ams-1');
    });

    it('rejects ballistic AMS whose ammo bins are in destroyed locations or destroyed crit slots, while allowing Laser AMS and intact backup bins', () => {
      const incomingWeapons = [makeLrmAttack()];
      const ams = makeAmsWeapon('ams-1', { location: 'center_torso' });
      const destroyedLocBin = makeAmmoBin({
        binId: 'ams-bin-lt',
        location: 'left_torso',
        remainingRounds: 12,
      });
      const intactBin = makeAmmoBin({
        binId: 'ams-bin-rt',
        location: 'right_torso',
        remainingRounds: 4,
      });

      const onlyDestroyedLocBin = buildSelectedAMSWeaponMounts({
        selectedAMSWeaponIds: { 'lrm-10-1': 'ams-1' },
        incomingWeapons,
        targetWeapons: [ams],
        targetState: makeDefenderState({
          destroyedLocations: ['left_torso'],
          ammoState: { [destroyedLocBin.binId]: destroyedLocBin },
        }),
        incomingAttackArc: FiringArc.Front,
        optionalRules: [],
      });
      expect(onlyDestroyedLocBin.invalid?.incomingWeaponId).toBe('lrm-10-1');

      const critDestroyedAmmoBin = buildSelectedAMSWeaponMounts({
        selectedAMSWeaponIds: { 'lrm-10-1': 'ams-1' },
        incomingWeapons,
        targetWeapons: [ams],
        targetState: makeDefenderState({
          ammoState: { [intactBin.binId]: intactBin },
          criticalSlotManifest: {
            right_torso: [
              {
                slotIndex: 0,
                componentType: 'ammo',
                componentName: 'ISAMS Ammo',
                ammoBinId: intactBin.binId,
                destroyed: true,
              },
            ],
          },
        }),
        incomingAttackArc: FiringArc.Front,
        optionalRules: [],
      });
      expect(critDestroyedAmmoBin.invalid?.incomingWeaponId).toBe('lrm-10-1');

      const withBackupIntactBin = buildSelectedAMSWeaponMounts({
        selectedAMSWeaponIds: { 'lrm-10-1': 'ams-1' },
        incomingWeapons,
        targetWeapons: [ams],
        targetState: makeDefenderState({
          destroyedLocations: ['left_torso'],
          ammoState: {
            [destroyedLocBin.binId]: destroyedLocBin,
            [intactBin.binId]: intactBin,
          },
        }),
        incomingAttackArc: FiringArc.Front,
        optionalRules: [],
      });
      expect(withBackupIntactBin.invalid).toBeUndefined();
      expect(withBackupIntactBin.mounts?.['lrm-10-1']?.weaponId).toBe('ams-1');

      const laserAms = makeLaserAmsWeapon('laser-ams-1', {
        location: 'center_torso',
      });
      const laserAllowed = buildSelectedAMSWeaponMounts({
        selectedAMSWeaponIds: { 'lrm-10-1': 'laser-ams-1' },
        incomingWeapons,
        targetWeapons: [laserAms],
        targetState: makeDefenderState({
          destroyedLocations: ['left_torso'],
          ammoState: {},
        }),
        incomingAttackArc: FiringArc.Front,
        optionalRules: [],
      });
      expect(laserAllowed.invalid).toBeUndefined();
    });

    it('prevents double-assigning single-use AMS within one declaration and enforces PLAYTEST_3 2-shot and ammo budgets', () => {
      const twoLrms = [makeLrmAttack('lrm-10-1'), makeLrmAttack('lrm-10-2')];
      const threeLrms = [...twoLrms, makeLrmAttack('lrm-10-3')];
      const ams = makeAmsWeapon('ams-1');

      const standardDoubleAssign = buildSelectedAMSWeaponMounts({
        selectedAMSWeaponIds: {
          'lrm-10-1': 'ams-1',
          'lrm-10-2': 'ams-1',
        },
        incomingWeapons: twoLrms,
        targetWeapons: [ams],
        targetState: makeDefenderState(),
        incomingAttackArc: FiringArc.Front,
        optionalRules: [],
      });
      expect(standardDoubleAssign.invalid?.incomingWeaponId).toBe('lrm-10-2');
      expect(standardDoubleAssign.mounts).toBeUndefined();

      // PLAYTEST_3 allows 2 shots per phase (MegaMek MissileWeaponHandler.java:597-608),
      // not 3, and requires 2 usable ammo rounds for 2 ballistic interceptions.
      const playtestTwoAllowed = buildSelectedAMSWeaponMounts({
        selectedAMSWeaponIds: {
          'lrm-10-1': 'ams-1',
          'lrm-10-2': 'ams-1',
        },
        incomingWeapons: twoLrms,
        targetWeapons: [ams],
        targetState: makeDefenderState({
          ammoState: {
            'ams-bin-1': makeAmmoBin({ remainingRounds: 2 }),
          },
        }),
        incomingAttackArc: FiringArc.Front,
        optionalRules: ['PLAYTEST_3'],
      });
      expect(playtestTwoAllowed.invalid).toBeUndefined();
      expect(Object.keys(playtestTwoAllowed.mounts ?? {})).toEqual([
        'lrm-10-1',
        'lrm-10-2',
      ]);

      const playtestInsufficientAmmo = buildSelectedAMSWeaponMounts({
        selectedAMSWeaponIds: {
          'lrm-10-1': 'ams-1',
          'lrm-10-2': 'ams-1',
        },
        incomingWeapons: twoLrms,
        targetWeapons: [ams],
        targetState: makeDefenderState({
          ammoState: {
            'ams-bin-1': makeAmmoBin({ remainingRounds: 1 }),
          },
        }),
        incomingAttackArc: FiringArc.Front,
        optionalRules: ['PLAYTEST_3'],
      });
      expect(playtestInsufficientAmmo.invalid?.incomingWeaponId).toBe(
        'lrm-10-2',
      );

      const playtestThirdBlocked = buildSelectedAMSWeaponMounts({
        selectedAMSWeaponIds: {
          'lrm-10-1': 'ams-1',
          'lrm-10-2': 'ams-1',
          'lrm-10-3': 'ams-1',
        },
        incomingWeapons: threeLrms,
        targetWeapons: [ams],
        targetState: makeDefenderState({
          ammoState: {
            'ams-bin-1': makeAmmoBin({ remainingRounds: 5 }),
          },
        }),
        incomingAttackArc: FiringArc.Front,
        optionalRules: ['PLAYTEST_3'],
      });
      expect(playtestThirdBlocked.invalid?.incomingWeaponId).toBe('lrm-10-3');

      const multiUseThreeAllowed = buildSelectedAMSWeaponMounts({
        selectedAMSWeaponIds: {
          'lrm-10-1': 'ams-1',
          'lrm-10-2': 'ams-1',
          'lrm-10-3': 'ams-1',
        },
        incomingWeapons: threeLrms,
        targetWeapons: [makeAmsWeapon('ams-1', { amsMultiUse: true })],
        targetState: makeDefenderState({
          ammoState: {
            'ams-bin-1': makeAmmoBin({ remainingRounds: 3 }),
          },
        }),
        incomingAttackArc: FiringArc.Front,
        optionalRules: [],
      });
      expect(multiUseThreeAllowed.invalid).toBeUndefined();
      expect(Object.keys(multiUseThreeAllowed.mounts ?? {})).toEqual([
        'lrm-10-1',
        'lrm-10-2',
        'lrm-10-3',
      ]);
    });
  });

  describe('Core attack resolution (resolveSelectedAMSCluster)', () => {
    it('blocks stale destroyed, location-destroyed (via weaponLocationById or criticalSlotManifest), jammed, shutdown, and off-field defender AMS without side effects', () => {
      const blockedCases: ReadonlyArray<{
        readonly label: string;
        readonly setup: () => {
          readonly session: IGameSession;
          readonly payload: IAttackDeclaredPayload;
        };
      }> = [
        {
          label: 'critically destroyed AMS',
          setup: () =>
            createResolutionSession({
              defenderEvents: (s) => [
                createCriticalHitResolvedEvent({
                  gameId: s.id,
                  sequence: s.events.length,
                  turn: s.currentState.turn,
                  phase: GamePhase.WeaponAttack,
                  unitId: 'defender-1',
                  location: 'center_torso',
                  slotIndex: 0,
                  componentType: 'weapon',
                  componentName: 'Anti-Missile System',
                  effect: 'weapon_destroyed',
                  destroyed: true,
                  weaponId: 'ams-1',
                }),
              ],
            }),
        },
        {
          label: 'destroyedEquipment AMS',
          setup: () =>
            createResolutionSession({
              defenderEvents: (s) => [
                createCriticalHitResolvedEvent({
                  gameId: s.id,
                  sequence: s.events.length,
                  turn: s.currentState.turn,
                  phase: GamePhase.WeaponAttack,
                  unitId: 'defender-1',
                  location: 'center_torso',
                  slotIndex: 0,
                  componentType: 'equipment',
                  componentName: 'Anti-Missile System',
                  effect: 'equipment_destroyed',
                  destroyed: true,
                }),
              ],
            }),
        },
        {
          label: 'destroyed location via weaponLocationById',
          setup: () =>
            createResolutionSession({
              defenderStateOverrides: {
                destroyedLocations: ['left_torso'],
                weaponLocationById: { 'ams-1': 'left_torso' },
              },
            }),
        },
        {
          label:
            'destroyed location via criticalSlotManifest (no weaponLocationById)',
          setup: () =>
            createResolutionSession({
              defenderCriticalSlotManifest: {
                left_torso: [
                  {
                    slotIndex: 0,
                    componentType: 'weapon',
                    componentName: 'Anti-Missile System',
                    weaponId: 'ams-1',
                    destroyed: false,
                  },
                ],
              },
              defenderEvents: (s) => [
                createDamageAppliedEvent({
                  gameId: s.id,
                  sequence: s.events.length,
                  turn: s.currentState.turn,
                  unitId: 'defender-1',
                  location: 'left_torso',
                  damage: 20,
                  armorRemaining: 0,
                  structureRemaining: 0,
                  locationDestroyed: true,
                }),
              ],
            }),
        },
        {
          label: 'manifest-destroyed AMS slot',
          setup: () =>
            createResolutionSession({
              defenderStateOverrides: {
                criticalSlotManifest: {
                  center_torso: [
                    {
                      slotIndex: 0,
                      componentType: 'weapon',
                      componentName: 'Anti-Missile System',
                      weaponId: 'ams-1',
                      destroyed: true,
                    },
                  ],
                },
              },
            }),
        },
        {
          label: 'jammed AMS',
          setup: () =>
            createResolutionSession({
              defenderStateOverrides: {
                jammedWeapons: ['ams-1'],
              },
            }),
        },
        {
          label: 'shutdown defender',
          setup: () =>
            createResolutionSession({
              defenderEvents: (s) => [
                createShutdownCheckEvent({
                  gameId: s.id,
                  sequence: s.events.length,
                  turn: s.currentState.turn,
                  phase: GamePhase.Heat,
                  unitId: 'defender-1',
                  heatLevel: 18,
                  targetNumber: 6,
                  roll: 4,
                  shutdownOccurred: true,
                }),
              ],
            }),
        },
        {
          label: 'destroyed defender',
          setup: () =>
            createResolutionSession({
              defenderEvents: (s) => [
                createUnitDestroyedEvent({
                  gameId: s.id,
                  sequence: s.events.length,
                  turn: s.currentState.turn,
                  phase: GamePhase.WeaponAttack,
                  unitId: 'defender-1',
                  cause: 'ct_destroyed',
                  options: { killerUnitId: 'attacker-1' },
                }),
              ],
            }),
        },
        {
          label: 'ejected defender',
          setup: () =>
            createResolutionSession({
              defenderEvents: (s) => [
                createUnitEjectedEvent(
                  s.id,
                  s.events.length,
                  s.currentState.turn,
                  GamePhase.WeaponAttack,
                  'defender-1',
                  'player_declared',
                ),
              ],
            }),
        },
        {
          label: 'retreated defender',
          setup: () =>
            createResolutionSession({
              defenderEvents: (s) => [
                createUnitRetreatedEvent(
                  s.id,
                  s.events.length,
                  s.currentState.turn,
                  GamePhase.Movement,
                  'defender-1',
                  'east',
                ),
              ],
            }),
        },
      ];

      for (const testCase of blockedCases) {
        const { payload, session } = testCase.setup();
        const result = resolveSelectedAMSCluster({
          session,
          payload,
          weaponId: 'lrm-10-1',
          weaponName: 'LRM-10',
          damage: 10,
          attackerId: 'attacker-1',
          targetId: 'defender-1',
          incomingArc: FiringArc.Front,
          diceRoller: () => createDiceRoll(6, 6),
        });
        expect({ label: testCase.label, result }).toEqual({
          label: testCase.label,
          result: undefined,
        });
      }
    });

    it('preserves reactive AMS resolution when defender pilot is unconscious', () => {
      const { payload, session } = createResolutionSession({
        defenderEvents: (s) => [
          createPilotHitEvent({
            gameId: s.id,
            sequence: s.events.length,
            turn: s.currentState.turn,
            phase: GamePhase.WeaponAttack,
            unitId: 'defender-1',
            wounds: 1,
            totalWounds: 1,
            source: 'head_hit',
            consciousnessCheckRequired: true,
            consciousnessCheckPassed: false,
          }),
        ],
      });
      expect(session.currentState.units['defender-1'].pilotConscious).toBe(
        false,
      );
      const result = resolveSelectedAMSCluster({
        session,
        payload,
        weaponId: 'lrm-10-1',
        weaponName: 'LRM-10',
        damage: 10,
        attackerId: 'attacker-1',
        targetId: 'defender-1',
        incomingArc: FiringArc.Front,
        diceRoller: () => createDiceRoll(6, 6),
      });

      expect(result).toBeDefined();
      expect(result!.damage).toBe(6);
      expect(
        result!.session.events.some(
          (event) => event.type === GameEventType.AMSInterception,
        ),
      ).toBe(true);
    });

    it('skips destroyed-location AMS ammo bins and consumes from an intact backup bin, or aborts when no usable bin remains', () => {
      const noUsableAmmo = createResolutionSession({
        defenderAmmoConstruction: [
          {
            binId: 'ams-bin-lt',
            weaponType: 'ams',
            location: 'left_torso',
            maxRounds: 12,
            damagePerRound: 1,
            isExplosive: true,
          },
        ],
        defenderEvents: (s) => [
          createDamageAppliedEvent({
            gameId: s.id,
            sequence: s.events.length,
            turn: s.currentState.turn,
            unitId: 'defender-1',
            location: 'left_torso',
            damage: 20,
            armorRemaining: 0,
            structureRemaining: 0,
            locationDestroyed: true,
          }),
        ],
      });
      expect(
        resolveSelectedAMSCluster({
          session: noUsableAmmo.session,
          payload: noUsableAmmo.payload,
          weaponId: 'lrm-10-1',
          weaponName: 'LRM-10',
          damage: 10,
          attackerId: 'attacker-1',
          targetId: 'defender-1',
          incomingArc: FiringArc.Front,
          diceRoller: () => createDiceRoll(6, 6),
        }),
      ).toBeUndefined();

      const withBackupBin = createResolutionSession({
        defenderAmmoConstruction: [
          {
            binId: 'ams-bin-lt',
            weaponType: 'ams',
            location: 'left_torso',
            maxRounds: 12,
            damagePerRound: 1,
            isExplosive: true,
          },
          {
            binId: 'ams-bin-rt',
            weaponType: 'ams',
            location: 'right_torso',
            maxRounds: 3,
            damagePerRound: 1,
            isExplosive: true,
          },
        ],
        defenderEvents: (s) => [
          createDamageAppliedEvent({
            gameId: s.id,
            sequence: s.events.length,
            turn: s.currentState.turn,
            unitId: 'defender-1',
            location: 'left_torso',
            damage: 20,
            armorRemaining: 0,
            structureRemaining: 0,
            locationDestroyed: true,
          }),
        ],
      });
      const resolved = resolveSelectedAMSCluster({
        session: withBackupBin.session,
        payload: withBackupBin.payload,
        weaponId: 'lrm-10-1',
        weaponName: 'LRM-10',
        damage: 10,
        attackerId: 'attacker-1',
        targetId: 'defender-1',
        incomingArc: FiringArc.Front,
        diceRoller: () => createDiceRoll(6, 6),
      });
      expect(resolved).toBeDefined();
      expect(
        resolved!.session.currentState.units['defender-1'].ammoState?.[
          'ams-bin-lt'
        ].remainingRounds,
      ).toBe(12);
      expect(
        resolved!.session.currentState.units['defender-1'].ammoState?.[
          'ams-bin-rt'
        ].remainingRounds,
      ).toBe(2);
      const consumedEvent = resolved!.session.events.find(
        (event) => event.type === GameEventType.AmmoConsumed,
      );
      const interceptionEvent = resolved!.session.events.find(
        (event) => event.type === GameEventType.AMSInterception,
      );
      expect(consumedEvent?.payload).toMatchObject({
        unitId: 'defender-1',
        binId: 'ams-bin-rt',
        roundsConsumed: 1,
        roundsRemaining: 2,
      });
      expect(interceptionEvent?.payload).toMatchObject({
        defenderId: 'defender-1',
        targetId: 'defender-1',
        attackerId: 'attacker-1',
        incomingWeaponId: 'lrm-10-1',
        amsWeaponId: 'ams-1',
        resolution: 'cluster-table',
        clusterModifier: -4,
        ammoConsumed: 1,
        ammoBinId: 'ams-bin-rt',
        ammoRemaining: 2,
      });
    });

    it('rejects tampered non-AMS mount snapshots and prevents double firing/charging on the same incoming salvo or beyond PLAYTEST_3 shot cap', () => {
      const tampered = createResolutionSession({
        selectedAMSWeaponIds: { 'lrm-10-1': 'medium-laser-1' },
        selectedAMSWeaponMounts: {
          'lrm-10-1': {
            weaponId: 'medium-laser-1',
            weaponName: 'Medium Laser',
            heat: 3,
          },
        },
      });
      expect(
        resolveSelectedAMSCluster({
          session: tampered.session,
          payload: tampered.payload,
          weaponId: 'lrm-10-1',
          weaponName: 'LRM-10',
          damage: 10,
          attackerId: 'attacker-1',
          targetId: 'defender-1',
          incomingArc: FiringArc.Front,
          diceRoller: () => createDiceRoll(6, 6),
        }),
      ).toBeUndefined();

      // Even with amsMultiUse, invoking resolution a second time for the SAME
      // incoming attack must not double-fire or double-charge ammo.
      const multiUse = createResolutionSession({
        selectedAMSWeaponMounts: {
          'lrm-10-1': {
            weaponId: 'ams-1',
            weaponName: 'Anti-Missile System',
            heat: 1,
            ammoWeaponType: 'ams',
            amsMultiUse: true,
          },
        },
      });
      const firstPass = resolveSelectedAMSCluster({
        session: multiUse.session,
        payload: multiUse.payload,
        weaponId: 'lrm-10-1',
        weaponName: 'LRM-10',
        damage: 10,
        attackerId: 'attacker-1',
        targetId: 'defender-1',
        incomingArc: FiringArc.Front,
        diceRoller: () => createDiceRoll(6, 6),
      });
      expect(firstPass).toBeDefined();
      const secondPassSameSalvo = resolveSelectedAMSCluster({
        session: firstPass!.session,
        payload: multiUse.payload,
        weaponId: 'lrm-10-1',
        weaponName: 'LRM-10',
        damage: 10,
        attackerId: 'attacker-1',
        targetId: 'defender-1',
        incomingArc: FiringArc.Front,
        diceRoller: () => createDiceRoll(6, 6),
      });
      expect(secondPassSameSalvo).toBeUndefined();

      // PLAYTEST_3 allows 2 shots per phase and blocks a 3rd.
      const playtest = createResolutionSession({
        optionalRules: ['PLAYTEST_3'],
        incomingWeapons: [
          makeLrmAttack('lrm-10-1'),
          makeLrmAttack('lrm-10-2'),
          makeLrmAttack('lrm-10-3'),
        ],
        selectedAMSWeaponIds: {
          'lrm-10-1': 'ams-1',
          'lrm-10-2': 'ams-1',
          'lrm-10-3': 'ams-1',
        },
        selectedAMSWeaponMounts: {
          'lrm-10-1': {
            weaponId: 'ams-1',
            weaponName: 'Anti-Missile System',
            heat: 1,
            ammoWeaponType: 'ams',
          },
          'lrm-10-2': {
            weaponId: 'ams-1',
            weaponName: 'Anti-Missile System',
            heat: 1,
            ammoWeaponType: 'ams',
          },
          'lrm-10-3': {
            weaponId: 'ams-1',
            weaponName: 'Anti-Missile System',
            heat: 1,
            ammoWeaponType: 'ams',
          },
        },
      });
      const shot1 = resolveSelectedAMSCluster({
        session: playtest.session,
        payload: playtest.payload,
        weaponId: 'lrm-10-1',
        weaponName: 'LRM-10',
        damage: 10,
        attackerId: 'attacker-1',
        targetId: 'defender-1',
        incomingArc: FiringArc.Front,
        diceRoller: () => createDiceRoll(6, 6),
      });
      expect(shot1).toBeDefined();
      const shot2 = resolveSelectedAMSCluster({
        session: shot1!.session,
        payload: playtest.payload,
        weaponId: 'lrm-10-2',
        weaponName: 'LRM-10',
        damage: 10,
        attackerId: 'attacker-1',
        targetId: 'defender-1',
        incomingArc: FiringArc.Front,
        diceRoller: () => createDiceRoll(6, 6),
      });
      expect(shot2).toBeDefined();
      const shot3 = resolveSelectedAMSCluster({
        session: shot2!.session,
        payload: playtest.payload,
        weaponId: 'lrm-10-3',
        weaponName: 'LRM-10',
        damage: 10,
        attackerId: 'attacker-1',
        targetId: 'defender-1',
        incomingArc: FiringArc.Front,
        diceRoller: () => createDiceRoll(6, 6),
      });
      expect(shot3).toBeUndefined();
      expect(
        shot2!.session.events.filter(
          (event) => event.type === GameEventType.AMSInterception,
        ),
      ).toHaveLength(2);
    });
  });

  describe('Simulation interception (weaponAttackAMS.ts)', () => {
    it('enforces live mount legality, defender operability (preserving unconscious pilot), usable ammo, and explicit choice without fallback', () => {
      const ams0 = makeAmsWeapon('ams-0', { location: 'left_torso' });
      const ams1 = makeAmsWeapon('ams-1', { location: 'right_torso' });
      const bin = makeAmmoBin({ location: 'center_torso', remainingRounds: 4 });

      // Automatic mode skips critically destroyed ams-0 and picks operable ams-1.
      const autoSkippedCrit = resolveAMSInterception({
        incomingProjectiles: 6,
        rackSize: 10,
        clusterRoll: 7,
        clusterModifier: 0,
        clusterDice: [3, 4],
        incomingAttackArc: FiringArc.Front,
        targetWeapons: [ams0, ams1],
        targetAmmoState: { [bin.binId]: bin },
        targetState: makeDefenderState({
          componentDamage: {
            ...makeDefenderState().componentDamage!,
            weaponsDestroyed: ['ams-0'],
          },
        }),
      });
      expect(autoSkippedCrit?.amsWeaponId).toBe('ams-1');

      // Explicit choice of critically destroyed ams-0 does NOT fall back to ams-1.
      const explicitDestroyedNoFallback = resolveAMSInterception({
        incomingProjectiles: 6,
        rackSize: 10,
        clusterRoll: 7,
        clusterModifier: 0,
        clusterDice: [3, 4],
        incomingAttackArc: FiringArc.Front,
        targetWeapons: [ams0, ams1],
        targetAmmoState: { [bin.binId]: bin },
        targetState: makeDefenderState({
          componentDamage: {
            ...makeDefenderState().componentDamage!,
            weaponsDestroyed: ['ams-0'],
          },
        }),
        selectedAMSWeaponId: 'ams-0',
      });
      expect(explicitDestroyedNoFallback).toBeUndefined();

      // Location-destroyed and jammed mounts are blocked.
      expect(
        resolveAMSInterception({
          incomingProjectiles: 6,
          rackSize: 10,
          clusterRoll: 7,
          clusterModifier: 0,
          clusterDice: [3, 4],
          incomingAttackArc: FiringArc.Front,
          targetWeapons: [ams0],
          targetAmmoState: { [bin.binId]: bin },
          targetState: makeDefenderState({
            destroyedLocations: ['left_torso'],
          }),
        }),
      ).toBeUndefined();

      expect(
        resolveAMSInterception({
          incomingProjectiles: 6,
          rackSize: 10,
          clusterRoll: 7,
          clusterModifier: 0,
          clusterDice: [3, 4],
          incomingAttackArc: FiringArc.Front,
          targetWeapons: [ams0],
          targetAmmoState: { [bin.binId]: bin },
          targetState: makeDefenderState({
            jammedWeapons: ['ams-0'],
          }),
        }),
      ).toBeUndefined();

      // Shutdown and off-field defenders cannot intercept (cluster or single-missile).
      for (const override of [
        { shutdown: true },
        { destroyed: true },
        { hasEjected: true },
        { hasRetreated: true },
      ] satisfies Partial<IUnitGameState>[]) {
        expect(
          resolveAMSInterception({
            incomingProjectiles: 6,
            rackSize: 10,
            clusterRoll: 7,
            clusterModifier: 0,
            clusterDice: [3, 4],
            incomingAttackArc: FiringArc.Front,
            targetWeapons: [ams0],
            targetAmmoState: { [bin.binId]: bin },
            targetState: makeDefenderState(override),
          }),
        ).toBeUndefined();

        expect(
          resolveSingleMissileAMSInterception({
            d6Roller: () => 2,
            incomingAttackArc: FiringArc.Front,
            targetWeapons: [ams0],
            targetAmmoState: { [bin.binId]: bin },
            targetState: makeDefenderState(override),
          }),
        ).toBeUndefined();
      }

      // Unconscious pilot on powered-on on-field defender STILL intercepts.
      const thunderbolt = makeThunderboltWeapon();
      const unconsciousSingle = resolveSingleMissileAMSWeaponHit({
        baseWeapon: thunderbolt,
        shotWeapon: thunderbolt,
        d6Roller: () => 2,
        incomingAttackArc: FiringArc.Front,
        targetWeapons: [ams0],
        targetAmmoState: { [bin.binId]: bin },
        targetState: makeDefenderState({
          pilotConscious: false,
          shutdown: false,
          destroyed: false,
        }),
      });
      expect(unconsciousSingle.amsInterception?.amsWeaponId).toBe('ams-0');
      expect(unconsciousSingle.projectileCount).toBe(0);

      // Destroyed-location ammo bin cannot feed ballistic AMS.
      const destroyedLocBin = makeAmmoBin({
        binId: 'ams-bin-lt',
        location: 'left_torso',
        remainingRounds: 4,
      });
      expect(
        resolveAMSInterception({
          incomingProjectiles: 6,
          rackSize: 10,
          clusterRoll: 7,
          clusterModifier: 0,
          clusterDice: [3, 4],
          incomingAttackArc: FiringArc.Front,
          targetWeapons: [ams1],
          targetAmmoState: { [destroyedLocBin.binId]: destroyedLocBin },
          targetState: makeDefenderState({
            destroyedLocations: ['left_torso'],
            ammoState: { [destroyedLocBin.binId]: destroyedLocBin },
          }),
        }),
      ).toBeUndefined();

      // PLAYTEST_3 2-shot cap in runner: 1 prior use is allowed, 2 prior uses is blocked.
      const playtestSecondShot = resolveAMSInterception({
        incomingProjectiles: 6,
        rackSize: 10,
        clusterRoll: 7,
        clusterModifier: 0,
        clusterDice: [3, 4],
        incomingAttackArc: FiringArc.Front,
        targetWeapons: [ams0],
        targetAmmoState: { [bin.binId]: bin },
        unavailableAMSWeaponIds: ['ams-0'],
        targetState: makeDefenderState({
          weaponsFiredThisTurn: ['ams-0'],
        }),
        optionalRules: ['PLAYTEST_3'],
      });
      expect(playtestSecondShot?.amsWeaponId).toBe('ams-0');

      const playtestThirdShotBlocked = resolveAMSInterception({
        incomingProjectiles: 6,
        rackSize: 10,
        clusterRoll: 7,
        clusterModifier: 0,
        clusterDice: [3, 4],
        incomingAttackArc: FiringArc.Front,
        targetWeapons: [ams0],
        targetAmmoState: { [bin.binId]: bin },
        unavailableAMSWeaponIds: ['ams-0', 'ams-0'],
        targetState: makeDefenderState({
          weaponsFiredThisTurn: ['ams-0', 'ams-0'],
        }),
        optionalRules: ['PLAYTEST_3'],
      });
      expect(playtestThirdShotBlocked).toBeUndefined();
    });

    it('rejects cross-declaration single-use AMS double reservation when session events are passed to buildSelectedAMSWeaponMounts', () => {
      const { session } = createResolutionSession({
        selectedAMSWeaponIds: { 'lrm-10-1': 'ams-1' },
      });
      const result = buildSelectedAMSWeaponMounts({
        selectedAMSWeaponIds: { 'lrm-10-2': 'ams-1' },
        incomingWeapons: [makeLrmAttack('lrm-10-2')],
        targetWeapons: [makeAmsWeapon('ams-1')],
        targetState: session.currentState.units['defender-1'],
        incomingAttackArc: FiringArc.Front,
        optionalRules: [],
        events: session.events,
        turn: session.currentState.turn,
      });
      expect(result.invalid?.incomingWeaponId).toBe('lrm-10-2');
      expect(result.mounts).toBeUndefined();
    });
  });
});
