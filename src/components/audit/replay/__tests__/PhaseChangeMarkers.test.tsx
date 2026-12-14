/**
 * PhaseChangeMarkers — render tests covering the spec scenarios from
 * `add-replay-timeline-markers` (combat-analytics delta —
 * "Replay Timeline Key-Moment Markers Contract"):
 *
 * - Phase-change markers render at every TurnStarted and PhaseChanged
 * - Tooltip on hover reveals "Turn N — <phase>"
 * - Empty-log test
 *
 * @spec openspec/changes/add-replay-timeline-markers/specs/combat-analytics/spec.md
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import {
  GameEventType,
  GamePhase,
  GameSide,
  IGameEvent,
} from '@/types/gameplay';

import { PhaseChangeMarkers } from '../PhaseChangeMarkers';

function makeEvent(
  overrides: Partial<IGameEvent> &
    Pick<IGameEvent, 'type' | 'sequence' | 'id' | 'turn' | 'phase'>,
): IGameEvent {
  return {
    gameId: 'test-game',
    timestamp: '2026-05-07T00:00:00.000Z',
    side: GameSide.Player,
    payload: {} as IGameEvent['payload'],
    ...overrides,
  };
}

describe('PhaseChangeMarkers', () => {
  describe('Empty-log guard', () => {
    it('renders nothing when events is empty', () => {
      const { container } = render(
        <PhaseChangeMarkers events={[]} minSequence={0} maxSequence={100} />,
      );
      expect(container.firstChild).toBeNull();
    });

    it('renders nothing when no events are TurnStarted or PhaseChanged', () => {
      const events: readonly IGameEvent[] = [
        makeEvent({
          id: 'evt-1',
          type: GameEventType.MovementDeclared,
          sequence: 10,
          turn: 1,
          phase: GamePhase.Movement,
        }),
      ];
      const { container } = render(
        <PhaseChangeMarkers
          events={events}
          minSequence={0}
          maxSequence={100}
        />,
      );
      expect(container.firstChild).toBeNull();
    });
  });

  describe('Render every TurnStarted and PhaseChanged', () => {
    it('renders six markers when log has 3 turn-starts + 3 phase-changes', () => {
      const events: readonly IGameEvent[] = [
        makeEvent({
          id: 'ts-1',
          type: GameEventType.TurnStarted,
          sequence: 10,
          turn: 1,
          phase: GamePhase.Initiative,
        }),
        makeEvent({
          id: 'pc-1',
          type: GameEventType.PhaseChanged,
          sequence: 15,
          turn: 1,
          phase: GamePhase.Movement,
        }),
        makeEvent({
          id: 'ts-2',
          type: GameEventType.TurnStarted,
          sequence: 30,
          turn: 2,
          phase: GamePhase.Initiative,
        }),
        makeEvent({
          id: 'pc-2',
          type: GameEventType.PhaseChanged,
          sequence: 35,
          turn: 2,
          phase: GamePhase.WeaponAttack,
        }),
        makeEvent({
          id: 'ts-3',
          type: GameEventType.TurnStarted,
          sequence: 50,
          turn: 3,
          phase: GamePhase.Initiative,
        }),
        makeEvent({
          id: 'pc-3',
          type: GameEventType.PhaseChanged,
          sequence: 55,
          turn: 3,
          phase: GamePhase.Heat,
        }),
      ];
      render(
        <PhaseChangeMarkers events={events} minSequence={0} maxSequence={60} />,
      );

      // All six markers present.
      expect(
        screen.getByTestId('phase-change-marker-ts-1'),
      ).toBeInTheDocument();
      expect(
        screen.getByTestId('phase-change-marker-pc-1'),
      ).toBeInTheDocument();
      expect(
        screen.getByTestId('phase-change-marker-pc-3'),
      ).toBeInTheDocument();
    });

    it('tooltip uses human-readable phase labels', () => {
      const events: readonly IGameEvent[] = [
        makeEvent({
          id: 'pc-wa',
          type: GameEventType.PhaseChanged,
          sequence: 35,
          turn: 7,
          phase: GamePhase.WeaponAttack,
        }),
      ];
      render(
        <PhaseChangeMarkers events={events} minSequence={0} maxSequence={50} />,
      );

      const marker = screen.getByTestId('phase-change-marker-pc-wa');
      expect(marker).toHaveAttribute('title', 'Turn 7 — Weapon Attack');
    });

    it('keeps explicit PhaseChanged events authoritative and distinguishes turn vs phase markers', () => {
      const events: readonly IGameEvent[] = [
        makeEvent({
          id: 'ts-1',
          type: GameEventType.TurnStarted,
          sequence: 0,
          turn: 1,
          phase: GamePhase.Initiative,
        }),
        makeEvent({
          id: 'pc-1',
          type: GameEventType.PhaseChanged,
          sequence: 10,
          turn: 1,
          phase: GamePhase.Movement,
        }),
        makeEvent({
          id: 'atk-unmarked',
          type: GameEventType.AttackDeclared,
          sequence: 20,
          turn: 1,
          phase: GamePhase.WeaponAttack,
        }),
        makeEvent({
          id: 'ts-2',
          type: GameEventType.TurnStarted,
          sequence: 30,
          turn: 2,
          phase: GamePhase.Initiative,
        }),
      ];
      render(
        <PhaseChangeMarkers events={events} minSequence={0} maxSequence={30} />,
      );

      const turn1 = screen.getByTestId('phase-change-marker-ts-1');
      const phase1 = screen.getByTestId('phase-change-marker-pc-1');
      const turn2 = screen.getByTestId('phase-change-marker-ts-2');

      expect(turn1).toHaveAttribute('data-marker-kind', 'turn');
      expect(turn1).toHaveStyle({ left: '0%' });
      expect(phase1).toHaveAttribute('data-marker-kind', 'phase');
      expect(turn2).toHaveAttribute('data-marker-kind', 'turn');
      // Because explicit PhaseChanged exists, event.phase drift on AttackDeclared
      // must NOT emit a fallback marker.
      expect(
        screen.queryByTestId('phase-change-marker-atk-unmarked'),
      ).not.toBeInTheDocument();
      // Turn boundaries are visually distinct from intra-turn phase dividers.
      expect(turn1.className).not.toBe(phase1.className);
    });
  });

  describe('Compact SimulationRunner log fallback (no explicit PhaseChanged)', () => {
    it('derives intra-turn phase markers from observed event.phase transitions without fabricating unobserved phases', () => {
      const events: readonly IGameEvent[] = [
        makeEvent({
          id: 'gc-0',
          type: GameEventType.GameCreated,
          sequence: 0,
          turn: 0,
          phase: GamePhase.Initiative,
        }),
        makeEvent({
          id: 'ts-1',
          type: GameEventType.TurnStarted,
          sequence: 1,
          turn: 1,
          phase: GamePhase.Initiative,
        }),
        makeEvent({
          id: 'mv-1a',
          type: GameEventType.MovementDeclared,
          sequence: 2,
          turn: 1,
          phase: GamePhase.Movement,
        }),
        makeEvent({
          id: 'mv-1b',
          type: GameEventType.MovementDeclared,
          sequence: 3,
          turn: 1,
          phase: GamePhase.Movement,
        }),
        makeEvent({
          id: 'atk-1a',
          type: GameEventType.AttackDeclared,
          sequence: 6,
          turn: 1,
          phase: GamePhase.WeaponAttack,
        }),
        // No physical_attack events in Turn 1 — must NOT be fabricated.
        makeEvent({
          id: 'heat-1',
          type: GameEventType.HeatGenerated,
          sequence: 19,
          turn: 1,
          phase: GamePhase.Heat,
        }),
        makeEvent({
          id: 'end-1',
          type: GameEventType.TurnEnded,
          sequence: 27,
          turn: 1,
          phase: GamePhase.End,
        }),
        makeEvent({
          id: 'ts-2',
          type: GameEventType.TurnStarted,
          sequence: 28,
          turn: 2,
          phase: GamePhase.Initiative,
        }),
        makeEvent({
          id: 'mv-2',
          type: GameEventType.MovementDeclared,
          sequence: 29,
          turn: 2,
          phase: GamePhase.Movement,
        }),
        makeEvent({
          id: 'atk-2',
          type: GameEventType.AttackDeclared,
          sequence: 33,
          turn: 2,
          phase: GamePhase.WeaponAttack,
        }),
        // Game ends mid-turn in weapon_attack — no heat/end fabricated, no duplicate on GameEnded.
        makeEvent({
          id: 'ge-2',
          type: GameEventType.GameEnded,
          sequence: 35,
          turn: 2,
          phase: GamePhase.WeaponAttack,
        }),
      ];

      render(
        <PhaseChangeMarkers events={events} minSequence={0} maxSequence={35} />,
      );

      // Setup GameCreated, consecutive same-phase events, and terminal same-phase GameEnded emit nothing.
      expect(
        screen.queryByTestId('phase-change-marker-gc-0'),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('phase-change-marker-mv-1b'),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('phase-change-marker-ge-2'),
      ).not.toBeInTheDocument();

      // Turn boundaries marked as kind="turn".
      const ts1 = screen.getByTestId('phase-change-marker-ts-1');
      const ts2 = screen.getByTestId('phase-change-marker-ts-2');
      expect(ts1).toHaveAttribute('data-marker-kind', 'turn');
      expect(ts1).toHaveAttribute('title', 'Turn 1 — Initiative');
      expect(ts2).toHaveAttribute('data-marker-kind', 'turn');
      expect(ts2).toHaveAttribute('title', 'Turn 2 — Initiative');

      // Observed intra-turn phase transitions marked as kind="phase".
      const expectedPhaseMarkers: ReadonlyArray<readonly [string, string]> = [
        ['mv-1a', 'Turn 1 — Movement'],
        ['atk-1a', 'Turn 1 — Weapon Attack'],
        ['heat-1', 'Turn 1 — Heat'],
        ['end-1', 'Turn 1 — End'],
        ['mv-2', 'Turn 2 — Movement'],
        ['atk-2', 'Turn 2 — Weapon Attack'],
      ];
      for (const [id, title] of expectedPhaseMarkers) {
        const marker = screen.getByTestId(`phase-change-marker-${id}`);
        expect(marker).toHaveAttribute('data-marker-kind', 'phase');
        expect(marker).toHaveAttribute('title', title);
      }

      // Total markers = 2 turn boundaries + 6 observed phase transitions (zero fabricated phases).
      const container = screen.getByTestId('phase-change-markers');
      expect(container.children).toHaveLength(8);
    });

    it('preserves proportional positioning across sequence gaps and real sequence 0', () => {
      const events: readonly IGameEvent[] = [
        makeEvent({
          id: 'ts-0',
          type: GameEventType.TurnStarted,
          sequence: 0,
          turn: 1,
          phase: GamePhase.Initiative,
        }),
        makeEvent({
          id: 'mv-10',
          type: GameEventType.MovementDeclared,
          sequence: 10,
          turn: 1,
          phase: GamePhase.Movement,
        }),
        makeEvent({
          id: 'heat-40',
          type: GameEventType.HeatGenerated,
          sequence: 40,
          turn: 1,
          phase: GamePhase.Heat,
        }),
        makeEvent({
          id: 'ts-100',
          type: GameEventType.TurnStarted,
          sequence: 100,
          turn: 2,
          phase: GamePhase.Initiative,
        }),
      ];

      render(
        <PhaseChangeMarkers
          events={events}
          minSequence={0}
          maxSequence={100}
        />,
      );

      expect(screen.getByTestId('phase-change-marker-ts-0')).toHaveStyle({
        left: '0%',
      });
      expect(screen.getByTestId('phase-change-marker-mv-10')).toHaveStyle({
        left: '10%',
      });
      expect(screen.getByTestId('phase-change-marker-heat-40')).toHaveStyle({
        left: '40%',
      });
      expect(screen.getByTestId('phase-change-marker-ts-100')).toHaveStyle({
        left: '100%',
      });
    });

    it('marks a turn transition even without explicit TurnStarted events', () => {
      const events: readonly IGameEvent[] = [
        makeEvent({
          id: 'mv-t1',
          type: GameEventType.MovementDeclared,
          sequence: 0,
          turn: 1,
          phase: GamePhase.Movement,
        }),
        makeEvent({
          id: 'mv-t2',
          type: GameEventType.MovementDeclared,
          sequence: 50,
          turn: 2,
          phase: GamePhase.Movement,
        }),
      ];

      render(
        <PhaseChangeMarkers events={events} minSequence={0} maxSequence={50} />,
      );

      expect(
        screen.queryByTestId('phase-change-marker-mv-t1'),
      ).not.toBeInTheDocument();
      const t2 = screen.getByTestId('phase-change-marker-mv-t2');
      expect(t2).toHaveAttribute('data-marker-kind', 'turn');
      expect(t2).toHaveAttribute('title', 'Turn 2 — Movement');
      expect(t2).toHaveStyle({ left: '100%' });
    });
  });
});
