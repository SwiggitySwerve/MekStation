/**
 * Focused tests for weaponAttackBuilder legacy name-only sibling roster
 * forwarding, manifest fallback, declaration order, and missing-vs-destroyed
 * critical slots.
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json`
 * `goalPins.megamek` = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/server/totalWarfare/TWGameManager.java:20885-20906`:
 *   critical hits disable only `cs.getMount()`, never healthy siblings sharing
 *   a display name.
 * - `megamek/src/megamek/common/equipment/Mounted.java:763-771`:
 *   per-mount readiness checks `!destroyed && !missing && !jammed`.
 * - `megamek/src/megamek/common/actions/compute/ComputeToHitIsImpossible.java:1983-1992`:
 *   per-mount `WeaponJammed` and `WeaponNotReady` checks.
 */

import { describe, expect, it } from '@jest/globals';

import type { IWeapon } from '@/simulation/ai/types';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { GameSide, type IUnitGameState } from '@/types/gameplay';

import { buildWeaponAttack, buildWeaponAttacks } from '../weaponAttackBuilder';

function makeMediumLaser(
  id: string,
  overrides: Partial<IWeapon> = {},
): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
    location: 'center_torso',
    ...overrides,
  };
}

function makeAttacker(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
  return {
    ...createMinimalUnitState('attacker-1', GameSide.Player, { q: 0, r: 0 }),
    ...overrides,
  };
}

