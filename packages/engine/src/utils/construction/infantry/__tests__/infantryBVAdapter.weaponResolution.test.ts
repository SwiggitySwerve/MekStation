/**
 * The BV adapter resolves trooper weapons through the one infantry weapon
 * resolver the record sheet uses: an unknown weapon is a named error, never
 * a rifle, and one weapon reference means the same weapon on both.
 */
import { RecordSheetService } from '@/services/printing/RecordSheetService';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';

import {
  computeInfantryBVFromState,
  type InfantryStateLike,
} from '../infantryBVAdapter';
import { UnresolvedInfantryWeaponError } from '../infantryWeaponResolver';

function state(overrides: Partial<InfantryStateLike>): InfantryStateLike {
  return {
    infantryMotive: InfantryMotive.FOOT,
    platoonComposition: { squads: 4, troopersPerSquad: 7 },
    armorKit: InfantryArmorKit.NONE,
    hasAntiMechTraining: false,
    primaryWeapon: 'Rifle',
    primaryWeaponId: 'inf-rifle',
    secondaryWeaponCount: 0,
    fieldGuns: [],
    ...overrides,
  };
}

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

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
