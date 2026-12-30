import { act, render, screen } from '@testing-library/react';
import React from 'react';

import {
  PHASE_ANNOUNCE_DWELL_MS,
  PHASE_ANNOUNCE_FADE_MS,
  PhaseChangeAnnouncer,
} from '@/components/gameplay/PhaseChangeAnnouncer';
import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import { GamePhase, GameSide } from '@/types/gameplay';

jest.mock('@/hooks/useReducedMotion', () => ({
  usePrefersReducedMotion: jest.fn(),
}));

const mockReducedMotion = usePrefersReducedMotion as jest.MockedFunction<
  typeof usePrefersReducedMotion
>;

function announcer(phase: GamePhase, turn: number, firstMover?: GameSide) {
  return (
    <PhaseChangeAnnouncer
      phase={phase}
      turn={turn}
      firstMover={firstMover}
      playerSide={GameSide.Player}
    />
  );
}

describe('PhaseChangeAnnouncer', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockReducedMotion.mockReturnValue(false);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('stays quiet for the phase the screen opened on', () => {
    render(announcer(GamePhase.Movement, 1, GameSide.Opponent));
    expect(screen.queryByTestId('phase-change-announcer')).toBeNull();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('announces a phase change with round, phase and who moves first', () => {
    const { rerender } = render(announcer(GamePhase.Initiative, 2));
    rerender(announcer(GamePhase.Movement, 2, GameSide.Opponent));

    const card = screen.getByTestId('phase-change-announcer');
    expect(card).toHaveTextContent('Round 2');
    expect(card).toHaveTextContent('Movement Phase');
    expect(card).toHaveTextContent('Opposing force moves first');
    expect(card).toHaveAttribute('data-phase', GamePhase.Movement);
    expect(card).toHaveAttribute('data-battle-message', 'waiting');
    expect(card.className).toContain('transition-opacity');
  });

  it('names the allied force when the player moves first', () => {
    const { rerender } = render(announcer(GamePhase.Initiative, 1));
    rerender(announcer(GamePhase.Movement, 1, GameSide.Player));
    expect(screen.getByTestId('phase-change-announcer')).toHaveTextContent(
      'Allied force moves first',
    );
  });

  it('announces a routine phase without repeating the round bar over the map', () => {
    const { rerender } = render(announcer(GamePhase.Movement, 1));
    rerender(announcer(GamePhase.WeaponAttack, 1));
    const announcement = screen.getByTestId('phase-change-announcer');
    expect(announcement).toHaveClass('sr-only');
    expect(announcement).not.toHaveAttribute('data-battle-message');
    expect(screen.getByRole('status')).toContainElement(announcement);
  });

  it('announces a new round even when the phase name repeats', () => {
    const { rerender } = render(announcer(GamePhase.Movement, 1));
    act(() => {
      jest.advanceTimersByTime(PHASE_ANNOUNCE_DWELL_MS * 2);
    });
    rerender(announcer(GamePhase.Movement, 2));
    expect(screen.getByTestId('phase-change-announcer')).toHaveTextContent(
      'Round 2',
    );
  });

  it('announces only the phases the player acts in: three a round', () => {
    const { rerender } = render(announcer(GamePhase.End, 1));
    const shown: string[] = [];
    for (const phase of [
      GamePhase.Initiative,
      GamePhase.Movement,
      GamePhase.WeaponAttack,
      GamePhase.PhysicalAttack,
      GamePhase.Heat,
      GamePhase.End,
    ]) {
      rerender(announcer(phase, 2, GameSide.Player));
      const card = screen.queryByTestId('phase-change-announcer');
      if (card) shown.push(card.getAttribute('data-phase') ?? '');
      act(() => {
        jest.advanceTimersByTime(
          PHASE_ANNOUNCE_DWELL_MS + PHASE_ANNOUNCE_FADE_MS,
        );
      });
    }
    expect(shown).toEqual([
      GamePhase.Movement,
      GamePhase.WeaponAttack,
      GamePhase.PhysicalAttack,
    ]);
  });

  it('clears a card still up when an automatic phase starts', () => {
    const { rerender } = render(announcer(GamePhase.WeaponAttack, 1));
    rerender(announcer(GamePhase.PhysicalAttack, 1));
    expect(screen.getByTestId('phase-change-announcer')).toBeInTheDocument();
    rerender(announcer(GamePhase.Heat, 1));
    expect(screen.queryByTestId('phase-change-announcer')).toBeNull();
  });

  it('fades out after its dwell and then leaves the board', () => {
    const { rerender } = render(announcer(GamePhase.Movement, 1));
    rerender(announcer(GamePhase.WeaponAttack, 1));

    act(() => {
      jest.advanceTimersByTime(PHASE_ANNOUNCE_DWELL_MS);
    });
    expect(screen.getByTestId('phase-change-announcer')).toHaveAttribute(
      'data-stage',
      'fading',
    );
    act(() => {
      jest.advanceTimersByTime(PHASE_ANNOUNCE_FADE_MS);
    });
    expect(screen.queryByTestId('phase-change-announcer')).toBeNull();
  });

  it('under reduced motion shows the same card statically, with no fade', () => {
    mockReducedMotion.mockReturnValue(true);
    const { rerender } = render(announcer(GamePhase.Movement, 1));
    rerender(announcer(GamePhase.WeaponAttack, 1));

    const card = screen.getByTestId('phase-change-announcer');
    expect(card).toHaveTextContent('Weapon Attack Phase');
    expect(card.className).not.toContain('transition');

    act(() => {
      jest.advanceTimersByTime(PHASE_ANNOUNCE_DWELL_MS);
    });
    expect(screen.queryByTestId('phase-change-announcer')).toBeNull();
  });

  it('never takes pointer input from the map', () => {
    render(announcer(GamePhase.Movement, 1));
    expect(screen.getByRole('status').className).toContain(
      'pointer-events-none',
    );
  });
});
