/**
 * Dedicated Simulation Runner reactive AMS handoff tests (§1 targetState,
 * §2 usable ammo consumption, and per-phase shot caps).
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `MissileWeaponHandler.java:511-543,586-616`
 * - `Entity.java:8408-8446,13871-13943`
 * - `Mounted.java:759-771,986-991`
 */

import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import {
  Facing,
  GameEventType,
  type IAMSInterceptionPayload,
  type IAmmoConsumedPayload,
  type IAmmoSlotState,
  type IAttackResolvedPayload,
  type IGameEvent,
  type IUnitGameState,
} from '@/types/gameplay';

import type { IAIPlayer } from '../../ai/IAIPlayer';
import type { IWeapon } from '../../ai/types';

import { InvariantRunner } from '../../invariants/InvariantRunner';
import { type IViolation } from '../../invariants/types';
import { runAttackPhase } from '../phases/weaponAttack';
import { applyAMSInterceptionResult } from '../phases/weaponAttackAMSResolution';
import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import {
  ScriptedAttackAI,
  ScriptedMultiWeaponAttackAI,
  ScriptedSelectedAMSAttackAI,
  SequenceRandom,
  buildScenario,
  createAMS,
  createLRM10,
  createStreakSRM6,
  createThunderbolt10,
  runPhaseWithResult,
} from './weaponAttackEvents.test-helpers';

function makeAmmoBin(overrides: Partial<IAmmoSlotState> = {}): IAmmoSlotState {
  return {
    binId: 'ams-bin',
    weaponType: 'ams',
    location: 'center_torso',
    remainingRounds: 12,
    maxRounds: 12,
    isExplosive: true,
    ...overrides,
  };
}

function runAttackPhaseWithManifests(options: {
  readonly state: ReturnType<typeof buildScenario>['state'];
  readonly weaponsByUnit: ReturnType<typeof buildScenario>['weaponsByUnit'];
  readonly botPlayer: IAIPlayer;
  readonly random: SequenceRandom;
  readonly manifestsByUnit?: Map<string, CriticalSlotManifest>;
  readonly optionalRules?: readonly string[];
}): {
  readonly events: readonly IGameEvent[];
  readonly state: ReturnType<typeof buildScenario>['state'];
} {
  const events: IGameEvent[] = [];
  const violations: IViolation[] = [];
  const state = runAttackPhase({
    state: options.state,
    botPlayer: options.botPlayer,
    invariantRunner: new InvariantRunner(),
    violations,
    events,
    gameId: options.state.gameId,
    random: options.random,
    weaponsByUnit: options.weaponsByUnit,
    manifestsByUnit: options.manifestsByUnit,
    optionalRules: options.optionalRules,
  });
  return { events, state };
}

