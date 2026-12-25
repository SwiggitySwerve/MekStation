/**
 * Focused tests for reactive AMS sibling roster legality, manifest fallback,
 * missing-vs-destroyed weapon/ammo critical slots, and per-phase usage controls.
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json`
 * `goalPins.megamek` = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/server/totalWarfare/TWGameManager.java:20885-20906`:
 *   critical hits disable only `cs.getMount()`, never healthy siblings.
 * - `megamek/src/megamek/common/equipment/Mounted.java:759-771,986-991`:
 *   mount readiness (`!destroyed && !missing && !jammed`) and usable ammo shots
 *   (`destroyed || missing || useless => 0`).
 * - `megamek/src/megamek/common/units/Entity.java:8408-8446,13871-13905`:
 *   active AMS selection, ammo reload fallback, and location destruction marking
 *   critical slots missing.
 * - `megamek/src/megamek/common/weapons/handlers/MissileWeaponHandler.java:535-543,578-612`:
 *   reactive AMS heat/ammo/per-phase shot limits.
 */

import { describe, expect, it } from '@jest/globals';

import type { IWeapon } from '@/simulation/ai/types';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import {
  Facing,
  FiringArc,
  GameSide,
  LockState,
  MovementType,
  type IAmmoSlotState,
  type IUnitGameState,
} from '@/types/gameplay';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';

import { getEligibleReactiveAMSMounts } from '../amsEligibility';
import { getLiveWeaponLegality } from '../attackLegality';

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

