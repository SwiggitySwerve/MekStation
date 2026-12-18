/**
 * PhaseBanner Component Tests
 *
 * @spec openspec/changes/add-gameplay-ui/specs/gameplay-ui/spec.md
 * @spec openspec/specs/multiplayer-game-surface/spec.md
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import { GamePhase, GameSide } from '@/types/gameplay';

import { PhaseBanner } from '../PhaseBanner';

describe('PhaseBanner', () => {
  const defaultProps = {
    phase: GamePhase.Movement,
    turn: 1,
    activeSide: GameSide.Player,
    isPlayerTurn: true,
  };

  it('should render the phase name', () => {
    render(<PhaseBanner {...defaultProps} />);
    expect(screen.getByText('Movement Phase')).toBeInTheDocument();
  });

  it('should display turn number', () => {
    render(<PhaseBanner {...defaultProps} turn={5} />);
    expect(screen.getByText('5')).toBeInTheDocument();
  });

  it('should show "Your Turn" when player turn', () => {
    render(<PhaseBanner {...defaultProps} isPlayerTurn={true} />);
    expect(screen.getByText('Your Turn')).toBeInTheDocument();
  });

  it('should show "Opponent\'s Turn" when not player turn', () => {
    render(<PhaseBanner {...defaultProps} isPlayerTurn={false} />);
    expect(screen.getByText("Opponent's Turn")).toBeInTheDocument();
  });

  describe('seatless viewer', () => {
    it('names the active side instead of an opponent', () => {
      render(
        <PhaseBanner
          {...defaultProps}
          activeSide={GameSide.Opponent}
          isPlayerTurn={false}
          viewerSide={null}
        />,
      );
      expect(screen.getByTestId('turn-indicator')).toHaveTextContent(
        "Opponent Side's Turn",
      );
    });

    it('names the initiative winner choosing the order', () => {
      render(
        <PhaseBanner
          {...defaultProps}
          compact
          phase={GamePhase.Initiative}
          activeSide={GameSide.Player}
          isPlayerTurn={false}
          viewerSide={null}
        />,
      );
      expect(screen.getByTestId('turn-indicator')).toHaveTextContent(
        'Player picks',
      );
    });

    it('keeps player wording for a seated viewer and explicit labels', () => {
      const { rerender } = render(
        <PhaseBanner
          {...defaultProps}
          activeSide={GameSide.Opponent}
          isPlayerTurn={false}
          viewerSide={GameSide.Player}
        />,
      );
      expect(screen.getByTestId('turn-indicator')).toHaveTextContent(
        "Opponent's Turn",
      );
      rerender(
        <PhaseBanner
          {...defaultProps}
          activeSide={null}
          isPlayerTurn={false}
          viewerSide={null}
          turnLabel="Phase ready"
        />,
      );
      expect(screen.getByTestId('turn-indicator')).toHaveTextContent(
        'Phase ready',
      );
    });
  });

  it('should display status text when provided', () => {
    render(<PhaseBanner {...defaultProps} statusText="Waiting for input" />);
    expect(screen.getByText('Waiting for input')).toBeInTheDocument();
  });

  it('should render different phases correctly', () => {
    const { rerender } = render(
      <PhaseBanner {...defaultProps} phase={GamePhase.Initiative} />,
    );
    expect(screen.getByText('Initiative')).toBeInTheDocument();

    rerender(<PhaseBanner {...defaultProps} phase={GamePhase.WeaponAttack} />);
    expect(screen.getByText('Weapon Attack Phase')).toBeInTheDocument();

    rerender(<PhaseBanner {...defaultProps} phase={GamePhase.Heat} />);
    expect(screen.getByText('Heat Phase')).toBeInTheDocument();
  });

  it('should have banner role for accessibility', () => {
    render(<PhaseBanner {...defaultProps} />);
    expect(screen.getByRole('banner')).toBeInTheDocument();
  });

  it('keeps the default banner appearance when compact is omitted', () => {
    render(<PhaseBanner {...defaultProps} />);
    const banner = screen.getByTestId('phase-banner');
    expect(banner).not.toHaveAttribute('data-compact');
    expect(banner).toHaveClass('bg-green-600', 'px-4', 'py-2');
    expect(screen.getByTestId('phase-name')).toHaveClass('text-lg');
    expect(screen.getByText('Turn')).toBeInTheDocument();
  });

  describe('compact', () => {
    it('renders a single low-chrome 32px line with every banner part', () => {
      render(<PhaseBanner {...defaultProps} turn={3} compact />);
      const banner = screen.getByTestId('phase-banner');
      expect(banner).toHaveAttribute('data-compact', 'true');
      expect(banner).toHaveClass(
        'h-8',
        'flex-nowrap',
        'overflow-hidden',
        'whitespace-nowrap',
        'bg-surface-raised',
        'border-l-4',
        'border-green-500',
      );
      expect(banner).not.toHaveClass('bg-green-600');
      expect(banner).toHaveAttribute('role', 'banner');
      expect(banner).toHaveAttribute('aria-live', 'polite');
      expect(screen.getByTestId('phase-name')).toHaveTextContent(
        'Movement Phase',
      );
      expect(screen.getByTestId('turn-indicator')).toHaveTextContent(
        'Your Turn',
      );
      expect(screen.getByTestId('turn-number')).toHaveTextContent(/^3$/);
      expect(screen.getByText('Turn')).toHaveClass('sr-only');
      const side = screen.getByTestId('active-side-indicator');
      expect(side).toHaveAttribute('data-side', 'player');
      expect(side).toHaveAttribute('aria-label', 'Active side: Player');
    });

    it('uses the phase accent and opponent side', () => {
      render(
        <PhaseBanner
          {...defaultProps}
          compact
          phase={GamePhase.WeaponAttack}
          activeSide={GameSide.Opponent}
          isPlayerTurn={false}
        />,
      );
      expect(screen.getByTestId('phase-banner')).toHaveClass('border-red-500');
      expect(screen.getByTestId('active-side-indicator')).toHaveAttribute(
        'aria-label',
        'Active side: Opponent',
      );
      expect(screen.getByTestId('turn-indicator')).toHaveTextContent(
        "Opponent's Turn",
      );
    });

    it.each([
      [GameSide.Opponent, true, 'Your Turn'],
      [GameSide.Player, false, "Opponent's Turn"],
    ] as const)(
      'describes the turn once for a Bravo player when %s acts',
      (activeSide, isPlayerTurn, label) => {
        render(
          <PhaseBanner
            {...defaultProps}
            compact
            viewerSide={GameSide.Opponent}
            activeSide={activeSide}
            isPlayerTurn={isPlayerTurn}
          />,
        );
        expect(screen.getByTestId('turn-indicator')).toHaveTextContent(label);
        expect(
          screen.queryByTestId('active-side-indicator'),
        ).not.toBeInTheDocument();
      },
    );

    it('omits the side indicator for a null active side', () => {
      render(
        <PhaseBanner
          {...defaultProps}
          compact
          activeSide={null}
          turnLabel="Phase ready"
        />,
      );
      expect(
        screen.queryByTestId('active-side-indicator'),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId('turn-indicator')).toHaveTextContent(
        'Phase ready',
      );
    });

    it('truncates long states with their full text available', () => {
      const longPhase = 'Movement — Opponent Lance Alpha Selecting Routes';
      const longStatus = 'Waiting for the opponent to reconnect to the match';
      render(
        <PhaseBanner
          {...defaultProps}
          compact
          phaseLabel={longPhase}
          statusText={longStatus}
        />,
      );
      const phaseName = screen.getByTestId('phase-name');
      expect(phaseName).toHaveClass('truncate', 'min-w-0');
      expect(phaseName).toHaveAttribute('title', longPhase);
      const status = screen.getByText(longStatus);
      expect(status).toHaveClass('truncate');
      expect(status).toHaveAttribute('title', longStatus);
    });

    it('keeps the drawer toggle keyboard reachable', () => {
      const onToggleDrawer = jest.fn();
      render(
        <PhaseBanner
          {...defaultProps}
          compact
          drawer={{ isDrawerOpen: false, onToggleDrawer }}
        />,
      );
      const toggle = screen.getByTestId('record-sheet-drawer-toggle');
      toggle.focus();
      expect(toggle).toHaveFocus();
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(toggle).toHaveAttribute('aria-controls', 'record-sheet-drawer');
      fireEvent.click(toggle);
      expect(onToggleDrawer).toHaveBeenCalledTimes(1);
    });
  });
});
