/** A turreted vehicle's planner offers its turret turn and says when it is needed. */
import { describe, expect, it } from '@jest/globals';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type { IAttackIntentState } from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { createRecoveredGridFromSession } from '@/engine/InteractiveSession.recovery';
import { deriveSupplementalDisplayData } from '@/stores/useGameplayStore.session';
import { Facing, GamePhase, MovementType } from '@/types/gameplay';

import {
  buildTurretControls,
  buildWeaponPaletteRows,
} from '../AttackIntentComposer.model';

/** A Manticore facing South with an Atlas three hexes North of it. */
function astern() {
  const battle = catalogBattle('vehicles/Manticore Heavy Tank', 3);
  const live = () => battle.session.getSession();
  do battle.session.advancePhase();
  while (live().currentState.phase !== GamePhase.Movement);
  battle.session.applyMovement(
    'attacker',
    live().currentState.units.attacker.position,
    Facing.South,
    MovementType.Walk,
  );
  battle.nextWeaponPhase();
  const session = live();
  return {
    active: true,
    unit: session.currentState.units.attacker,
    attackerId: 'attacker',
    weapons: deriveSupplementalDisplayData(battle.session).unitWeapons.attacker,
    session,
    grid: createRecoveredGridFromSession(session),
    gunnery: 4,
    heatDissipation: 10,
    movementHeat: 1,
  } as IAttackComposerContext;
}

const forward: IAttackIntentState = {
  focusedTargetId: 'target',
  composedTwist: null,
  assignments: [],
};

describe('the composer of a turreted tank', () => {
  const context = astern();
  const ppc = (intent: IAttackIntentState) =>
    buildWeaponPaletteRows(intent, context).find((row) =>
      /ppc/i.test(row.weaponId),
    );

  it('offers the turret all six directions', () => {
    const [turret] = buildTurretControls(
      context.unit!,
      context.session,
      forward,
    );
    expect(turret.label).toBe('Turret');
    expect(turret.options.map((option) => option.label)).toEqual([
      'Left Front',
      'Forward',
      'Right Front',
      'Left Rear',
      'Rear',
      'Right Rear',
    ]);
  });

  it('asks for the turret to be turned onto a target astern', () => {
    expect(ppc(forward)?.toggleDisabledReason).toMatch(/turn the turret$/);
  });

  it('allows the shot once the drafted turret covers the target', () => {
    const row = ppc({
      ...forward,
      composedTwist: Facing.North,
      assignments: [{ weaponId: ppc(forward)!.weaponId, targetId: 'target' }],
    });
    expect(row).toMatchObject({ toggleDisabled: false });
    expect(row?.finalToHit).toEqual(expect.any(Number));
  });
});
