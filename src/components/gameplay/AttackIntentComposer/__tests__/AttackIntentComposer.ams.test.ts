/** The planner shows an anti-missile system but never lets the player aim it. */
import { expect, it } from '@jest/globals';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type { IAttackIntentState } from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { createRecoveredGridFromSession } from '@/engine/InteractiveSession.recovery';
import { deriveSupplementalDisplayData } from '@/stores/useGameplayStore.session';

import { buildWeaponPaletteRows } from '../AttackIntentComposer.model';
import { readyMount } from '../compactShotFlow';

it.each(['target', null])(
  'says an anti-missile system fires automatically (aiming at %s)',
  (focusedTargetId) => {
    const battle = catalogBattle(
      'battlemechs/2-star-league/standard/Exterminator EXT-4C',
      3,
    );
    battle.nextWeaponPhase();
    const session = battle.session.getSession();
    const weapons = deriveSupplementalDisplayData(battle.session).unitWeapons
      .attacker;
    const intent: IAttackIntentState = {
      focusedTargetId,
      composedTwist: null,
      assignments: [],
    };
    const rows = buildWeaponPaletteRows(intent, {
      active: true,
      unit: session.currentState.units.attacker,
      attackerId: 'attacker',
      weapons,
      session,
      grid: createRecoveredGridFromSession(session),
      gunnery: 4,
      heatDissipation: 10,
      movementHeat: 0,
    } as IAttackComposerContext);
    const row = rows.find((entry) => /anti-missile/i.test(entry.weaponName))!;
    expect(row.toggleDisabled).toBe(true);
    expect(row.toggleDisabledReason).toBe('Fires automatically');
    expect(readyMount(weapons.find(({ id }) => id === row.weaponId)!)).toBe(
      false,
    );
  },
);
