import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IViolation } from '@/pages-modules/simulation-viewer/AnalysisBugs';
import type { IBattleEvent } from '@/pages-modules/simulation-viewer/EncounterHistory';

import { VirtualizedViolationLog } from '@/components/simulation-viewer/VirtualizedViolationLog';
import { VirtualizedTimeline } from '@/pages-modules/simulation-viewer/encounter-history/VirtualizedTimeline';

function generateEvents(count: number): IBattleEvent[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `event-${i}`,
    turn: Math.floor(i / 10) + 1,
    phase: ['Movement', 'Firing', 'Physical', 'Heat'][i % 4],
    timestamp: Date.now() + i * 1000,
    type: (['movement', 'attack', 'damage', 'status-change'] as const)[i % 4],
    description: `Event ${i}: Unit Alpha engages target Bravo`,
    involvedUnits: [`unit-${i % 5}`, `unit-${(i + 1) % 5}`],
  }));
}

function generateViolations(count: number): IViolation[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `violation-${i}`,
    type: ['heat-check', 'movement-rules', 'los-validation', 'damage-calc'][
      i % 4
    ],
    severity: (['critical', 'warning', 'info'] as const)[i % 3],
    message: `Violation ${i}: Invariant check failed for unit ${i % 10}`,
    battleId: `battle-${i % 5}`,
    timestamp: new Date(2025, 0, 1 + (i % 30), i % 24, i % 60).toISOString(),
  }));
}

// The render budgets below are wall-clock assertions. A multi-worker unit shard
// measures CPU contention, not the components, so they are asserted only where
// a perf lane pins them: SIMULATION_PERF_ASSERTIONS=true (the Simulation Checks
// "wall-clock budgets" step, the nightly perf job, `npm run test:perf-sensitive`)
// or an explicit VIRTUALIZED_RENDER_BUDGET_MS (which also pins the budget). Same
// pattern as fogOfWar.test.ts and the simulation integration suites; every
// render still runs and is checked for its test id in every unit shard.
const RENDER_BUDGET_MS =
  Number(process.env.VIRTUALIZED_RENDER_BUDGET_MS) || 500;
const assertRenderBudget =
  Boolean(process.env.VIRTUALIZED_RENDER_BUDGET_MS) ||
  process.env.SIMULATION_PERF_ASSERTIONS === 'true';

function expectWithinRenderBudget(elapsedMs: number): void {
  if (assertRenderBudget) expect(elapsedMs).toBeLessThan(RENDER_BUDGET_MS);
}

describe('Performance Tests', () => {
  describe('VirtualizedTimeline', () => {
    it('should render 1000 events with a median mount time <500ms', () => {
      const events = generateEvents(1000);
      const samples: number[] = [];

      // Keep the same budget; tolerate isolated CI scheduling/GC pauses.
      // Fresh mounts (not memoized rerenders) must meet it in 3 of 5 samples.
      for (let sample = 0; sample < 5; sample++) {
        const start = performance.now();
        const view = render(<VirtualizedTimeline events={events} />);
        samples.push(performance.now() - start);
        try {
          expect(view.getByTestId('virtualized-timeline')).toBeInTheDocument();
        } finally {
          view.unmount();
        }
      }

      const median = [...samples].sort((a, b) => a - b)[2];
      if (process.env.PRINT_PERF_BUDGETS === '1') {
        process.stdout.write(
          `Timeline mount samples (ms): ${samples.join(', ')}; median: ${median}\n`,
        );
      }
      expectWithinRenderBudget(median);
    });

    it('should render 5000 events in <500ms', () => {
      const events = generateEvents(5000);

      const start = performance.now();
      render(<VirtualizedTimeline events={events} />);
      const end = performance.now();

      expect(screen.getByTestId('virtualized-timeline')).toBeInTheDocument();
      expectWithinRenderBudget(end - start);
    });

    it('should render empty state when no events provided', () => {
      render(<VirtualizedTimeline events={[]} />);

      expect(
        screen.getByTestId('virtualized-timeline-empty'),
      ).toBeInTheDocument();
      expect(screen.getByText('No events recorded.')).toBeInTheDocument();
    });

    it('should accept custom height and itemHeight props', () => {
      const events = generateEvents(100);

      render(
        <VirtualizedTimeline events={events} height={400} itemHeight={60} />,
      );

      expect(screen.getByTestId('virtualized-timeline')).toBeInTheDocument();
    });
  });

  describe('VirtualizedViolationLog', () => {
    it('should render 1000 violations in <500ms', () => {
      const violations = generateViolations(1000);

      const start = performance.now();
      render(<VirtualizedViolationLog violations={violations} />);
      const end = performance.now();

      expectWithinRenderBudget(end - start);
      expect(
        screen.getByTestId('virtualized-violation-log'),
      ).toBeInTheDocument();
    });

    it('should render 5000 violations in <500ms', () => {
      const violations = generateViolations(5000);

      const start = performance.now();
      render(<VirtualizedViolationLog violations={violations} />);
      const end = performance.now();

      expect(
        screen.getByTestId('virtualized-violation-log'),
      ).toBeInTheDocument();
      expectWithinRenderBudget(end - start);
    });

    it('should render empty state when no violations provided', () => {
      render(<VirtualizedViolationLog violations={[]} />);

      expect(
        screen.getByTestId('virtualized-violation-log-empty'),
      ).toBeInTheDocument();
      expect(
        screen.getByText('No violations match the current filters.'),
      ).toBeInTheDocument();
    });

    it('should accept custom height and itemHeight props', () => {
      const violations = generateViolations(100);

      render(
        <VirtualizedViolationLog
          violations={violations}
          height={400}
          itemHeight={50}
        />,
      );

      expect(
        screen.getByTestId('virtualized-violation-log'),
      ).toBeInTheDocument();
    });

    it('should render column headers', () => {
      const violations = generateViolations(10);

      render(<VirtualizedViolationLog violations={violations} />);

      expect(screen.getByText('Severity')).toBeInTheDocument();
      expect(screen.getByText('Timestamp')).toBeInTheDocument();
      expect(screen.getByText('Type')).toBeInTheDocument();
      expect(screen.getByText('Message')).toBeInTheDocument();
    });

    it('should show Actions column when onViewBattle is provided', () => {
      const violations = generateViolations(10);
      const onViewBattle = jest.fn();

      render(
        <VirtualizedViolationLog
          violations={violations}
          onViewBattle={onViewBattle}
        />,
      );

      expect(screen.getByText('Actions')).toBeInTheDocument();
    });
  });
});
