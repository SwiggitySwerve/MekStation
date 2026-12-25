/** What the attack composer shows a gunnery 4 player before one shot. */
import type { IWeapon } from '@/simulation/ai/types';
import type { IToHitModifier } from '@/types/gameplay';

import { projectComposerAssignments } from '@/lib/battle-session/planning/attackForecast';
import { weaponStatusForAttack } from '@/utils/gameplay/combatProjection.committedAttack';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import type { ICatalogBattle } from './catalogBattle';

/** The composer's row for one weapon of `shooter` aimed at the other unit;
 * `toHit` is 'impossible' for a shot the composer gives no number. */
export function composerPreview(
  battle: ICatalogBattle,
  weapon: IWeapon,
  shooter: 'attacker' | 'target' = 'attacker',
): {
  readonly toHit: number | 'impossible';
  readonly hitProbability: number;
  readonly modifiers: readonly IToHitModifier[];
} {
  const from = battle[shooter];
  const targetId = battle[shooter === 'attacker' ? 'target' : 'attacker'].id;
  const session = battle.session.getSession();
  const unit = session.currentState.units[from.id];
  const { forecasts, focusedCombat } = projectComposerAssignments(
    {
      focusedTargetId: targetId,
      composedTwist: null,
      assignments: [{ weaponId: weapon.id, targetId }],
    },
    {
      active: true,
      attackerId: from.id,
      unit,
      session,
      grid: battle.session.getGrid(),
      weapons: [
        weaponStatusForAttack(
          buildWeaponAttacks([weapon.id], from.weapons)[0],
          unit,
        ),
      ],
      gunnery: 4,
      heatDissipation: 10,
      movementHeat: 0,
    },
  );
  const row = forecasts.get(weapon.id);
  return {
    toHit: row?.finalToHit ?? 'impossible',
    hitProbability: row?.hitProbability ?? 0,
    modifiers: focusedCombat?.weaponRangeOptions[0]?.toHitModifiers ?? [],
  };
}
