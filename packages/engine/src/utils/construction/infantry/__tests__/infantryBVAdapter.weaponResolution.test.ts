/**
 * The BV adapter resolves trooper weapons through the one infantry weapon
 * resolver the record sheet uses: an unknown weapon is a named error, never
 * a rifle, and one weapon reference means the same weapon on both.
 */

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import {
  state,
  thrown,
} from '@/utils/construction/infantry/__tests__/infantryBVAdapter.weaponResolution.test-helpers';

import { computeInfantryBVFromState } from '../infantryBVAdapter';
import { UnresolvedInfantryWeaponError } from '../infantryWeaponResolver';

describe('infantry BV adapter weapon resolution', () => {
  it('refuses an unknown primary weapon id instead of pricing a rifle', () => {
    expect(
      thrown(() =>
        computeInfantryBVFromState(
          state({ primaryWeapon: 'Phaser', primaryWeaponId: 'no-such-weapon' }),
        ),
      ),
    ).toMatchObject({
      name: 'UnresolvedInfantryWeaponError',
      message: expect.stringContaining('no-such-weapon'),
    });
  });

  it('refuses an unknown secondary weapon instead of pricing a rifle', () => {
    expect(
      thrown(() =>
        computeInfantryBVFromState(
          state({ secondaryWeapon: 'Phaser', secondaryWeaponCount: 4 }),
        ),
      ),
    ).toMatchObject({ name: 'UnresolvedInfantryWeaponError' });
  });

  it('carries the named error through the BV dispatcher', () => {
    const editorState = {
      ...createDefaultInfantryState({ chassis: 'Imported Platoon' }),
      primaryWeapon: 'Phaser',
      primaryWeaponId: 'no-such-weapon',
    };
    const error = thrown(() =>
      calculateBattleValueForUnit({ unitType: UnitType.INFANTRY, editorState }),
    );
    expect(error).toBeInstanceOf(UnresolvedInfantryWeaponError);
    expect(error).toMatchObject({
      message:
        "Infantry weapon 'no-such-weapon' / 'Phaser' is not an editor or catalog infantry weapon",
      reference: { id: 'no-such-weapon', name: 'Phaser' },
    });
  });
});
