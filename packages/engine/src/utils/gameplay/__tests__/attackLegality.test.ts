/**
 * Focused unit tests for the shared pure live attack legality owner
 * (`packages/engine/src/utils/gameplay/attackLegality.ts`) and `weaponAttackBuilder`'s live
 * attacker-unit integration.
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json`
 * `goalPins.megamek` = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - Attacker operability: `ComputeToHitIsImpossible.java:267-269`,
 *   `Entity.java:2296-2303`, `Mounted.java:1449-1453`.
 * - Per-mounted-equipment legality: `ComputeToHitIsImpossible.java:1983-1992`,
 *   `Mounted.java:763-771,836-849,1438-1446`, `Entity.java:13871-13943`.
 * - Per-weapon indirect LOS eligibility: `ComputeToHit.java:169,412-477`,
 *   `ComputeToHitIsImpossible.java:532-535`.
 */

import { describe, expect, it, jest } from '@jest/globals';

import type { IWeapon } from '@/simulation/ai/types';

import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { GameEventType, GameSide } from '@/types/gameplay';
import {
  applyLiveWeaponLegalityToWeapons,
  canWeaponFireIndirectly,
  checkAttackerOperability,
  checkTargetOnField,
  filterLiveLegalWeaponAttacks,
  findAlreadyDeclaredWeaponIdsForTurn,
  findDuplicateWeaponIds,
  firstBlockedDirectOnlyWeaponForIndirectShot,
  getLiveWeaponLegality,
  isLiveWeaponJammed,
  isWeaponLocationDestroyed,
} from '@/utils/gameplay/attackLegality';
import {
  buildWeaponAttack,
  buildWeaponAttacks,
} from '@/utils/gameplay/weaponAttackBuilder';
import { logger } from '@/utils/logger';

import { canonicalWeaponMountLocation } from '../hullDownRestrictions';

const baseMl1: IWeapon = {
  id: 'ml-1',
  name: 'Medium Laser',
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  damage: 5,
  heat: 3,
  minRange: 0,
  ammoPerTon: -1,
  destroyed: false,
  location: 'right_arm',
};

const baseMl2: IWeapon = {
  ...baseMl1,
  id: 'ml-2',
  location: 'left_arm',
};

const baseUac5: IWeapon = {
  id: 'uac5-1',
  name: 'Ultra AC/5',
  shortRange: 6,
  mediumRange: 12,
  longRange: 18,
  damage: 5,
  heat: 1,
  minRange: 2,
  ammoPerTon: 20,
  destroyed: false,
  location: 'right_torso',
};

describe('checkAttackerOperability & checkTargetOnField', () => {
  it('allows an active operational unit and rejects each inoperable state distinctly', () => {
    const healthy = createMinimalUnitState('p1', GameSide.Player, {
      q: 0,
      r: 0,
    });
    expect(checkAttackerOperability('p1', healthy)).toEqual({
      canAttack: true,
    });
    expect(checkTargetOnField('p1', healthy)).toEqual({ onField: true });

    expect(
      checkAttackerOperability('p1', { ...healthy, shutdown: true }),
    ).toEqual(
      expect.objectContaining({
        canAttack: false,
        inoperableReason: 'shutdown',
      }),
    );
    expect(
      checkAttackerOperability('p1', { ...healthy, pilotConscious: false }),
    ).toEqual(
      expect.objectContaining({
        canAttack: false,
        inoperableReason: 'pilot_unconscious',
      }),
    );
    expect(
      checkAttackerOperability('p1', { ...healthy, hasRetreated: true }),
    ).toEqual(
      expect.objectContaining({
        canAttack: false,
        inoperableReason: 'retreated',
      }),
    );
    expect(
      checkAttackerOperability('p1', { ...healthy, hasEjected: true }),
    ).toEqual(
      expect.objectContaining({
        canAttack: false,
        inoperableReason: 'ejected',
      }),
    );
    expect(
      checkAttackerOperability('p1', { ...healthy, destroyed: true }),
    ).toEqual(
      expect.objectContaining({
        canAttack: false,
        inoperableReason: 'destroyed',
      }),
    );

    // Shutdown / unconscious targets remain on-field targetable, while exited/destroyed targets do not.
    expect(
      checkTargetOnField('e1', { ...healthy, shutdown: true }).onField,
    ).toBe(true);
    expect(
      checkTargetOnField('e1', { ...healthy, pilotConscious: false }).onField,
    ).toBe(true);
    expect(
      checkTargetOnField('e1', { ...healthy, hasRetreated: true }).onField,
    ).toBe(false);
    expect(
      checkTargetOnField('e1', { ...healthy, hasEjected: true }).onField,
    ).toBe(false);
    expect(
      checkTargetOnField('e1', { ...healthy, destroyed: true }).onField,
    ).toBe(false);
    expect(checkTargetOnField('missing', undefined).onField).toBe(false);
  });
});

