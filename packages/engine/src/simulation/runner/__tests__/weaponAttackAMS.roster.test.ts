/**
 * Focused SimulationRunner tests for reactive AMS sibling roster legality,
 * manifest fallback, missing ammo bins, ammoWeaponType alignment, and reactive
 * ammo/heat controls.
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json`
 * `goalPins.megamek` = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/server/totalWarfare/TWGameManager.java:20885-20906`
 * - `megamek/src/megamek/common/equipment/Mounted.java:759-771,986-991`
 * - `megamek/src/megamek/common/units/Entity.java:8408-8446,13871-13905`
 * - `megamek/src/megamek/common/weapons/handlers/MissileWeaponHandler.java:535-543,578-612`
 */

import { describe, expect, it } from '@jest/globals';

import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import {
  GameEventType,
  type IAMSInterceptionPayload,
  type IAmmoConsumedPayload,
  type IAmmoSlotState,
  type IGameEvent,
} from '@/types/gameplay';

import type { IWeapon } from '../../ai/types';

import { InvariantRunner } from '../../invariants/InvariantRunner';
import { type IViolation } from '../../invariants/types';
import { computeHeatAccounting } from '../phases/postCombatHeatAccounting';
import { runAttackPhase } from '../phases/weaponAttack';
import {
  resolveAMSInterception,
  resolveSingleMissileAMSInterception,
  resolveSingleMissileAMSWeaponHit,
} from '../phases/weaponAttackAMS';
import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import {
  ScriptedAttackAI,
  ScriptedMultiWeaponAttackAI,
  ScriptedSelectedAMSAttackAI,
  SequenceRandom,
  buildScenario,
  createAMS,
  createLRM10,
  createThunderbolt10,
  runPhaseWithResult,
} from './weaponAttackEvents.test-helpers';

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

function makeLaserAMS(id: string, overrides: Partial<IWeapon> = {}): IWeapon {
  return {
    ...createAMS(id),
    name: 'Laser Anti-Missile System',
    heat: 7,
    ammoPerTon: -1,
    ...overrides,
  };
}

