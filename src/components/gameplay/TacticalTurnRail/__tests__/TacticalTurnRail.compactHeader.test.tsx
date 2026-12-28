/**
 * The turn order has viewer-relative force tones and the morale, and leaves
 * the phase and its actions to the battle controls.
 */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IGameUnit, IUnitGameState, MoraleLevel } from '@/types/gameplay';

import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { GamePhase, GameSide, type SideRecord } from '@/types/gameplay';

import type { TacticalTurnRailProps } from '../TacticalTurnRail.types';

import { TacticalTurnRail } from '../TacticalTurnRail';

const UNITS = [
  { id: 'p1', name: 'Atlas AS7-D', side: GameSide.Player, unitRef: 'p1' },
  { id: 'o1', name: 'Marauder MAD-3R', side: GameSide.Opponent, unitRef: 'o1' },
] as IGameUnit[];
const STATES: Record<string, IUnitGameState> = {
  p1: createMinimalUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
  o1: createMinimalUnitState('o1', GameSide.Opponent, { q: 1, r: 0 }),
};

function props(
  overrides: Partial<TacticalTurnRailProps> = {},
): TacticalTurnRailProps {
  return {
    projection: {
      round: 3,
      phase: GamePhase.WeaponAttack,
      activeSide: GameSide.Player,
      activeUnitId: 'p1',
      initiativeOrder: ['p1', 'o1'],
      unresolvedUnits: ['p1', 'o1'],
      blockers: [],
    },
    gameUnits: UNITS,
    unitStates: STATES,
    shellMode: 'combat',
    playerSide: GameSide.Player,
    turn: 3,
    phase: GamePhase.WeaponAttack,
    isHiddenFromViewer: () => false,
    selectedUnitId: null,
    onUnitSelect: jest.fn(),
    ...overrides,
  };
}

const MORALE: SideRecord<MoraleLevel> = {
  [GameSide.Player]: 'STEADY',
  [GameSide.Opponent]: 'SHAKEN',
};

describe('TacticalTurnRail compact battle header', () => {
  it('tones chips by viewer-relative force, not by raw side', () => {
    render(<TacticalTurnRail {...props({ playerSide: GameSide.Opponent })} />);
    expect(screen.getByTestId('rail-unit-o1')).toHaveAttribute(
      'data-force-tone',
      'allied',
    );
    expect(screen.getByTestId('rail-unit-p1')).toHaveAttribute(
      'data-force-tone',
      'opposing',
    );
  });

  it('renders compact viewer-relative morale inside the rail', () => {
    render(
      <TacticalTurnRail
        {...props({ playerSide: GameSide.Opponent, battleMorale: MORALE })}
      />,
    );
    const rail = screen.getByTestId('tactical-turn-rail');
    const morale = within(rail).getByTestId('rail-token-strip');
    expect(within(morale).getAllByRole('meter')).toHaveLength(2);
    expect(
      within(within(rail).getByTestId('rail-force-allied')).getByRole('meter'),
    ).toHaveAccessibleName(/Allied morale/);
    const rows = within(morale).getAllByTestId(/^morale-row-/);
    expect(rows.map((row) => row.textContent)).toEqual([
      'AlliedShaken',
      'EnemySteady',
    ]);
    expect(
      within(morale).getByTestId('morale-level-opponent'),
    ).toHaveAccessibleName('Allied morale: Shaken, 3 of 7');
  });

  it('omits morale when the session has none', () => {
    render(<TacticalTurnRail {...props()} />);
    expect(screen.queryByRole('meter')).toBeNull();
  });

  it('leaves the phase and every action to the battle controls', () => {
    render(<TacticalTurnRail {...props()} />);
    const rail = screen.getByTestId('tactical-turn-rail');
    expect(rail).toHaveAccessibleName(/Turn 3 .*Weapon Attack/);
    expect(within(rail).queryByTestId('phase-name')).toBeNull();
    expect(
      within(rail)
        .getAllByRole('button', { name: / — / })
        .map((button) => button.dataset.testid),
    ).toEqual(['rail-unit-p1', 'rail-unit-o1']);
  });
});
