/**
 * Shared hover label owners: the weapon label lists raw ids for the detailed
 * views and counts for the compact tabletop view from one branch order, and
 * the compact target label never falls back to a raw unit id.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type { ICombatRangeHex } from '@/types/gameplay';

import { createTacticalMapMechToken } from '@/testing/tactical-map.fixture-helpers';
import { TokenUnitType } from '@/types/gameplay';

import { formatCompactCombatTargetLabel } from '../HexMapDisplay.compactTargetLabel';
import {
  CombatWeaponListing,
  formatCombatWeaponLabel,
} from '../HexMapDisplay.tooltipFormatters';

function combat(overrides: Partial<ICombatRangeHex>): ICombatRangeHex {
  return {
    hasTarget: true,
    targetUnitIds: [],
    obscuredTargetUnitIds: [],
    weaponIdsAvailable: [],
    weaponIdsInRange: [],
    ...overrides,
  } as ICombatRangeHex;
}

const HEX = { q: 0, r: 0 };

describe('formatCombatWeaponLabel listing', () => {
  it.each([
    [
      { weaponIdsAvailable: ['wpn-ml-1', 'wpn-srm-1'] },
      'Weapons: wpn-ml-1, wpn-srm-1',
      'Weapons: 2 ready',
    ],
    [
      { weaponIdsInRange: ['wpn-ml-1', 'wpn-ml-2', 'wpn-lrm-1'] },
      'Weapons in range: wpn-ml-1, wpn-ml-2, wpn-lrm-1; none in arc',
      'Weapons in range: 3; none in arc',
    ],
    [
      {
        attackInvalidReason: 'OutOfAmmo',
        weaponIdsAvailable: ['wpn-ml-1'],
      },
      'Weapons: no ammunition',
      'Weapons: no ammunition',
    ],
    [{}, 'Weapons: none in range', 'Weapons: none in range'],
    [{ hasTarget: false }, null, null],
  ] as const)('%j', (overrides, ids, counts) => {
    const info = combat(overrides as Partial<ICombatRangeHex>);
    expect(formatCombatWeaponLabel(info)).toBe(ids);
    expect(formatCombatWeaponLabel(info, CombatWeaponListing.Ids)).toBe(ids);
    expect(formatCombatWeaponLabel(info, CombatWeaponListing.Counts)).toBe(
      counts,
    );
  });
});

describe('formatCompactCombatTargetLabel', () => {
  it('counts targets without a nameable visible token instead of naming ids', () => {
    const blank = createTacticalMapMechToken({
      unitId: 'unit-blank-9',
      name: '',
      designation: '',
      position: HEX,
    });
    const mountedBa = {
      ...createTacticalMapMechToken({
        unitId: 'unit-ba-4',
        name: 'Elemental Battle Armor',
        designation: '',
        position: HEX,
        unitType: TokenUnitType.BattleArmor,
      }),
      mountedOn: 'unit-blank-9',
    };
    const label = formatCompactCombatTargetLabel(
      combat({
        targetUnitIds: ['unit-blank-9', 'unit-ba-4', 'unit-missing-2'],
        visibleTargetUnitIds: ['unit-blank-9', 'unit-ba-4', 'unit-missing-2'],
      }),
      [blank, mountedBa],
    );
    expect(label).toBe('3 enemy units');
  });
});
