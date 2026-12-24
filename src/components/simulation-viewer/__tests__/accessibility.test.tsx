import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';

import type { IFilterDefinition } from '@/components/simulation-viewer/types';
import type { IAnomaly } from '@/types/simulation-viewer';

import { axe, toHaveNoViolations } from '@/__tests__/helpers/axe';
import { AnomalyAlertCard } from '@/components/simulation-viewer/AnomalyAlertCard';
import { DrillDownLink } from '@/components/simulation-viewer/DrillDownLink';
import { FilterPanel } from '@/components/simulation-viewer/FilterPanel';
import { KPICard } from '@/components/simulation-viewer/KPICard';
import { TabNavigation } from '@/components/simulation-viewer/TabNavigation';
import { TrendChart } from '@/components/simulation-viewer/TrendChart';
import {
  announce,
  handleArrowNavigation,
  createKeyboardClickHandler,
  FOCUS_RING_CLASSES,
  FOCUS_RING_INSET_CLASSES,
  SR_ONLY_CLASSES,
} from '@/utils/accessibility';

expect.extend(toHaveNoViolations);

function mockKeyboardEvent(key: string) {
  return { key, preventDefault: jest.fn() };
}

const mockAnomaly: IAnomaly = {
  id: 'anom-001',
  type: 'heat-suicide',
  severity: 'warning',
  battleId: 'battle-123',
  turn: 8,
  unitId: 'unit-001',
  message: 'Atlas AS7-D generated 35 heat (threshold: 30)',
  configKey: 'heatSuicideThreshold',
  timestamp: Date.now(),
};

const mockTrendData = [
  { date: '2025-01-01', value: 100 },
  { date: '2025-01-08', value: 150 },
  { date: '2025-01-15', value: 130 },
];

const mockFilters: IFilterDefinition[] = [
  {
    id: 'severity',
    label: 'Severity',
    options: ['critical', 'warning', 'info'],
    optionLabels: { critical: 'Critical', warning: 'Warning', info: 'Info' },
  },
];