function makeAms(id: string, overrides: Partial<IWeapon> = {}): IWeapon {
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

function makeLaserAms(id: string, overrides: Partial<IWeapon> = {}): IWeapon {
  return makeAms(id, {
    name: 'Laser Anti-Missile System',
    heat: 7,
    ammoPerTon: -1,
    ...overrides,
  });
}

function makeDefender(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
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

describe('amsEligibility sibling roster legality, manifest fallback, and missing slots', () => {
  it('preserves surviving AMS sibling on manifest-less defender with one legacy weaponsDestroyed or destroyedEquipment entry', () => {
    const ams0 = makeAms('ams-0', { location: 'left_torso' });
    const ams1 = makeAms('ams-1', { location: 'right_torso' });
    const roster = [ams0, ams1];

    const byWeaponsDestroyed = makeDefender({
      componentDamage: {
        ...makeDefender().componentDamage!,
        weaponsDestroyed: ['Anti-Missile System'],
      },
    });

    expect(getLiveWeaponLegality(ams0, byWeaponsDestroyed, { roster })).toEqual(
      expect.objectContaining({
        legal: false,
        reason: 'WeaponDestroyed',
        cause: 'critical_destroyed',
      }),
    );
    expect(getLiveWeaponLegality(ams1, byWeaponsDestroyed, { roster })).toEqual(
      { legal: true },
    );

    expect(
      getEligibleReactiveAMSMounts({
        mounts: roster,
        targetState: byWeaponsDestroyed,
      }).map((m) => m.id),
    ).toEqual(['ams-1']);

    // Reversed mounts order with explicit stable roster still budgets against roster.
    expect(
      getEligibleReactiveAMSMounts({
        mounts: [ams1, ams0],
        roster,
        targetState: byWeaponsDestroyed,
      }).map((m) => m.id),
    ).toEqual(['ams-1']);

    // Single legacy entry in destroyedEquipment disables only ams-0.
    const byDestroyedEquipment = makeDefender({
      destroyedEquipment: ['Anti-Missile System'],
    });
    expect(
      getEligibleReactiveAMSMounts({
        mounts: roster,
        targetState: byDestroyedEquipment,
      }).map((m) => m.id),
    ).toEqual(['ams-1']);

    // Two legacy entries disable both siblings.
    const twoLegacyHits = makeDefender({
      componentDamage: {
        ...makeDefender().componentDamage!,
        weaponsDestroyed: ['Anti-Missile System', 'Anti-Missile System'],
      },
    });
    expect(
      getEligibleReactiveAMSMounts({
        mounts: roster,
        targetState: twoLegacyHits,
      }),
    ).toEqual([]);
  });

  it('honors destroyed-location and un-IDd name-only manifest-slot priority so first-in-roster intact AMS survives', () => {
    const amsRt = makeAms('ams-rt', { location: 'right_torso' });
    const amsLt = makeAms('ams-lt', { location: 'left_torso' });
    const roster = [amsRt, amsLt];

    const destroyedLtDefender = makeDefender({
      destroyedLocations: ['left_torso'],
      componentDamage: {
        ...makeDefender().componentDamage!,
        weaponsDestroyed: ['Anti-Missile System'],
      },
    });
    expect(
      getEligibleReactiveAMSMounts({
        mounts: roster,
        targetState: destroyedLtDefender,
      }).map((m) => m.id),
    ).toEqual(['ams-rt']);

    const nameOnlyManifestDefender = makeDefender({
      componentDamage: {
        ...makeDefender().componentDamage!,
        weaponsDestroyed: ['Anti-Missile System'],
      },
      criticalSlotManifest: {
        left_torso: [
          {
            slotIndex: 4,
            componentType: 'weapon',
            componentName: 'Anti-Missile System',
            destroyed: true,
          },
        ],
      },
    });
    expect(
      getEligibleReactiveAMSMounts({
        mounts: roster,
        targetState: nameOnlyManifestDefender,
      }).map((m) => m.id),
    ).toEqual(['ams-rt']);
  });

  it('never overrides criticalSlotManifest with an empty or incomplete selected-only roster', () => {
    const ams1 = makeAms('ams-1', { location: 'right_torso' });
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
    const defender = makeDefender({
      componentDamage: {
        ...makeDefender().componentDamage!,
        weaponsDestroyed: ['Anti-Missile System'],
      },
      criticalSlotManifest: manifest,
    });

    // Omitted, empty [], and incomplete [ams1] rosters all keep ams-1 legal via manifest fallback.
    expect(getLiveWeaponLegality(ams1, defender)).toEqual({
      legal: true,
    });
    expect(getLiveWeaponLegality(ams1, defender, { roster: [] })).toEqual({
      legal: true,
    });
    expect(getLiveWeaponLegality(ams1, defender, { roster: [ams1] })).toEqual({
      legal: true,
    });
    expect(
      getEligibleReactiveAMSMounts({
        mounts: [ams1],
        targetState: defender,
      }).map((m) => m.id),
    ).toEqual(['ams-1']);
    expect(
      getEligibleReactiveAMSMounts({
        mounts: [ams1],
        roster: [],
        targetState: defender,
      }).map((m) => m.id),
    ).toEqual(['ams-1']);
  });

  it('treats missing criticalSlotManifest slots as inoperable for both AMS weapon mounts and AMS ammo bins', () => {
    const ams0 = makeAms('ams-0', { location: 'left_torso' });
    const ams1 = makeAms('ams-1', { location: 'right_torso' });
    const missingBin = makeAmmoBin({
      binId: 'ams-bin-lt',
      location: 'left_torso',
      remainingRounds: 12,
    });
    const intactBin = makeAmmoBin({
      binId: 'ams-bin-rt',
      location: 'right_torso',
      remainingRounds: 6,
    });

    const defender = makeDefender({
      ammoState: {
        [missingBin.binId]: missingBin,
        [intactBin.binId]: intactBin,
      },
      criticalSlotManifest: {
        left_torso: [
          {
            slotIndex: 0,
            componentType: 'weapon',
            componentName: 'Anti-Missile System',
            weaponId: 'ams-0',
            destroyed: false,
            missing: true,
          },
          {
            slotIndex: 1,
            componentType: 'ammo',
            componentName: 'ISAMS Ammo',
            ammoBinId: 'ams-bin-lt',
            destroyed: false,
            missing: true,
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
          {
            slotIndex: 1,
            componentType: 'ammo',
            componentName: 'ISAMS Ammo',
            ammoBinId: 'ams-bin-rt',
            destroyed: false,
          },
        ],
      },
    });

    expect(getLiveWeaponLegality(ams0, defender)).toEqual(
      expect.objectContaining({
        legal: false,
        reason: 'WeaponDestroyed',
        cause: 'critical_destroyed',
      }),
    );
    expect(getLiveWeaponLegality(ams1, defender)).toEqual({
      legal: true,
    });

    const usable = usableAmmo(defender);
    expect(
      Object.values(usable ?? {}).map(({ binId, remainingRounds }) => [
        binId,
        remainingRounds,
      ]),
    ).toEqual([
      ['ams-bin-lt', 0],
      ['ams-bin-rt', 6],
    ]);

    // If ONLY the missing ammo bin exists, ballistic AMS is ineligible while Laser AMS stays eligible.
    const onlyMissingAmmoDefender = makeDefender({
      ammoState: { [missingBin.binId]: missingBin },
      criticalSlotManifest: {
        left_torso: [
          {
            slotIndex: 1,
            componentType: 'ammo',
            componentName: 'ISAMS Ammo',
            ammoBinId: 'ams-bin-lt',
            destroyed: false,
            missing: true,
          },
        ],
      },
    });
    expect(
      getEligibleReactiveAMSMounts({
        mounts: [ams1],
        targetState: onlyMissingAmmoDefender,
      }),
    ).toEqual([]);

    const laserAms = makeLaserAms('laser-ams-1', { location: 'right_torso' });
    expect(
      getEligibleReactiveAMSMounts({
        mounts: [laserAms],
        targetState: onlyMissingAmmoDefender,
      }).map((m) => m.id),
    ).toEqual(['laser-ams-1']);
  });

  it('enforces exact IDs and per-mount reactive shot budget independently across intact sibling AMS mounts', () => {
    const ams0 = makeAms('ams-0', {
      location: 'left_torso',
      mountingArc: FiringArc.Front,
    });
    const ams1 = makeAms('ams-1', {
      location: 'right_torso',
      mountingArc: FiringArc.Front,
    });

    // Exact ID ams-1 destroyed -> ams-0 stays eligible.
    const exactIdDefender = makeDefender({
      componentDamage: {
        ...makeDefender().componentDamage!,
        weaponsDestroyed: ['ams-1'],
      },
    });
    expect(
      getEligibleReactiveAMSMounts({
        mounts: [ams0, ams1],
        targetState: exactIdDefender,
        incomingAttackArc: FiringArc.Front,
      }).map((m) => m.id),
    ).toEqual(['ams-0']);

    // When ams-0 has already fired once this turn, ams-1 remains eligible for a second incoming attack.
    const firedFirstDefender = makeDefender({
      weaponsFiredThisTurn: ['ams-0'],
    });
    expect(
      getEligibleReactiveAMSMounts({
        mounts: [ams0, ams1],
        targetState: firedFirstDefender,
        incomingAttackArc: FiringArc.Front,
      }).map((m) => m.id),
    ).toEqual(['ams-1']);
  });
});
