/**
 * Compact battle header: viewer-relative force tones, inline morale and the
 * single primary phase-advance action.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md "Tactical Turn Order Rail"
 */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IGameUnit, IUnitGameState, MoraleLevel } from '@/types/gameplay';

import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { GamePhase, GameSide } from '@/types/gameplay';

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

const MORALE: Record<GameSide, MoraleLevel> = {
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
    const morale = within(rail).getByTestId('morale-indicator');
    const rows = within(morale).getAllByTestId(/^morale-row-/);
    expect(rows.map((row) => row.textContent)).toEqual([
      'AlliedShaken',
      'OpposingSteady',
    ]);
    expect(
      within(morale).getByTestId('morale-level-opponent'),
    ).toHaveAccessibleName('Allied morale: Shaken, 3 of 7');
  });

  it('wraps the morale readout with the host-supplied slot', () => {
    render(
      <TacticalTurnRail
        {...props({
          battleMorale: MORALE,
          wrapMorale: (node) => <div data-testid="morale-slot">{node}</div>,
        })}
      />,
    );
    expect(
      within(screen.getByTestId('morale-slot')).getByTestId('morale-indicator'),
    ).toBeInTheDocument();
  });

  it('omits morale when the session has none', () => {
    render(<TacticalTurnRail {...props()} />);
    expect(screen.queryByTestId('morale-indicator')).toBeNull();
  });

  it('shows one primary advance action with its keyboard hint', () => {
    render(
      <TacticalTurnRail
        {...props({
          phaseAdvanceControl: {
            label: 'End Phase',
            disabled: false,
            blockerReasons: [],
            hotkey: 'Enter',
            onAdvance: jest.fn(),
          },
        })}
      />,
    );
    const advance = screen.getByTestId('sp-advance-phase-button');
    expect(advance).toHaveAttribute('aria-keyshortcuts', 'Enter');
    expect(advance).toHaveAttribute('data-emphasis', 'primary');
    expect(within(advance).getByText('Enter').tagName).toBe('KBD');
    expect(screen.getAllByRole('button', { name: /End Phase/ })).toHaveLength(
      1,
    );
  });

  // jsdom has no layout, so this pins the CSS contract that keeps the narrow
  // header from crushing the phase text: the status cluster reserves its
  // natural width and the actions wrap onto their own line instead.
  it('wraps header actions below the phase status when space runs out', () => {
    render(
      <TacticalTurnRail
        {...props({
          projection: {
            ...props().projection,
            blockers: [GameSide.Player, GameSide.Opponent].map((side, i) => ({
              unitId: ['p1', 'o1'][i],
              side,
              phase: GamePhase.WeaponAttack,
              missingAction: 'weapon attack',
            })),
          },
          drawer: { isDrawerOpen: false, onToggleDrawer: jest.fn() },
          phaseAdvanceControl: {
            label: 'End Phase',
            disabled: false,
            blockerReasons: [],
            onAdvance: jest.fn(),
          },
        })}
      />,
    );
    const status = screen.getByTestId('rail-header-status');
    const actions = screen.getByTestId('rail-header-actions');
    const header = status.parentElement as HTMLElement;
    expect(actions.parentElement).toBe(header);
    expect(header).toHaveClass('flex-wrap');
    expect(status).toHaveClass('flex-[1_1_17rem]', 'lg:flex-none');
    expect(status).not.toHaveClass('flex-1');
    expect(
      within(status).getByTestId('rail-blocker-badge'),
    ).toHaveAccessibleName('2 units awaiting weapon attack');
    expect(within(status).getByTestId('phase-name')).toHaveTextContent(
      'Weapon Attack',
    );
    // Desktop: both wrappers dissolve so the strip layout is unchanged.
    expect(header).toHaveClass('lg:contents');
    expect(actions).toHaveClass('ml-auto', 'lg:contents');
    expect(within(actions).getByTestId('sp-advance-phase-button')).toHaveClass(
      'h-11',
    );
    expect(
      within(actions).getByTestId('record-sheet-drawer-toggle'),
    ).toHaveClass('h-11');
  });

  it('describes the disabled reason and hides the hotkey while blocked', () => {
    render(
      <TacticalTurnRail
        {...props({
          phaseAdvanceControl: {
            label: 'End Phase',
            disabled: true,
            disabledReason: 'Atlas AS7-D: weapon attack',
            blockerReasons: ['Atlas AS7-D: weapon attack'],
            hotkey: 'Enter',
            onAdvance: jest.fn(),
          },
        })}
      />,
    );
    const advance = screen.getByTestId('sp-advance-phase-button');
    expect(advance).toBeDisabled();
    expect(advance).toHaveAccessibleDescription('Atlas AS7-D: weapon attack');
    // A blocked advance must not advertise a shortcut that would do nothing.
    expect(advance).not.toHaveAttribute('aria-keyshortcuts');
    expect(within(advance).queryByText('Enter')).toBeNull();
  });
});
