/** A multi-missile launcher's palette row lists the missiles its mode fires. */
import { describe, expect, it } from '@jest/globals';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type { IAttackIntentState, WeaponFireMode } from '@/types/gameplay';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
} from '@/engine/__tests__/catalogBattle';
import { createRecoveredGridFromSession } from '@/engine/InteractiveSession.recovery';
import { deriveSupplementalDisplayData } from '@/stores/useGameplayStore.session';

import { buildWeaponPaletteRows } from '../AttackIntentComposer.model';

const albatross = readCatalogUnit(
  'battlemechs/5-civil-war/advanced/Albatross ALB-3Ur',
);

function launcherRow(unit: CatalogUnitFile, mode?: WeaponFireMode) {
  const battle = catalogBattle(unit, 8);
  const session = battle.session.getSession();
  const context = {
    active: true,
    unit: session.currentState.units.attacker,
    attackerId: 'attacker',
    weapons: deriveSupplementalDisplayData(battle.session).unitWeapons.attacker,
    session,
    grid: createRecoveredGridFromSession(session),
    gunnery: 4,
    heatDissipation: 10,
    movementHeat: 0,
  } as IAttackComposerContext;
  const launcher = context.weapons.find((w) => /mml/i.test(w.name))!;
  const intent: IAttackIntentState = {
    focusedTargetId: 'target',
    composedTwist: null,
    assignments: [{ weaponId: launcher.id, targetId: 'target', mode }],
  };
  return buildWeaponPaletteRows(intent, context).find(
    (row) => row.weaponId === launcher.id,
  )!;
}

describe('the palette row of a multi-missile launcher', () => {
  it('lists short-range missiles for a direct shot', () => {
    expect(launcherRow(albatross).listedStats).toMatchObject({
      ranges: { short: 3, medium: 6, long: 9 },
    });
  });

  it('lists long-range missiles for an indirect shot', () => {
    expect(launcherRow(albatross, 'Indirect').listedStats).toMatchObject({
      damage: '9',
      ranges: { short: 7, medium: 14, long: 21 },
    });
  });

  it('lists long-range missiles for the LRM direct shot', () => {
    expect(launcherRow(albatross, 'LRM').listedStats).toMatchObject({
      damage: '9',
      ranges: { short: 7, medium: 14, long: 21 },
    });
  });

  it('offers no indirect fire without long-range missiles', () => {
    const shortRangeOnly: CatalogUnitFile = {
      ...albatross,
      criticalSlots: Object.fromEntries(
        Object.entries(albatross.criticalSlots ?? {}).map(([location, all]) => [
          location,
          all.map((slot) => (slot && /MML-\d LRM/.test(slot) ? null : slot)),
        ]),
      ),
    };

    expect(launcherRow(albatross).fireModes).toEqual([
      'Direct',
      'LRM',
      'Indirect',
    ]);
    expect(launcherRow(shortRangeOnly).fireModes).toEqual([]);
  });
});
