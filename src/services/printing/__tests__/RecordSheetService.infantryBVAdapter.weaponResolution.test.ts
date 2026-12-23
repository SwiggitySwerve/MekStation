/**
 * The record sheet and the BV adapter resolve one weapon reference the same way.
 */

import { RecordSheetService } from '@/services/printing/RecordSheetService';
import {
  state,
  thrown,
} from '@/utils/construction/infantry/__tests__/infantryBVAdapter.weaponResolution.test-helpers';
import { computeInfantryBVFromState } from '@/utils/construction/infantry/infantryBVAdapter';
import { UnresolvedInfantryWeaponError } from '@/utils/construction/infantry/infantryWeaponResolver';

function sheetPrimary(primaryWeapon: string, primaryWeaponId?: string) {
  const data = new RecordSheetService().extractData({
    id: 'fixture',
    name: 'Fixture',
    chassis: 'Fixture',
    model: 'FX-1',
    tonnage: 3,
    techBase: 'Inner Sphere',
    rulesLevel: 'Standard',
    era: '3025',
    type: 'infantry',
    primaryWeapon,
    primaryWeaponId,
  });
  if (data.unitType !== 'infantry') throw new Error('Expected infantry data');
  return data.primaryWeapon;
}

describe('infantry BV adapter weapon resolution', () => {
  it('resolves one weapon reference to the same weapon on the sheet and in BV', () => {
    // A name-only reference in another case: the sheet and BV used to
    // disagree (the sheet matched names exactly and printed zeros, BV
    // matched them case-insensitively).
    const byName = computeInfantryBVFromState(
      state({ primaryWeapon: 'laser rifle', primaryWeaponId: undefined }),
    );
    const byId = computeInfantryBVFromState(
      state({
        primaryWeapon: 'Laser Rifle',
        primaryWeaponId: 'inf-laser-rifle',
      }),
    );
    expect(byName.final).toBe(byId.final);
    expect(sheetPrimary('laser rifle')).toEqual(
      sheetPrimary('Laser Rifle', 'inf-laser-rifle'),
    );
  });

  it('refuses the same unresolvable reference on the sheet and in BV', () => {
    // A hyphenated slug matched the BV table but not the sheet.
    const ref = { primaryWeapon: 'machine-gun', primaryWeaponId: undefined };
    const error = thrown(() => computeInfantryBVFromState(state(ref)));
    expect(error).toBeInstanceOf(UnresolvedInfantryWeaponError);
    // The sheet names the weapon and prints no number for it.
    expect(sheetPrimary('machine-gun')).toEqual({
      name: 'machine-gun',
      damage: '-',
      unresolved: (error as Error).message,
    });
  });
});
