/**
 * Per-change smoke tests for `add-attack-phase-ui`: the weapon selector's
 * selection callback, disabled states and range penalties.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import type { IWeapon } from '@/simulation/ai/types';

import { WeaponSelector } from '@/components/gameplay/WeaponSelector';

import { ac20, mediumLaser } from './addCombatPhaseUIFlows.smoke.test-helpers';

// ---------------------------------------------------------------------------
// Common weapon fixtures
// ---------------------------------------------------------------------------

const lrm15: IWeapon = {
  id: 'lrm15-1',
  name: 'LRM-15',
  shortRange: 7,
  mediumRange: 14,
  longRange: 21,
  damage: 15,
  heat: 5,
  minRange: 6,
  ammoPerTon: 8,
  destroyed: false,
};

// ---------------------------------------------------------------------------
// 11.1 — Selecting a weapon adds it to `attackPlan`
// ---------------------------------------------------------------------------

describe('add-attack-phase-ui § 11.1 — weapon selection updates attackPlan', () => {
  it('clicking a WeaponSelector checkbox fires onToggle with the weapon id', () => {
    const onToggle = jest.fn();
    render(
      <WeaponSelector
        weapons={[mediumLaser]}
        rangeToTarget={3}
        selectedWeaponIds={[]}
        ammo={{}}
        onToggle={onToggle}
      />,
    );
    fireEvent.click(screen.getByTestId('weapon-checkbox-med-laser-1'));
    expect(onToggle).toHaveBeenCalledWith('med-laser-1');
  });
});

// ---------------------------------------------------------------------------
// 11.2 — Out-of-range weapons cannot be fired
// ---------------------------------------------------------------------------

describe('add-attack-phase-ui § 11.2 — out-of-range weapons cannot be fired', () => {
  it('renders an Out-of-range indicator AND disables the checkbox when range exceeds longRange', () => {
    render(
      <WeaponSelector
        weapons={[mediumLaser]}
        rangeToTarget={20}
        selectedWeaponIds={[]}
        ammo={{}}
        onToggle={jest.fn()}
      />,
    );
    expect(
      screen.getByTestId('weapon-out-of-range-med-laser-1'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('weapon-checkbox-med-laser-1')).toBeDisabled();
    // The row's structural signal that no fire action can be taken.
    expect(screen.getByTestId('weapon-row-med-laser-1')).toHaveAttribute(
      'data-disabled',
      'true',
    );
  });

  it('renders a minimum-range penalty below minRange and keeps the weapon fireable', () => {
    render(
      <WeaponSelector
        weapons={[lrm15]}
        rangeToTarget={2}
        selectedWeaponIds={[]}
        ammo={{ 'lrm15-1': 8 }}
        onToggle={jest.fn()}
      />,
    );
    expect(screen.getByTestId('weapon-min-range-lrm15-1')).toHaveTextContent(
      'Min +5',
    );
    expect(
      screen.queryByTestId('weapon-out-of-range-lrm15-1'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('weapon-checkbox-lrm15-1')).not.toBeDisabled();
  });
});

// ---------------------------------------------------------------------------
// 11.5 — Zero-ammo ammo-weapon cannot be fired
// ---------------------------------------------------------------------------
//
// At the store layer: selecting a zero-ammo weapon should not produce a
// committable plan. We assert on the WeaponSelector rendering the
// No-ammo badge AND disabling the checkbox — this is the gate that
// stops the user from adding a zero-ammo weapon to `attackPlan` in the
// first place. CombatPlanningPanel's `zero-ammo-block-message` covers
// the case where ammo depletes AFTER the weapon is already selected;
// that render path is exercised by the existing combatFlows suite.

describe('add-attack-phase-ui § 11.5 — zero-ammo ammo-weapons block firing', () => {
  it('renders the No-ammo badge and disables the checkbox when ammoRemaining is 0', () => {
    render(
      <WeaponSelector
        weapons={[ac20]}
        rangeToTarget={3}
        selectedWeaponIds={[]}
        ammo={{ 'ac20-1': 0 }}
        onToggle={jest.fn()}
      />,
    );
    expect(screen.getByTestId('weapon-no-ammo-ac20-1')).toBeInTheDocument();
    expect(screen.getByTestId('weapon-checkbox-ac20-1')).toBeDisabled();
    // Same row signal as the out-of-range case.
    expect(screen.getByTestId('weapon-row-ac20-1')).toHaveAttribute(
      'data-disabled',
      'true',
    );
  });
});
