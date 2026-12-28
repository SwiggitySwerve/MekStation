/** A laser with a RISC laser pulse module offers its Pulse mode in the palette. */
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type { IAttackIntentState, WeaponFireMode } from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { createRecoveredGridFromSession } from '@/engine/InteractiveSession.recovery';
import { deriveSupplementalDisplayData } from '@/stores/useGameplayStore.session';

import { buildWeaponPaletteRows } from '../AttackIntentComposer.model';
import { ShotDetails } from '../ShotDetails';

const battle = catalogBattle(
  'battlemechs/6-dark-age/standard/Templar TLR1-ORISC',
  6,
);
const session = battle.session.getSession();
const context = {
  active: true,
  unit: session.currentState.units.attacker,
  attackerId: 'attacker',
  weapons: deriveSupplementalDisplayData(battle.session).unitWeapons.attacker,
  session,
  grid: createRecoveredGridFromSession(session),
  gunnery: 4,
  heatDissipation: 26,
  movementHeat: 0,
} as IAttackComposerContext;
const laser = context.weapons.find((w) => w.name === 'Large Laser')!;

function rowFor(mode?: WeaponFireMode) {
  const intent: IAttackIntentState = {
    focusedTargetId: 'target',
    composedTwist: null,
    assignments: [{ weaponId: laser.id, targetId: 'target', mode }],
  };
  return buildWeaponPaletteRows(intent, context).find(
    (row) => row.weaponId === laser.id,
  )!;
}

describe('the palette row of a laser with a pulse module', () => {
  it('starts in the standard mode and offers Pulse', () => {
    const onMode = jest.fn();
    const row = rowFor();
    render(
      <ShotDetails
        rows={[row]}
        selected={row}
        target="target"
        aim={null}
        quad={false}
        onSelect={jest.fn()}
        onMode={onMode}
      />,
    );
    const mode = screen.getByTestId(`weapon-mode-${laser.id}`);

    expect(mode.getAttribute('aria-label')).toBe(
      'Large Laser fire mode · Direct',
    );
    expect(row.fireModes).toEqual(['Direct', 'Pulse']);
    fireEvent.click(mode);
    expect(onMode).toHaveBeenCalledWith(laser.id, 'Pulse');
  });

  it('shows the heat and the odds of a Pulse shot', () => {
    const standard = rowFor();
    const pulse = rowFor('Pulse');

    expect(pulse.listedStats?.heat).toBe(standard.listedStats!.heat! + 2);
    expect(pulse.finalToHit).toBe(standard.finalToHit! - 2);
  });

  it('offers no mode on a weapon without a module', () => {
    const rows = buildWeaponPaletteRows(
      { focusedTargetId: 'target', composedTwist: null, assignments: [] },
      context,
    );

    expect(rows.find((row) => /tag/i.test(row.weaponName))?.fireModes).toEqual(
      [],
    );
  });
});