describe('canonicalWeaponMountLocation & isWeaponLocationDestroyed', () => {
  it('canonicalizes mech abbreviations, rear torsos, and vehicle locations without collapsing vehicle rear', () => {
    expect(canonicalWeaponMountLocation('RA')).toBe('right_arm');
    expect(canonicalWeaponMountLocation('Right Arm')).toBe('right_arm');
    expect(canonicalWeaponMountLocation('left_torso_rear')).toBe('left_torso');
    expect(canonicalWeaponMountLocation('LTR')).toBe('left_torso');
    expect(canonicalWeaponMountLocation('CTR')).toBe('center_torso');
    expect(canonicalWeaponMountLocation('RTR')).toBe('right_torso');
    expect(canonicalWeaponMountLocation('rear')).toBe('rear');
    expect(canonicalWeaponMountLocation('rear_left_leg')).toBe('rear_left_leg');
    expect(canonicalWeaponMountLocation(VehicleLocation.TURRET)).toBe('turret');
  });

  it('matches destroyedLocations via weapon.location, vehicleMountLocation, and unit.weaponLocationById', () => {
    const unit = createMinimalUnitState('p1', GameSide.Player, { q: 0, r: 0 });
    expect(
      isWeaponLocationDestroyed(
        { id: 'ml-1', location: 'RA' },
        { ...unit, destroyedLocations: ['right_arm'] },
      ),
    ).toBe('right_arm');

    expect(
      isWeaponLocationDestroyed(
        { id: 'turret-ac', vehicleMountLocation: VehicleLocation.TURRET },
        { ...unit, destroyedLocations: ['turret'] },
      ),
    ).toBe('turret');

    expect(
      isWeaponLocationDestroyed(
        { id: 'ml-1' },
        {
          ...unit,
          destroyedLocations: ['left_torso_rear'],
          weaponLocationById: { 'ml-1': 'LT' },
        },
      ),
    ).toBe('left_torso');

    // Intact sibling location and unlocated synthetic mount remain legal.
    expect(
      isWeaponLocationDestroyed(
        { id: 'ml-2', location: 'left_arm' },
        { ...unit, destroyedLocations: ['right_arm'] },
      ),
    ).toBeUndefined();
    expect(
      isWeaponLocationDestroyed(
        { id: 'unlocated-1' },
        { ...unit, destroyedLocations: ['right_arm'] },
      ),
    ).toBeUndefined();
  });
});

describe('getLiveWeaponLegality, buildWeaponAttack(s), and AI projection', () => {
  it('evaluates destroyed > location_destroyed > jammed priority and preserves legal siblings', () => {
    const baseUnit = createMinimalUnitState('p1', GameSide.Player, {
      q: 0,
      r: 0,
    });

    // Live critical destroyed (by weapon ID): only ml-1 blocked, ml-2 legal.
    const critUnit = {
      ...baseUnit,
      componentDamage: {
        ...baseUnit.componentDamage!,
        weaponsDestroyed: ['ml-1'],
      },
    };
    expect(getLiveWeaponLegality(baseMl1, critUnit)).toEqual(
      expect.objectContaining({
        legal: false,
        reason: 'WeaponDestroyed',
        cause: 'critical_destroyed',
      }),
    );
    expect(getLiveWeaponLegality(baseMl2, critUnit)).toEqual({ legal: true });

    // Live destroyedEquipment (by weapon ID): does not block unrelated Artemis/sibling mounts.
    const equipUnit = {
      ...baseUnit,
      destroyedEquipment: ['Artemis IV FCS', 'ml-1'],
    };
    expect(getLiveWeaponLegality(baseMl1, equipUnit)).toEqual(
      expect.objectContaining({
        legal: false,
        reason: 'WeaponDestroyed',
        cause: 'equipment_destroyed',
      }),
    );
    expect(getLiveWeaponLegality(baseMl2, equipUnit)).toEqual({ legal: true });

    // Destroyed takes precedence over jammed when both flags are set.
    const destroyedAndJammed = {
      ...baseUnit,
      destroyedLocations: ['right_torso'],
      jammedWeapons: ['uac5-1'],
    };
    expect(getLiveWeaponLegality(baseUac5, destroyedAndJammed)).toEqual(
      expect.objectContaining({
        legal: false,
        reason: 'WeaponDestroyed',
        cause: 'location_destroyed',
      }),
    );

    // Jammed alone yields WeaponJammed.
    const jammedOnly = { ...baseUnit, jammedWeapons: ['uac5-1'] };
    expect(isLiveWeaponJammed(jammedOnly, 'uac5-1')).toBe(true);
    expect(isLiveWeaponJammed(jammedOnly, 'ml-1')).toBe(false);
    expect(getLiveWeaponLegality(baseUac5, jammedOnly)).toEqual(
      expect.objectContaining({
        legal: false,
        reason: 'WeaponJammed',
        cause: 'jammed',
      }),
    );

    // buildWeaponAttack / buildWeaponAttacks with attackerUnit drops inoperable mounts and keeps legal siblings.
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    const combinedUnit = {
      ...baseUnit,
      componentDamage: {
        ...baseUnit.componentDamage!,
        weaponsDestroyed: ['ml-1'],
      },
      jammedWeapons: ['uac5-1'],
    };
    expect(
      buildWeaponAttack('ml-1', [baseMl1, baseMl2, baseUac5], 'p1', undefined, {
        attackerUnit: combinedUnit,
      }),
    ).toBeNull();
    expect(
      buildWeaponAttack(
        'uac5-1',
        [baseMl1, baseMl2, baseUac5],
        'p1',
        undefined,
        { attackerUnit: combinedUnit },
      ),
    ).toBeNull();
    const surviving = buildWeaponAttacks(
      ['ml-1', 'uac5-1', 'ml-2'],
      [baseMl1, baseMl2, baseUac5],
      'p1',
      undefined,
      { attackerUnit: combinedUnit },
    );
    expect(surviving.map((w) => w.weaponId)).toEqual(['ml-2']);
    warnSpy.mockRestore();

    // applyLiveWeaponLegalityToWeapons preserves array identity when all mounts are legal.
    const allLegal = [baseMl1, baseMl2];
    expect(applyLiveWeaponLegalityToWeapons(baseUnit, allLegal)).toBe(allLegal);
    const projected = applyLiveWeaponLegalityToWeapons(combinedUnit, [
      baseMl1,
      baseMl2,
      baseUac5,
    ]);
    expect(projected.map((w) => [w.id, w.destroyed])).toEqual([
      ['ml-1', true],
      ['ml-2', false],
      ['uac5-1', true],
    ]);

    // filterLiveLegalWeaponAttacks filters IWeaponAttack arrays directly.
    const builtUnfiltered = buildWeaponAttacks(
      ['ml-1', 'ml-2', 'uac5-1'],
      [baseMl1, baseMl2, baseUac5],
    );
    expect(
      filterLiveLegalWeaponAttacks(builtUnfiltered, combinedUnit).map(
        (w) => w.weaponId,
      ),
    ).toEqual(['ml-2']);
  });
});