describe('SimulationRunner weaponAttackAMS sibling roster and reactive ammo/heat controls', () => {
  it('resolveAMSInterception and resolveSingleMissileAMSInterception preserve surviving AMS sibling on manifest-less defender and never fall back on explicit destroyed selection', () => {
    const ams0: IWeapon = { ...createAMS('ams-0'), location: 'left_torso' };
    const ams1: IWeapon = { ...createAMS('ams-1'), location: 'right_torso' };
    const bin = makeAmmoBin();
    const scenario = buildScenario({
      attackerWeapons: [createLRM10('lrm-10-0')],
      targetPosition: { q: 7, r: 0 },
      targetWeapons: [ams0, ams1],
      targetStateOverride: {
        ammoState: { [bin.binId]: bin },
        componentDamage: {
          ...DEFAULT_COMPONENT_DAMAGE,
          weaponsDestroyed: ['Anti-Missile System'],
        },
      },
    });
    const defender = scenario.state.units['opponent-1'];

    // Automatic selection fires surviving sibling ams-1 (cluster & single-missile).
    const cluster = resolveAMSInterception({
      incomingProjectiles: 6,
      rackSize: 10,
      clusterRoll: 7,
      clusterModifier: 0,
      clusterDice: [3, 4],
      targetWeapons: [ams0, ams1],
      targetState: defender,
      targetAmmoState: defender.ammoState,
    });
    expect(cluster?.amsWeaponId).toBe('ams-1');

    const single = resolveSingleMissileAMSInterception({
      d6Roller: () => 2,
      targetWeapons: [ams0, ams1],
      targetState: defender,
      targetAmmoState: defender.ammoState,
    });
    expect(single?.amsWeaponId).toBe('ams-1');
    expect(single?.projectilesIntercepted).toBe(1);

    const thunderbolt = createThunderbolt10('thunderbolt-10-0');
    const singleHit = resolveSingleMissileAMSWeaponHit({
      baseWeapon: thunderbolt,
      shotWeapon: thunderbolt,
      d6Roller: () => 2,
      targetWeapons: [ams0, ams1],
      targetState: defender,
      targetAmmoState: defender.ammoState,
    });
    expect(singleHit.amsInterception?.amsWeaponId).toBe('ams-1');
    expect(singleHit.projectileCount).toBe(0);

    // Explicit selection of destroyed ams-0 fails closed (no fallback to ams-1).
    expect(
      resolveAMSInterception({
        incomingProjectiles: 6,
        rackSize: 10,
        clusterRoll: 7,
        clusterModifier: 0,
        clusterDice: [3, 4],
        targetWeapons: [ams0, ams1],
        targetState: defender,
        targetAmmoState: defender.ammoState,
        selectedAMSWeaponId: 'ams-0',
      }),
    ).toBeUndefined();

    // Explicit selection of surviving ams-1 succeeds even when caller passes a
    // selected-only targetWeapons slice alongside targetWeaponRoster.
    expect(
      resolveAMSInterception({
        incomingProjectiles: 6,
        rackSize: 10,
        clusterRoll: 7,
        clusterModifier: 0,
        clusterDice: [3, 4],
        targetWeapons: [ams1],
        targetWeaponRoster: [ams0, ams1],
        targetState: defender,
        targetAmmoState: defender.ammoState,
        selectedAMSWeaponId: 'ams-1',
      })?.amsWeaponId,
    ).toBe('ams-1');

    // Empty targetWeaponRoster never overrides criticalSlotManifest fallback.
    const manifest: CriticalSlotManifest = {
      left_torso: [
        {
          slotIndex: 0,
          componentType: 'weapon',
          componentName: 'Anti-Missile System',
          weaponId: 'ams-0',
          destroyed: false,
        },
      ],
      right_torso: [
        {
          slotIndex: 0,
          componentType: 'weapon',
          componentName: 'Anti-Missile System',
          weaponId: 'ams-1',
          destroyed: false,
        },
      ],
    };
    const manifestDefender = { ...defender, criticalSlotManifest: manifest };
    expect(
      resolveAMSInterception({
        incomingProjectiles: 6,
        rackSize: 10,
        clusterRoll: 7,
        clusterModifier: 0,
        clusterDice: [3, 4],
        targetWeapons: [ams1],
        targetWeaponRoster: [],
        targetState: manifestDefender,
        targetAmmoState: manifestDefender.ammoState,
      })?.amsWeaponId,
    ).toBe('ams-1');
  });

  it('aligns ballistic custom-id AMS ammoWeaponType with usableAMSAmmoState and applies ammo, heat, and missing-bin controls end to end', () => {
    const lrm0 = createLRM10('lrm-10-0');
    const lrm1 = createLRM10('lrm-10-1');
    // Custom non-numeric IDs without explicit ammoWeaponType: must resolve to 'ams'.
    const amsLt: IWeapon = {
      ...createAMS('ams-lt'),
      location: 'left_torso',
      heat: 1,
    };
    const amsRt: IWeapon = {
      ...createAMS('ams-rt'),
      location: 'right_torso',
      heat: 1,
    };
    const missingBin = makeAmmoBin({
      binId: 'ams-bin-missing',
      location: 'left_torso',
      remainingRounds: 12,
    });
    const intactBin = makeAmmoBin({
      binId: 'ams-bin-intact',
      location: 'right_torso',
      remainingRounds: 1,
    });
    const manifestsByUnit = new Map<string, CriticalSlotManifest>([
      [
        'opponent-1',
        {
          left_torso: [
            {
              slotIndex: 1,
              componentType: 'ammo',
              componentName: 'ISAMS Ammo',
              ammoBinId: 'ams-bin-missing',
              destroyed: false,
              missing: true,
            },
          ],
          right_torso: [
            {
              slotIndex: 1,
              componentType: 'ammo',
              componentName: 'ISAMS Ammo',
              ammoBinId: 'ams-bin-intact',
              destroyed: false,
            },
          ],
        },
      ],
    ]);

    const scenario = buildScenario({
      attackerWeapons: [lrm0, lrm1],
      attackerStateOverride: { gunnery: 0 },
      targetPosition: { q: 7, r: 0 },
      targetWeapons: [amsLt, amsRt],
      targetStateOverride: {
        ammoState: {
          [missingBin.binId]: missingBin,
          [intactBin.binId]: intactBin,
        },
        componentDamage: {
          ...DEFAULT_COMPONENT_DAMAGE,
          weaponsDestroyed: ['Anti-Missile System'],
        },
      },
    });

    const events: IGameEvent[] = [];
    const violations: IViolation[] = [];
    const afterAttack = runAttackPhase({
      state: scenario.state,
      botPlayer: new ScriptedMultiWeaponAttackAI(['lrm-10-0', 'lrm-10-1']),
      invariantRunner: new InvariantRunner(),
      violations,
      events,
      gameId: scenario.state.gameId,
      random: new SequenceRandom([6, 6, 4, 4, 3, 4, 6, 6, 4, 4, 3, 4]),
      weaponsByUnit: scenario.weaponsByUnit,
      manifestsByUnit,
      optionalRules: ['PLAYTEST_3'],
    });

    const interceptions = events
      .filter((e) => e.type === GameEventType.AMSInterception)
      .map((e) => e.payload as IAMSInterceptionPayload);
    const defenderAmmoEvents = events
      .filter(
        (e) =>
          e.type === GameEventType.AmmoConsumed &&
          (e.payload as IAmmoConsumedPayload).unitId === 'opponent-1',
      )
      .map((e) => e.payload as IAmmoConsumedPayload);

    // 1st LRM intercepted by surviving sibling ams-rt using intact backup bin (skipping missing bin).
    // 2nd LRM blocked even under PLAYTEST_3 because usable ammo is now 0!
    expect(interceptions).toHaveLength(1);
    expect(interceptions[0].amsWeaponId).toBe('ams-rt');
    expect(interceptions[0].ammoBinId).toBe('ams-bin-intact');
    expect(interceptions[0].ammoRemaining).toBe(0);
    expect(defenderAmmoEvents).toHaveLength(1);
    expect(defenderAmmoEvents[0].binId).toBe('ams-bin-intact');
    expect(
      afterAttack.units['opponent-1'].ammoState?.['ams-bin-missing']
        .remainingRounds,
    ).toBe(12);
    expect(
      afterAttack.units['opponent-1'].ammoState?.['ams-bin-intact']
        .remainingRounds,
    ).toBe(0);
    expect(afterAttack.units['opponent-1'].weaponsFiredThisTurn).toEqual([
      'ams-rt',
    ]);

    // Heat accounting charges exactly 1 heat for the one reactive ams-rt shot.
    const heat = computeHeatAccounting({
      unit: afterAttack.units['opponent-1'],
      unitId: 'opponent-1',
      weaponsByUnit: scenario.weaponsByUnit,
    });
    expect(heat.generated).toBe(1);
  });

  it('tracks Laser AMS zero-ammo interception and heat accounting on surviving sibling across standard and PLAYTEST_3 caps', () => {
    const lrm0 = createLRM10('lrm-10-0');
    const lrm1 = createLRM10('lrm-10-1');
    const lams0 = makeLaserAMS('laser-ams-0', { location: 'left_torso' });
    const lams1 = makeLaserAMS('laser-ams-1', { location: 'right_torso' });

    // Standard Total Warfare: surviving laser-ams-1 fires once (7 heat, 0 ammo) and blocks 2nd LRM.
    const standardScenario = buildScenario({
      attackerWeapons: [lrm0, lrm1],
      attackerStateOverride: { gunnery: 0 },
      targetPosition: { q: 7, r: 0 },
      targetWeapons: [lams0, lams1],
      targetStateOverride: {
        ammoState: {},
        componentDamage: {
          ...DEFAULT_COMPONENT_DAMAGE,
          weaponsDestroyed: ['Laser Anti-Missile System'],
        },
      },
    });
    const standardResult = runPhaseWithResult({
      ...standardScenario,
      botPlayer: new ScriptedMultiWeaponAttackAI(['lrm-10-0', 'lrm-10-1']),
      // The second launcher lands two groups, so it rolls two locations.
      random: new SequenceRandom([6, 6, 4, 4, 3, 4, 6, 6, 4, 4, 3, 4, 3, 4]),
    });
    const standardInterceptions = standardResult.events
      .filter((e) => e.type === GameEventType.AMSInterception)
      .map((e) => e.payload as IAMSInterceptionPayload);
    expect(standardInterceptions).toHaveLength(1);
    expect(standardInterceptions[0].amsWeaponId).toBe('laser-ams-1');
    expect(standardInterceptions[0].ammoConsumed).toBe(0);
    expect(
      standardResult.state.units['opponent-1'].weaponsFiredThisTurn,
    ).toEqual(['laser-ams-1']);
    expect(
      computeHeatAccounting({
        unit: standardResult.state.units['opponent-1'],
        unitId: 'opponent-1',
        weaponsByUnit: standardScenario.weaponsByUnit,
      }).generated,
    ).toBe(7);

    // PLAYTEST_3: surviving laser-ams-1 fires twice (14 heat, 0 ammo).
    const pt3Scenario = buildScenario({
      attackerWeapons: [lrm0, lrm1],
      attackerStateOverride: { gunnery: 0 },
      targetPosition: { q: 7, r: 0 },
      targetWeapons: [lams0, lams1],
      targetStateOverride: {
        ammoState: {},
        componentDamage: {
          ...DEFAULT_COMPONENT_DAMAGE,
          weaponsDestroyed: ['Laser Anti-Missile System'],
        },
      },
    });
    const pt3Events: IGameEvent[] = [];
    const pt3State = runAttackPhase({
      state: pt3Scenario.state,
      botPlayer: new ScriptedMultiWeaponAttackAI(['lrm-10-0', 'lrm-10-1']),
      invariantRunner: new InvariantRunner(),
      violations: [],
      events: pt3Events,
      gameId: pt3Scenario.state.gameId,
      random: new SequenceRandom([6, 6, 4, 4, 3, 4, 6, 6, 4, 4, 3, 4]),
      weaponsByUnit: pt3Scenario.weaponsByUnit,
      optionalRules: ['PLAYTEST_3'],
    });
    expect(
      pt3Events.filter((e) => e.type === GameEventType.AMSInterception),
    ).toHaveLength(2);
    expect(pt3State.units['opponent-1'].weaponsFiredThisTurn).toEqual([
      'laser-ams-1',
      'laser-ams-1',
    ]);
    expect(
      computeHeatAccounting({
        unit: pt3State.units['opponent-1'],
        unitId: 'opponent-1',
        weaponsByUnit: pt3Scenario.weaponsByUnit,
      }).generated,
    ).toBe(14);

    // Explicit selectedAMSWeaponId for destroyed laser-ams-0 does not fall back to laser-ams-1.
    const explicitDestroyed = buildScenario({
      attackerWeapons: [lrm0],
      attackerStateOverride: { gunnery: 0 },
      targetPosition: { q: 7, r: 0 },
      targetWeapons: [lams0, lams1],
      targetStateOverride: {
        ammoState: {},
        componentDamage: {
          ...DEFAULT_COMPONENT_DAMAGE,
          weaponsDestroyed: ['Laser Anti-Missile System'],
        },
      },
    });
    const explicitResult = runPhaseWithResult({
      ...explicitDestroyed,
      botPlayer: new ScriptedSelectedAMSAttackAI('lrm-10-0', 'laser-ams-0'),
      random: new SequenceRandom([6, 6, 4, 4, 3, 4]),
    });
    expect(
      explicitResult.events.filter(
        (e) => e.type === GameEventType.AMSInterception,
      ),
    ).toHaveLength(0);
    expect(
      explicitResult.state.units['opponent-1'].weaponsFiredThisTurn,
    ).toEqual([]);
  });

  it('runAttackPhase intercepts single-missile Thunderbolt using surviving sibling AMS on manifest-less defender', () => {
    const tbolt = createThunderbolt10('thunderbolt-10-0');
    const ams0: IWeapon = { ...createAMS('ams-0'), location: 'left_torso' };
    const ams1: IWeapon = { ...createAMS('ams-1'), location: 'right_torso' };
    const bin = makeAmmoBin({ remainingRounds: 4 });

    const scenario = buildScenario({
      attackerWeapons: [tbolt],
      attackerStateOverride: { gunnery: 0 },
      targetPosition: { q: 7, r: 0 },
      targetWeapons: [ams0, ams1],
      targetStateOverride: {
        ammoState: { [bin.binId]: bin },
        destroyedEquipment: ['Anti-Missile System'],
      },
    });
    const result = runPhaseWithResult({
      ...scenario,
      botPlayer: new ScriptedAttackAI('thunderbolt-10-0'),
      random: new SequenceRandom([6, 6, 2, 4, 4]),
    });
    const interceptions = result.events
      .filter((e) => e.type === GameEventType.AMSInterception)
      .map((e) => e.payload as IAMSInterceptionPayload);
    expect(interceptions).toHaveLength(1);
    expect(interceptions[0].amsWeaponId).toBe('ams-1');
    expect(interceptions[0].resolution).toBe('single-missile');
    expect(interceptions[0].projectilesIntercepted).toBe(1);
    expect(result.state.units['opponent-1'].weaponsFiredThisTurn).toEqual([
      'ams-1',
    ]);
  });
});