describe('Accessibility Tests', () => {
  describe('KPICard', () => {
    it('should have no axe violations for static card', async () => {
      const { container } = render(<KPICard label="Win Rate" value="80%" />);
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('should have no axe violations for clickable card', async () => {
      const { container } = render(
        <KPICard label="Win Rate" value="80%" onClick={() => {}} />,
      );
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('should have role=button when clickable', () => {
      render(<KPICard label="Win Rate" value="80%" onClick={() => {}} />);
      const card = screen.getByRole('button');
      expect(card).toHaveAttribute('aria-label', 'Win Rate: 80%');
    });
  });

  describe('TrendChart', () => {
    it('should have no axe violations', async () => {
      const { container } = render(
        <TrendChart data={mockTrendData} timeRange="7d" height={300} />,
      );
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('should have descriptive aria-label on chart SVG', () => {
      render(<TrendChart data={mockTrendData} timeRange="7d" height={300} />);
      const svg = screen.getByTestId('trend-chart-svg');
      expect(svg).toHaveAttribute('role', 'img');
      expect(svg.getAttribute('aria-label')).toContain('3 data points');
    });

    it('should have accessible time range select', () => {
      render(
        <TrendChart
          data={mockTrendData}
          timeRange="7d"
          onTimeRangeChange={() => {}}
          height={300}
        />,
      );
      const select = screen.getByLabelText('Time range');
      expect(select).toBeInTheDocument();
      expect(select.className).toContain('focus:ring-2');
    });
  });

  describe('AnomalyAlertCard', () => {
    it('should have no axe violations', async () => {
      const { container } = render(<AnomalyAlertCard anomaly={mockAnomaly} />);
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('should have role=alert', () => {
      render(<AnomalyAlertCard anomaly={mockAnomaly} />);
      const alert = screen.getByRole('alert');
      expect(alert).toBeInTheDocument();
      expect(alert).toHaveAttribute('aria-label');
    });

    it('action buttons should have focus indicators', () => {
      render(
        <AnomalyAlertCard
          anomaly={mockAnomaly}
          onDismiss={() => {}}
          onViewBattle={() => {}}
        />,
      );
      const dismissButton = screen.getByText('Dismiss');
      expect(dismissButton.className).toContain('focus:ring-2');

      const viewBattleButton = screen.getByText('View Battle');
      expect(viewBattleButton.className).toContain('focus:ring-2');
    });
  });

  describe('TabNavigation', () => {
    it('should have no axe violations', async () => {
      const { container } = render(
        <>
          <TabNavigation
            activeTab="campaign-dashboard"
            onTabChange={() => {}}
          />
          <div id="panel-campaign-dashboard" role="tabpanel" />
          <div id="panel-encounter-history" role="tabpanel" hidden />
          <div id="panel-analysis-bugs" role="tabpanel" hidden />
        </>,
      );
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('should support Home and End keys', () => {
      const onTabChange = jest.fn();
      render(
        <TabNavigation
          activeTab="encounter-history"
          onTabChange={onTabChange}
        />,
      );
      const tablist = screen.getByRole('tablist');

      fireEvent.keyDown(tablist, { key: 'Home' });
      expect(onTabChange).toHaveBeenCalledWith('campaign-dashboard');

      fireEvent.keyDown(tablist, { key: 'End' });
      expect(onTabChange).toHaveBeenCalledWith('analysis-bugs');
    });

    it('should have aria-controls linking tabs to panels', () => {
      render(
        <TabNavigation activeTab="campaign-dashboard" onTabChange={() => {}} />,
      );
      const tabs = screen.getAllByRole('tab');
      expect(tabs[0]).toHaveAttribute(
        'aria-controls',
        'panel-campaign-dashboard',
      );
      expect(tabs[1]).toHaveAttribute(
        'aria-controls',
        'panel-encounter-history',
      );
      expect(tabs[2]).toHaveAttribute('aria-controls', 'panel-analysis-bugs');
    });
  });

  describe('DrillDownLink', () => {
    it('should have no axe violations', async () => {
      const { container } = render(
        <DrillDownLink
          label="View Details"
          targetTab="encounter-history"
          onClick={() => {}}
        />,
      );
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('should have role=link and aria-label', () => {
      render(
        <DrillDownLink
          label="View Details"
          targetTab="encounter-history"
          onClick={() => {}}
        />,
      );
      const link = screen.getByRole('link');
      expect(link).toHaveAttribute('aria-label', 'Navigate to View Details');
      expect(link).toHaveAttribute('tabindex', '0');
    });
  });

  describe('FilterPanel', () => {
    it('should have no axe violations', async () => {
      const { container } = render(
        <FilterPanel
          filters={mockFilters}
          activeFilters={{}}
          onFilterChange={() => {}}
        />,
      );
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('should have region role and aria-label', () => {
      render(
        <FilterPanel
          filters={mockFilters}
          activeFilters={{}}
          onFilterChange={() => {}}
        />,
      );
      const panel = screen.getByRole('region');
      expect(panel).toHaveAttribute('aria-label', 'Filter controls');
    });

    it('should have accessible badge close buttons', () => {
      render(
        <FilterPanel
          filters={mockFilters}
          activeFilters={{ severity: ['critical'] }}
          onFilterChange={() => {}}
        />,
      );
      const badgeClose = screen.getByLabelText('Remove Critical filter');
      expect(badgeClose).toBeInTheDocument();
      expect(badgeClose.className).toContain('focus:ring-2');
    });

    it('should have accessible checkboxes with labels', () => {
      render(
        <FilterPanel
          filters={mockFilters}
          activeFilters={{}}
          onFilterChange={() => {}}
        />,
      );
      const checkbox = screen.getByLabelText('Filter by Critical');
      expect(checkbox).toBeInTheDocument();
      expect(checkbox).toHaveAttribute('type', 'checkbox');
    });
  });
});

describe('Accessibility Utilities', () => {
  describe('announce', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      document.querySelectorAll('[aria-live]').forEach((el) => el.remove());
    });

    afterEach(() => {
      jest.runOnlyPendingTimers();
      jest.useRealTimers();
      document.querySelectorAll('[aria-live]').forEach((el) => el.remove());
    });

    it('should create a live region announcement', () => {
      announce('Filter applied');
      const liveRegions = document.querySelectorAll('[aria-live="polite"]');
      const lastRegion = liveRegions[liveRegions.length - 1];
      expect(lastRegion).not.toBeNull();
      expect(lastRegion?.textContent).toBe('Filter applied');
      expect(lastRegion).toHaveAttribute('role', 'status');
      expect(lastRegion).toHaveAttribute('aria-atomic', 'true');
    });

    it('should use assertive priority when specified', () => {
      announce('Error occurred', 'assertive');
      const liveRegion = document.querySelector('[aria-live="assertive"]');
      expect(liveRegion).not.toBeNull();
      expect(liveRegion?.textContent).toBe('Error occurred');
    });

    it('should remove the announcement after timeout', () => {
      announce('Temporary message');
      const liveRegions = document.querySelectorAll('[aria-live="polite"]');
      expect(liveRegions.length).toBeGreaterThan(0);

      jest.advanceTimersByTime(1100);
      const remaining = document.querySelectorAll('[aria-live="polite"]');
      expect(remaining.length).toBe(0);
    });
  });

  describe('handleArrowNavigation', () => {
    it('should navigate right in horizontal mode', () => {
      const event = mockKeyboardEvent('ArrowRight');
      const result = handleArrowNavigation(event, 0, 3, 'horizontal');
      expect(result).toBe(1);
      expect(event.preventDefault).toHaveBeenCalled();
    });

    it('should navigate left in horizontal mode', () => {
      const event = mockKeyboardEvent('ArrowLeft');
      const result = handleArrowNavigation(event, 1, 3, 'horizontal');
      expect(result).toBe(0);
    });

    it('should wrap around at boundaries', () => {
      const event = mockKeyboardEvent('ArrowRight');
      const result = handleArrowNavigation(event, 2, 3, 'horizontal');
      expect(result).toBe(0);
    });

    it('should navigate down in vertical mode', () => {
      const event = mockKeyboardEvent('ArrowDown');
      const result = handleArrowNavigation(event, 0, 5, 'vertical');
      expect(result).toBe(1);
    });

    it('should navigate up in vertical mode', () => {
      const event = mockKeyboardEvent('ArrowUp');
      const result = handleArrowNavigation(event, 1, 5, 'vertical');
      expect(result).toBe(0);
    });

    it('should handle Home key', () => {
      const event = mockKeyboardEvent('Home');
      const result = handleArrowNavigation(event, 3, 5, 'horizontal');
      expect(result).toBe(0);
    });

    it('should handle End key', () => {
      const event = mockKeyboardEvent('End');
      const result = handleArrowNavigation(event, 0, 5, 'horizontal');
      expect(result).toBe(4);
    });

    it('should return null for non-navigation keys', () => {
      const event = mockKeyboardEvent('a');
      const result = handleArrowNavigation(event, 0, 5, 'horizontal');
      expect(result).toBeNull();
      expect(event.preventDefault).not.toHaveBeenCalled();
    });
  });

  describe('createKeyboardClickHandler', () => {
    it('should call callback on Enter', () => {
      const callback = jest.fn();
      const handler = createKeyboardClickHandler(callback);
      const event = mockKeyboardEvent('Enter');

      handler(event);
      expect(callback).toHaveBeenCalledTimes(1);
      expect(event.preventDefault).toHaveBeenCalled();
    });

    it('should call callback on Space', () => {
      const callback = jest.fn();
      const handler = createKeyboardClickHandler(callback);
      const event = mockKeyboardEvent(' ');

      handler(event);
      expect(callback).toHaveBeenCalledTimes(1);
    });

    it('should not call callback on other keys', () => {
      const callback = jest.fn();
      const handler = createKeyboardClickHandler(callback);
      const event = mockKeyboardEvent('Tab');

      handler(event);
      expect(callback).not.toHaveBeenCalled();
      expect(event.preventDefault).not.toHaveBeenCalled();
    });
  });

  describe('CSS class constants', () => {
    it('FOCUS_RING_CLASSES should include ring and offset', () => {
      expect(FOCUS_RING_CLASSES).toContain('focus:ring-2');
      expect(FOCUS_RING_CLASSES).toContain('focus:ring-accent');
      expect(FOCUS_RING_CLASSES).toContain('focus:ring-offset-2');
      expect(FOCUS_RING_CLASSES).toContain('focus:ring-offset-surface-base');
    });

    it('FOCUS_RING_INSET_CLASSES should use inset variant', () => {
      expect(FOCUS_RING_INSET_CLASSES).toContain('focus:ring-inset');
      expect(FOCUS_RING_INSET_CLASSES).toContain('focus:ring-2');
    });

    it('SR_ONLY_CLASSES should hide content visually', () => {
      expect(SR_ONLY_CLASSES).toContain('overflow-hidden');
      expect(SR_ONLY_CLASSES).toContain('absolute');
    });
  });
});