describe('duplicate IDs & per-weapon indirect LOS helpers', () => {
  it('detects in-declaration duplicates and same-turn already-declared weapon IDs', () => {
    expect(findDuplicateWeaponIds(['ml-1', 'ml-2'])).toEqual([]);
    expect(findDuplicateWeaponIds(['ml-1', 'ml-2', 'ml-1', 'ml-1'])).toEqual([
      'ml-1',
    ]);

    const fakeSession = {
      currentState: { turn: 2 },
      events: [
        // Prior turn declaration does NOT block Turn 2.
        {
          turn: 1,
          type: GameEventType.AttackDeclared,
          payload: { attackerId: 'p1', weapons: ['ml-2'] },
        },
        // Same-turn declaration by another attacker does NOT block p1.
        {
          turn: 2,
          type: GameEventType.AttackDeclared,
          payload: { attackerId: 'p2', weapons: ['ml-2'] },
        },
        // Same-turn declaration by p1 DOES block reusing ml-1.
        {
          turn: 2,
          type: GameEventType.AttackDeclared,
          payload: { attackerId: 'p1', weapons: ['ml-1'] },
        },
      ],
    } as unknown as Parameters<typeof findAlreadyDeclaredWeaponIdsForTurn>[0];

    expect(
      findAlreadyDeclaredWeaponIdsForTurn(fakeSession, 'p1', ['ml-2']),
    ).toEqual([]);
    expect(
      findAlreadyDeclaredWeaponIdsForTurn(fakeSession, 'p1', ['ml-1', 'ml-2']),
    ).toEqual(['ml-1']);
  });

  it('distinguishes indirect-capable mounts from direct-only mounts and explicit Direct overrides', () => {
    expect(canWeaponFireIndirectly('lrm-10-1')).toBe(true);
    expect(canWeaponFireIndirectly('lrm-10-1', 'Indirect')).toBe(true);
    expect(canWeaponFireIndirectly('lrm-10-1', 'Direct')).toBe(false);
    expect(canWeaponFireIndirectly('mek-mortar-4-1', 'Indirect')).toBe(true);
    expect(canWeaponFireIndirectly('streak-lrm-10-1', 'Indirect')).toBe(false);
    expect(canWeaponFireIndirectly('ml-1', 'Indirect')).toBe(false);
    expect(canWeaponFireIndirectly('ac-20-1')).toBe(false);

    expect(
      firstBlockedDirectOnlyWeaponForIndirectShot(
        [{ weaponId: 'lrm-10-1' }, { weaponId: 'ml-1' }],
        { 'lrm-10-1': 'Indirect' },
      ),
    ).toEqual({ weaponId: 'ml-1' });
    expect(
      firstBlockedDirectOnlyWeaponForIndirectShot(
        [{ weaponId: 'lrm-10-1' }, { weaponId: 'lrm-15-2' }],
        { 'lrm-10-1': 'Indirect' },
      ),
    ).toBeUndefined();
  });
});