describe('weaponAttackBuilder sibling roster legality and manifest fallback', () => {
  it('preserves surviving identical siblings in buildWeaponAttack and buildWeaponAttacks on manifest-less units with one legacy weaponsDestroyed or destroyedEquipment entry', () => {
    const ml0 = makeMediumLaser('ml-0', { location: 'left_arm' });
    const ml1 = makeMediumLaser('ml-1', { location: 'right_arm' });
    const ml2 = makeMediumLaser('ml-2', { location: 'center_torso' });
    const unitWeapons = [ml0, ml1, ml2];

    const byWeaponsDestroyed = makeAttacker({
      componentDamage: {
        ...createMinimalUnitState('attacker-1', GameSide.Player, {
          q: 0,
          r: 0,
        }).componentDamage!,
        weaponsDestroyed: ['Medium Laser'],
      },
    });

    expect(
      buildWeaponAttack('ml-0', unitWeapons, 'attacker-1', undefined, {
        attackerUnit: byWeaponsDestroyed,
      }),
    ).toBeNull();
    expect(
      buildWeaponAttack('ml-1', unitWeapons, 'attacker-1', undefined, {
        attackerUnit: byWeaponsDestroyed,
      })?.weaponId,
    ).toBe('ml-1');

    // Declaring only surviving siblings or declaring in reverse order must
    // budget against the stable unitWeapons roster while preserving declaration order.
    expect(
      buildWeaponAttacks(['ml-1'], unitWeapons, 'attacker-1', undefined, {
        attackerUnit: byWeaponsDestroyed,
      }).map((w) => w.weaponId),
    ).toEqual(['ml-1']);
    expect(
      buildWeaponAttacks(
        ['ml-2', 'ml-1', 'ml-0'],
        unitWeapons,
        'attacker-1',
        undefined,
        { attackerUnit: byWeaponsDestroyed },
      ).map((w) => w.weaponId),
    ).toEqual(['ml-2', 'ml-1']);

    // Duplicate IDs remain deduplicated in declaration order alongside legacy budgeting.
    expect(
      buildWeaponAttacks(
        ['ml-2', 'ml-2', 'ml-0', 'ml-1'],
        unitWeapons,
        'attacker-1',
        undefined,
        { attackerUnit: byWeaponsDestroyed },
      ).map((w) => w.weaponId),
    ).toEqual(['ml-2', 'ml-1']);

    // Single legacy name in destroyedEquipment disables only ml-0.
    const byDestroyedEquipment = makeAttacker({
      destroyedEquipment: ['Medium Laser'],
    });
    expect(
      buildWeaponAttacks(
        ['ml-0', 'ml-1', 'ml-2'],
        unitWeapons,
        'attacker-1',
        undefined,
        { attackerUnit: byDestroyedEquipment },
      ).map((w) => w.weaponId),
    ).toEqual(['ml-1', 'ml-2']);

    // Two legacy names disable two siblings and preserve the third.
    const twoLegacyHits = makeAttacker({
      componentDamage: {
        ...createMinimalUnitState('attacker-1', GameSide.Player, {
          q: 0,
          r: 0,
        }).componentDamage!,
        weaponsDestroyed: ['Medium Laser', 'Medium Laser'],
      },
    });
    expect(
      buildWeaponAttacks(
        ['ml-0', 'ml-1', 'ml-2'],
        unitWeapons,
        'attacker-1',
        undefined,
        { attackerUnit: twoLegacyHits },
      ).map((w) => w.weaponId),
    ).toEqual(['ml-2']);
  });

  it('honors destroyed-location and un-IDd name-only manifest-slot priority so first-in-roster intact sibling stays buildable', () => {
    const mlRa = makeMediumLaser('ml-ra', { location: 'right_arm' });
    const mlLa = makeMediumLaser('ml-la', { location: 'left_arm' });
    const unitWeapons = [mlRa, mlLa];
    const baseDamage = createMinimalUnitState('attacker-1', GameSide.Player, {
      q: 0,
      r: 0,
    }).componentDamage!;

    const destroyedArmAttacker = makeAttacker({
      destroyedLocations: ['left_arm'],
      componentDamage: {
        ...baseDamage,
        weaponsDestroyed: ['Medium Laser'],
      },
    });
    expect(
      buildWeaponAttacks(
        ['ml-ra', 'ml-la'],
        unitWeapons,
        'attacker-1',
        undefined,
        {
          attackerUnit: destroyedArmAttacker,
        },
      ).map((w) => w.weaponId),
    ).toEqual(['ml-ra']);

    const nameOnlySlotAttacker = makeAttacker({
      componentDamage: {
        ...baseDamage,
        weaponsDestroyed: ['Medium Laser'],
      },
      criticalSlotManifest: {
        left_arm: [
          {
            slotIndex: 5,
            componentType: 'weapon',
            componentName: 'Medium Laser',
            destroyed: true,
          },
        ],
      },
    });
    expect(
      buildWeaponAttacks(
        ['ml-ra', 'ml-la'],
        unitWeapons,
        'attacker-1',
        undefined,
        {
          attackerUnit: nameOnlySlotAttacker,
        },
      ).map((w) => w.weaponId),
    ).toEqual(['ml-ra']);
  });

  it('never overrides criticalSlotManifest when caller passes an incomplete selected-only unitWeapons subset', () => {
    const ml1 = makeMediumLaser('ml-1', { location: 'right_arm' });
    const manifest: CriticalSlotManifest = {
      left_arm: [
        {
          slotIndex: 2,
          componentType: 'weapon',
          componentName: 'Medium Laser',
          weaponId: 'ml-0',
          destroyed: false,
        },
      ],
      right_arm: [
        {
          slotIndex: 2,
          componentType: 'weapon',
          componentName: 'Medium Laser',
          weaponId: 'ml-1',
          destroyed: false,
        },
      ],
    };
    const baseDamage = createMinimalUnitState('attacker-1', GameSide.Player, {
      q: 0,
      r: 0,
    }).componentDamage!;
    const attacker = makeAttacker({
      componentDamage: {
        ...baseDamage,
        weaponsDestroyed: ['Medium Laser'],
      },
      criticalSlotManifest: manifest,
    });

    // Passing only [ml1] (selected-only subset) must NOT override the manifest's
    // [ml-0, ml-1] sibling roster and falsely destroy ml-1.
    expect(
      buildWeaponAttack('ml-1', [ml1], 'attacker-1', undefined, {
        attackerUnit: attacker,
      })?.weaponId,
    ).toBe('ml-1');
    expect(
      buildWeaponAttacks(['ml-1'], [ml1], 'attacker-1', undefined, {
        attackerUnit: attacker,
      }).map((w) => w.weaponId),
    ).toEqual(['ml-1']);
  });

  it('enforces exact IDs, jammed mounts, and missing vs destroyed manifest slots without breaking healthy siblings', () => {
    const ml0 = makeMediumLaser('ml-0', { location: 'left_arm' });
    const ml1 = makeMediumLaser('ml-1', { location: 'right_arm' });
    const ml2 = makeMediumLaser('ml-2', { location: 'center_torso' });
    const uac5: IWeapon = {
      ...ml0,
      id: 'uac-5-0',
      name: 'Ultra AC/5',
      ammoPerTon: 20,
      location: 'right_torso',
    };
    const unitWeapons = [ml0, ml1, ml2, uac5];
    const baseDamage = createMinimalUnitState('attacker-1', GameSide.Player, {
      q: 0,
      r: 0,
    }).componentDamage!;

    // Exact ID + jammed mount: only ml-1 and uac-5-0 are blocked; ml-0 and ml-2 stay buildable.
    const exactAndJammed = makeAttacker({
      componentDamage: {
        ...baseDamage,
        weaponsDestroyed: ['ml-1'],
      },
      jammedWeapons: ['uac-5-0'],
    });
    expect(
      buildWeaponAttacks(
        ['ml-0', 'ml-1', 'ml-2', 'uac-5-0'],
        unitWeapons,
        'attacker-1',
        undefined,
        { attackerUnit: exactAndJammed },
      ).map((w) => w.weaponId),
    ).toEqual(['ml-0', 'ml-2']);

    // Manifest missing: true vs destroyed: true vs intact (and credited against legacy name).
    const manifestMissingAndDestroyed = makeAttacker({
      componentDamage: {
        ...baseDamage,
        weaponsDestroyed: ['Medium Laser'],
      },
      criticalSlotManifest: {
        left_arm: [
          {
            slotIndex: 0,
            componentType: 'weapon',
            componentName: 'Medium Laser',
            weaponId: 'ml-0',
            destroyed: false,
            missing: true,
          },
        ],
        right_arm: [
          {
            slotIndex: 0,
            componentType: 'weapon',
            componentName: 'Medium Laser',
            weaponId: 'ml-1',
            destroyed: false,
          },
        ],
        center_torso: [
          {
            slotIndex: 0,
            componentType: 'weapon',
            componentName: 'Medium Laser',
            weaponId: 'ml-2',
            destroyed: true,
          },
        ],
      },
    });
    expect(
      buildWeaponAttacks(
        ['ml-0', 'ml-1', 'ml-2'],
        unitWeapons,
        'attacker-1',
        undefined,
        { attackerUnit: manifestMissingAndDestroyed },
      ).map((w) => w.weaponId),
    ).toEqual(['ml-1']);
  });
});