describe('Simulation Runner reactive AMS handoffs (§1-2)', () => {
  describe('§1 targetState threading through runAttackPhase', () => {
    it('blocks shut-down defenders on LRM, Streak, and single-missile Thunderbolt while preserving unconscious-pilot reactive AMS', () => {
      const ams = createAMS('ams-0');
      const amsBin = makeAmmoBin({
        binId: 'ams-bin',
        weaponType: 'ams',
        location: 'center_torso',
        remainingRounds: 6,
      });

      const weapons: readonly IWeapon[] = [
        createLRM10('lrm-10-0'),
        createStreakSRM6('streak-srm-6-0'),
        createThunderbolt10('thunderbolt-10-0'),
      ];

      for (const weapon of weapons) {
        const shutdownScenario = buildScenario({
          attackerWeapons: [weapon],
          attackerStateOverride: { gunnery: 0 },
          targetPosition: { q: 7, r: 0 },
          targetWeapons: [ams],
          targetStateOverride: {
            shutdown: true,
            ammoState: { [amsBin.binId]: amsBin },
          },
        });
        const shutdownResult = runPhaseWithResult({
          ...shutdownScenario,
          botPlayer: new ScriptedAttackAI(weapon.id),
          random: new SequenceRandom([6, 6, 3, 4, 2, 3, 4]),
        });
        expect(
          shutdownResult.events.filter(
            (event) => event.type === GameEventType.AMSInterception,
          ),
        ).toHaveLength(0);
        expect(
          shutdownResult.events.some(
            (event) =>
              event.type === GameEventType.AmmoConsumed &&
              (event.payload as IAmmoConsumedPayload).unitId === 'opponent-1',
          ),
        ).toBe(false);
        expect(
          shutdownResult.state.units['opponent-1'].weaponsFiredThisTurn,
        ).toEqual([]);
        expect(
          shutdownResult.state.units['opponent-1'].ammoState?.[amsBin.binId]
            .remainingRounds,
        ).toBe(6);
      }

      // MegaMek MissileWeaponHandler.java:536-543, Entity.java:8408-8446:
      // unconscious pilot on a powered-on, on-field unit STILL fires reactive AMS.
      for (const weapon of [
        createLRM10('lrm-10-0'),
        createThunderbolt10('thunderbolt-10-0'),
      ]) {
        const unconsciousScenario = buildScenario({
          attackerWeapons: [weapon],
          attackerStateOverride: { gunnery: 0 },
          targetPosition: { q: 7, r: 0 },
          targetWeapons: [ams],
          targetStateOverride: {
            pilotConscious: false,
            shutdown: false,
            destroyed: false,
            ammoState: { [amsBin.binId]: amsBin },
          },
        });
        const unconsciousResult = runPhaseWithResult({
          ...unconsciousScenario,
          botPlayer: new ScriptedAttackAI(weapon.id),
          random: new SequenceRandom([6, 6, 3, 4, 2, 3, 4]),
        });
        expect(
          unconsciousResult.events.filter(
            (event) => event.type === GameEventType.AMSInterception,
          ),
        ).toHaveLength(1);
        expect(
          unconsciousResult.state.units['opponent-1'].ammoState?.[amsBin.binId]
            .remainingRounds,
        ).toBe(5);
      }
    });

    it('blocks critically destroyed, equipment-destroyed, location-destroyed, jammed, and manifest-destroyed AMS mounts without fallback on explicit selection', () => {
      const lrm = createLRM10('lrm-10-0');
      const ams0: IWeapon = { ...createAMS('ams-0'), location: 'left_torso' };
      const ams1: IWeapon = { ...createAMS('ams-1'), location: 'right_torso' };
      const amsBin = makeAmmoBin({
        binId: 'ams-bin',
        weaponType: 'ams',
        location: 'center_torso',
        remainingRounds: 4,
      });

      const singleBlockedCases: ReadonlyArray<{
        readonly label: string;
        readonly targetStateOverride?: Partial<IUnitGameState>;
        readonly manifestsByUnit?: Map<string, CriticalSlotManifest>;
      }> = [
        {
          label: 'componentDamage.weaponsDestroyed',
          targetStateOverride: {
            componentDamage: {
              ...DEFAULT_COMPONENT_DAMAGE,
              weaponsDestroyed: ['ams-0'],
            },
          },
        },
        {
          label: 'destroyedEquipment',
          targetStateOverride: {
            destroyedEquipment: ['Anti-Missile System'],
          },
        },
        {
          label: 'destroyedLocations',
          targetStateOverride: {
            destroyedLocations: ['left_torso'],
          },
        },
        {
          label: 'jammedWeapons',
          targetStateOverride: {
            jammedWeapons: ['ams-0'],
          },
        },
        {
          label: 'live manifestsByUnit destroyed AMS slot',
          manifestsByUnit: new Map<string, CriticalSlotManifest>([
            [
              'opponent-1',
              {
                left_torso: [
                  {
                    slotIndex: 0,
                    componentType: 'weapon',
                    componentName: 'Anti-Missile System',
                    weaponId: 'ams-0',
                    destroyed: true,
                  },
                ],
              },
            ],
          ]),
        },
      ];

      for (const testCase of singleBlockedCases) {
        const scenario = buildScenario({
          attackerWeapons: [lrm],
          attackerStateOverride: { gunnery: 0 },
          targetPosition: { q: 7, r: 0 },
          targetWeapons: [ams0],
          targetStateOverride: {
            ammoState: { [amsBin.binId]: amsBin },
            ...testCase.targetStateOverride,
          },
        });
        const result = runAttackPhaseWithManifests({
          ...scenario,
          botPlayer: new ScriptedAttackAI(lrm.id),
          random: new SequenceRandom([6, 6, 3, 4, 3, 4]),
          manifestsByUnit: testCase.manifestsByUnit,
        });
        const interceptions = result.events.filter(
          (event) => event.type === GameEventType.AMSInterception,
        );
        expect({ label: testCase.label, count: interceptions.length }).toEqual({
          label: testCase.label,
          count: 0,
        });
        expect(
          result.state.units['opponent-1'].ammoState?.[amsBin.binId]
            .remainingRounds,
        ).toBe(4);
      }

      // Automatic mode skips critically destroyed ams-0 and selects intact ams-1.
      const autoScenario = buildScenario({
        attackerWeapons: [lrm],
        attackerStateOverride: { gunnery: 0 },
        targetPosition: { q: 7, r: 0 },
        targetWeapons: [ams0, ams1],
        targetStateOverride: {
          ammoState: { [amsBin.binId]: amsBin },
          componentDamage: {
            ...DEFAULT_COMPONENT_DAMAGE,
            weaponsDestroyed: ['ams-0'],
          },
        },
      });
      const autoResult = runPhaseWithResult({
        ...autoScenario,
        botPlayer: new ScriptedAttackAI(lrm.id),
        random: new SequenceRandom([6, 6, 3, 4, 3, 4]),
      });
      const autoInterception = autoResult.events.find(
        (event) => event.type === GameEventType.AMSInterception,
      );
      expect(
        (autoInterception?.payload as IAMSInterceptionPayload | undefined)
          ?.amsWeaponId,
      ).toBe('ams-1');

      // Explicit choice of critically destroyed ams-0 must NOT fall back to ams-1.
      const explicitResult = runPhaseWithResult({
        ...autoScenario,
        botPlayer: new ScriptedSelectedAMSAttackAI(lrm.id, 'ams-0'),
        random: new SequenceRandom([6, 6, 3, 4, 3, 4]),
      });
      expect(
        explicitResult.events.filter(
          (event) => event.type === GameEventType.AMSInterception,
        ),
      ).toHaveLength(0);
      expect(
        explicitResult.state.units['opponent-1'].ammoState?.[amsBin.binId]
          .remainingRounds,
      ).toBe(4);
      expect(
        explicitResult.state.units['opponent-1'].weaponsFiredThisTurn,
      ).toEqual([]);
    });
  });

  describe('§2 usable AMS ammo consumption and bin preservation', () => {
    it('blocks interception when only a destroyed-location or manifest-destroyed ammo bin exists', () => {
      const lrm = createLRM10('lrm-10-0');
      const ams: IWeapon = { ...createAMS('ams-0'), location: 'center_torso' };
      const destroyedLocBin = makeAmmoBin({
        binId: 'ams-bin-lt',
        weaponType: 'ams',
        location: 'left_torso',
        remainingRounds: 12,
      });

      const locScenario = buildScenario({
        attackerWeapons: [lrm],
        attackerStateOverride: { gunnery: 0 },
        targetPosition: { q: 7, r: 0 },
        targetWeapons: [ams],
        targetStateOverride: {
          destroyedLocations: ['left_torso'],
          ammoState: { [destroyedLocBin.binId]: destroyedLocBin },
        },
      });
      const locResult = runPhaseWithResult({
        ...locScenario,
        botPlayer: new ScriptedAttackAI(lrm.id),
        random: new SequenceRandom([6, 6, 3, 4, 3, 4]),
      });
      expect(
        locResult.events.filter(
          (event) => event.type === GameEventType.AMSInterception,
        ),
      ).toHaveLength(0);
      expect(
        locResult.state.units['opponent-1'].ammoState?.['ams-bin-lt']
          .remainingRounds,
      ).toBe(12);

      const critBinScenario = buildScenario({
        attackerWeapons: [lrm],
        attackerStateOverride: { gunnery: 0 },
        targetPosition: { q: 7, r: 0 },
        targetWeapons: [ams],
        targetStateOverride: {
          ammoState: { [destroyedLocBin.binId]: destroyedLocBin },
        },
      });
      const critBinManifest = new Map<string, CriticalSlotManifest>([
        [
          'opponent-1',
          {
            left_torso: [
              {
                slotIndex: 0,
                componentType: 'ammo',
                componentName: 'ISAMS Ammo',
                ammoBinId: 'ams-bin-lt',
                destroyed: true,
              },
            ],
          },
        ],
      ]);
      const critBinResult = runAttackPhaseWithManifests({
        ...critBinScenario,
        botPlayer: new ScriptedAttackAI(lrm.id),
        random: new SequenceRandom([6, 6, 3, 4, 3, 4]),
        manifestsByUnit: critBinManifest,
      });
      expect(
        critBinResult.events.filter(
          (event) => event.type === GameEventType.AMSInterception,
        ),
      ).toHaveLength(0);
      expect(
        critBinResult.state.units['opponent-1'].ammoState?.['ams-bin-lt']
          .remainingRounds,
      ).toBe(12);
    });

    it('skips destroyed-location and manifest-destroyed AMS bins, consumes from intact backup bin, and preserves all other bins', () => {
      const lrm = createLRM10('lrm-10-0');
      const ams: IWeapon = { ...createAMS('ams-0'), location: 'center_torso' };
      const destroyedLocBin = makeAmmoBin({
        binId: 'ams-bin-lt',
        weaponType: 'ams',
        location: 'left_torso',
        remainingRounds: 12,
      });
      const intactBackupBin = makeAmmoBin({
        binId: 'ams-bin-rt',
        weaponType: 'ams',
        location: 'right_torso',
        remainingRounds: 3,
      });
      const unrelatedLrmBin = makeAmmoBin({
        binId: 'lrm-bin-ct',
        weaponType: 'lrm-10',
        location: 'center_torso',
        remainingRounds: 24,
      });

      // Case A: first bin is in a destroyed location.
      const locScenario = buildScenario({
        attackerWeapons: [lrm],
        attackerStateOverride: { gunnery: 0 },
        targetPosition: { q: 7, r: 0 },
        targetWeapons: [ams],
        targetStateOverride: {
          destroyedLocations: ['left_torso'],
          ammoState: {
            [destroyedLocBin.binId]: destroyedLocBin,
            [intactBackupBin.binId]: intactBackupBin,
            [unrelatedLrmBin.binId]: unrelatedLrmBin,
          },
        },
      });
      const locResult = runPhaseWithResult({
        ...locScenario,
        botPlayer: new ScriptedAttackAI(lrm.id),
        random: new SequenceRandom([6, 6, 3, 4, 3, 4]),
      });
      const locInterception = locResult.events.find(
        (event) => event.type === GameEventType.AMSInterception,
      );
      const locAmmoEvent = locResult.events.find(
        (event) =>
          event.type === GameEventType.AmmoConsumed &&
          (event.payload as IAmmoConsumedPayload).unitId === 'opponent-1',
      );
      expect(locInterception?.payload).toMatchObject({
        amsWeaponId: 'ams-0',
        ammoBinId: 'ams-bin-rt',
        ammoRemaining: 2,
      });
      expect(locAmmoEvent?.payload).toMatchObject({
        unitId: 'opponent-1',
        binId: 'ams-bin-rt',
        roundsConsumed: 1,
        roundsRemaining: 2,
      });
      expect(
        locResult.state.units['opponent-1'].ammoState?.['ams-bin-lt']
          ?.remainingRounds,
      ).toBe(12);
      expect(
        locResult.state.units['opponent-1'].ammoState?.['ams-bin-rt']
          ?.remainingRounds,
      ).toBe(2);
      expect(
        locResult.state.units['opponent-1'].ammoState?.['lrm-bin-ct']
          ?.remainingRounds,
      ).toBe(24);

      // Case B: first bin is crit-destroyed in live manifestsByUnit.
      const manifestScenario = buildScenario({
        attackerWeapons: [lrm],
        attackerStateOverride: { gunnery: 0 },
        targetPosition: { q: 7, r: 0 },
        targetWeapons: [ams],
        targetStateOverride: {
          ammoState: {
            [destroyedLocBin.binId]: destroyedLocBin,
            [intactBackupBin.binId]: intactBackupBin,
            [unrelatedLrmBin.binId]: unrelatedLrmBin,
          },
        },
      });
      const manifests = new Map<string, CriticalSlotManifest>([
        [
          'opponent-1',
          {
            left_torso: [
              {
                slotIndex: 0,
                componentType: 'ammo',
                componentName: 'ISAMS Ammo',
                ammoBinId: 'ams-bin-lt',
                destroyed: true,
              },
            ],
          },
        ],
      ]);
      const manifestResult = runAttackPhaseWithManifests({
        ...manifestScenario,
        botPlayer: new ScriptedAttackAI(lrm.id),
        random: new SequenceRandom([6, 6, 3, 4, 3, 4]),
        manifestsByUnit: manifests,
      });
      const manifestInterception = manifestResult.events.find(
        (event) => event.type === GameEventType.AMSInterception,
      );
      expect(manifestInterception?.payload).toMatchObject({
        amsWeaponId: 'ams-0',
        ammoBinId: 'ams-bin-rt',
        ammoRemaining: 2,
      });
      expect(
        manifestResult.state.units['opponent-1'].ammoState?.['ams-bin-lt']
          ?.remainingRounds,
      ).toBe(12);
      expect(
        manifestResult.state.units['opponent-1'].ammoState?.['ams-bin-rt']
          ?.remainingRounds,
      ).toBe(2);
      expect(
        manifestResult.state.units['opponent-1'].ammoState?.['lrm-bin-ct']
          ?.remainingRounds,
      ).toBe(24);
    });

    it('fails closed in applyAMSInterceptionResult when no usable ballistic AMS bin exists', () => {
      const destroyedLocBin = makeAmmoBin({
        binId: 'ams-bin-lt',
        weaponType: 'ams',
        location: 'left_torso',
        remainingRounds: 12,
      });
      const scenario = buildScenario({
        attackerWeapons: [createLRM10()],
        targetStateOverride: {
          destroyedLocations: ['left_torso'],
          ammoState: { [destroyedLocBin.binId]: destroyedLocBin },
        },
      });
      const events: IGameEvent[] = [];
      const nextState = applyAMSInterceptionResult({
        currentState: scenario.state,
        events,
        gameId: scenario.state.gameId,
        attackerId: 'player-1',
        targetId: 'opponent-1',
        incomingWeaponId: 'lrm-10-0',
        interception: {
          resolution: 'cluster-table',
          amsWeaponId: 'ams-0',
          ammoWeaponType: 'ams',
          incomingProjectiles: 6,
          projectilesIntercepted: 3,
          projectilesRemaining: 3,
          ammoConsumed: 1,
          roll: [3, 4],
          clusterRoll: 7,
          clusterModifier: -4,
          modifiedClusterRoll: 3,
        },
      });

      expect(events).toHaveLength(0);
      expect(nextState.units['opponent-1'].weaponsFiredThisTurn).toEqual([]);
      expect(
        nextState.units['opponent-1'].ammoState?.['ams-bin-lt'].remainingRounds,
      ).toBe(12);
    });
  });

  describe('which volley the system takes', () => {
    it.each([
      ['the heavier of two hits', [6, 6, 6, 6], 'lrm-20-1'],
      ['the lighter one when the heavier misses', [6, 6, 1, 1], 'lrm-10-1'],
    ])('engages %s', (_, attackDice, engaged) => {
      const weapons = [
        createLRM10('lrm-10-1'),
        { ...createLRM10('lrm-20-1'), name: 'LRM 20', damage: 20 },
      ];
      const amsBin = makeAmmoBin({
        binId: 'ams-bin',
        weaponType: 'ams',
        location: 'center_torso',
        remainingRounds: 5,
      });
      const { events } = runPhaseWithResult({
        ...buildScenario({
          attackerWeapons: weapons,
          attackerPosition: { q: 0, r: -7 },
          // A target number of 4: the two dice of a 2 miss.
          attackerStateOverride: { gunnery: 4 },
          targetPosition: { q: 0, r: 0 },
          targetStateOverride: {
            facing: Facing.North,
            ammoState: { [amsBin.binId]: amsBin },
          },
          targetWeapons: [createAMS('ams-0')],
        }),
        botPlayer: new ScriptedMultiWeaponAttackAI(weapons.map((w) => w.id)),
        random: new SequenceRandom([...attackDice, 3, 4, 3, 4, 3, 4, 3, 4]),
      });

      expect(
        events
          .filter((event) => event.type === GameEventType.AMSInterception)
          .map(
            (event) =>
              (event.payload as IAMSInterceptionPayload).incomingWeaponId,
          ),
      ).toEqual([engaged]);
    });
  });

  describe('Runner per-phase shot cap handoffs (PLAYTEST_3 and amsMultiUse)', () => {
    it('enforces PLAYTEST_3 2-shot cap across 3 incoming LRMs and stops on the 3rd salvo', () => {
      const lrms = [
        createLRM10('lrm-10-1'),
        createLRM10('lrm-10-2'),
        createLRM10('lrm-10-3'),
      ];
      const ams = createAMS('ams-0');
      const amsBin = makeAmmoBin({
        binId: 'ams-bin',
        weaponType: 'ams',
        location: 'center_torso',
        remainingRounds: 5,
      });
      const scenario = buildScenario({
        attackerWeapons: lrms,
        attackerPosition: { q: 0, r: -7 },
        attackerStateOverride: { gunnery: 0 },
        targetPosition: { q: 0, r: 0 },
        targetStateOverride: {
          facing: Facing.North,
          ammoState: { [amsBin.binId]: amsBin },
        },
        targetWeapons: [ams],
      });

      const result = runPhaseWithResult({
        ...scenario,
        botPlayer: new ScriptedMultiWeaponAttackAI(lrms.map((w) => w.id)),
        // The three attack rolls come first, so the system can choose among
        // the hits; then each volley's cluster and location dice.
        random: new SequenceRandom([
          6, 6, 6, 6, 6, 6, 3, 4, 3, 4, 3, 4, 3, 4, 3, 4, 3, 4, 3, 4,
        ]),
        optionalRules: ['PLAYTEST_3'],
      });
      const interceptions = result.events.filter(
        (event) => event.type === GameEventType.AMSInterception,
      );
      const defenderAmmoEvents = result.events.filter(
        (event) =>
          event.type === GameEventType.AmmoConsumed &&
          (event.payload as IAmmoConsumedPayload).unitId === 'opponent-1',
      );
      const resolvedPayloads = result.events
        .filter((event) => event.type === GameEventType.AttackResolved)
        .map((event) => event.payload as IAttackResolvedPayload);

      expect(interceptions).toHaveLength(2);
      expect(defenderAmmoEvents).toHaveLength(2);
      expect(
        interceptions.map(
          (event) =>
            (event.payload as IAMSInterceptionPayload).incomingWeaponId,
        ),
      ).toEqual(['lrm-10-1', 'lrm-10-2']);
      expect(resolvedPayloads).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ weaponId: 'lrm-10-1', projectileCount: 3 }),
          expect.objectContaining({ weaponId: 'lrm-10-2', projectileCount: 3 }),
          expect.objectContaining({ weaponId: 'lrm-10-3', projectileCount: 6 }),
        ]),
      );
      expect(result.state.units['opponent-1'].weaponsFiredThisTurn).toEqual([
        'ams-0',
        'ams-0',
      ]);
      expect(
        result.state.units['opponent-1'].ammoState?.['ams-bin'].remainingRounds,
      ).toBe(3);
    });

    it('bounds amsMultiUse by usable ammo bins and never touches a destroyed-location bin', () => {
      const lrms = [
        createLRM10('lrm-10-1'),
        createLRM10('lrm-10-2'),
        createLRM10('lrm-10-3'),
      ];
      const ams: IWeapon = {
        ...createAMS('ams-0'),
        location: 'center_torso',
        amsMultiUse: true,
      };
      const destroyedLocBin = makeAmmoBin({
        binId: 'ams-bin-lt',
        weaponType: 'ams',
        location: 'left_torso',
        remainingRounds: 12,
      });
      const intactBin = makeAmmoBin({
        binId: 'ams-bin-rt',
        weaponType: 'ams',
        location: 'right_torso',
        remainingRounds: 2,
      });
      const scenario = buildScenario({
        attackerWeapons: lrms,
        attackerPosition: { q: 0, r: -7 },
        attackerStateOverride: { gunnery: 0 },
        targetPosition: { q: 0, r: 0 },
        targetStateOverride: {
          facing: Facing.North,
          destroyedLocations: ['left_torso'],
          ammoState: {
            [destroyedLocBin.binId]: destroyedLocBin,
            [intactBin.binId]: intactBin,
          },
        },
        targetWeapons: [ams],
      });

      const result = runPhaseWithResult({
        ...scenario,
        botPlayer: new ScriptedMultiWeaponAttackAI(lrms.map((w) => w.id)),
        random: new SequenceRandom([
          6, 6, 3, 4, 3, 4, 6, 6, 3, 4, 3, 4, 6, 6, 3, 4, 3, 4,
        ]),
      });
      const interceptions = result.events.filter(
        (event) => event.type === GameEventType.AMSInterception,
      );

      expect(interceptions).toHaveLength(2);
      expect(
        result.state.units['opponent-1'].ammoState?.['ams-bin-rt']
          .remainingRounds,
      ).toBe(0);
      expect(
        result.state.units['opponent-1'].ammoState?.['ams-bin-lt']
          .remainingRounds,
      ).toBe(12);
    });
  });
});
