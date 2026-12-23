import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import {
  MobileLoadoutHeader,
  MobileLoadoutStats,
} from '@/components/customizer/mobile/MobileLoadoutHeader';
import {
  getBattleValueReadout,
  STAT_STATUS_TEXT_CLASS,
} from '@/components/customizer/shared/unitStatStatus';

describe('MobileLoadoutHeader', () => {
  const createStats = (
    overrides?: Partial<MobileLoadoutStats>,
  ): MobileLoadoutStats => ({
    weightUsed: 45,
    weightMax: 75,
    slotsUsed: 42,
    slotsMax: 78,
    heatGenerated: 15,
    heatDissipation: 20,
    battleValue: 1500,
    equipmentCount: 12,
    unassignedCount: 3,
    ...overrides,
  });

  const defaultProps = {
    stats: createStats(),
    isExpanded: false,
    onToggle: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Stats Display', () => {
    it('should display weight stats', () => {
      render(<MobileLoadoutHeader {...defaultProps} />);
      expect(screen.getByText('45.0')).toBeInTheDocument();
      expect(screen.getByText('75.0 t')).toBeInTheDocument();
    });

    it('should display slot stats', () => {
      render(<MobileLoadoutHeader {...defaultProps} />);
      expect(screen.getByText('42')).toBeInTheDocument();
      expect(screen.getByText('78')).toBeInTheDocument();
    });

    it('should display heat stats', () => {
      render(<MobileLoadoutHeader {...defaultProps} />);
      expect(screen.getByText('15')).toBeInTheDocument();
      expect(screen.getByText('20')).toBeInTheDocument();
    });

    it('shows Unavailable heat in the warning hue when equipment data failed to load', () => {
      const stats = createStats({
        heatGenerated: undefined,
        heatDissipation: 20,
        equipmentDataUnavailable: true,
        equipmentDataError: 'boom',
      });
      render(<MobileLoadoutHeader {...defaultProps} stats={stats} />);
      const heat = screen.getByText('Heat').parentElement!;
      expect(heat).toHaveTextContent('Unavailable');
      expect(within(heat).getByText('Unavailable')).toHaveClass('text-warning');
    });

    it('should display battle value', () => {
      render(<MobileLoadoutHeader {...defaultProps} />);
      expect(screen.getByText('1,500')).toBeInTheDocument();
    });

    it('shows the shared BV readout when equipment data failed to load', () => {
      const expected = getBattleValueReadout(undefined, true, 'boom');
      const stats = createStats({
        battleValue: undefined,
        equipmentDataUnavailable: true,
        equipmentDataError: 'boom',
      });
      render(<MobileLoadoutHeader {...defaultProps} stats={stats} />);
      expect(screen.getByText(expected.text)).toHaveClass(
        STAT_STATUS_TEXT_CLASS[expected.status],
      );
    });

    it('shows a dash, not Unavailable, when BV is missing but equipment data is not', () => {
      const stats = createStats({ battleValue: undefined });
      render(<MobileLoadoutHeader {...defaultProps} stats={stats} />);
      expect(
        screen.getByText(getBattleValueReadout(undefined, false).text),
      ).toBeInTheDocument();
      expect(screen.queryByText('Unavailable')).not.toBeInTheDocument();
    });
  });

  describe('Overage Indicators', () => {
    it('should show red for weight overage', () => {
      const stats = createStats({ weightUsed: 80, weightMax: 75 });
      const { container } = render(
        <MobileLoadoutHeader {...defaultProps} stats={stats} />,
      );
      const weightValue = container.querySelector('.text-red-400');
      expect(weightValue).toBeInTheDocument();
    });

    it('should show red for slot overage', () => {
      const stats = createStats({ slotsUsed: 85, slotsMax: 78 });
      const { container } = render(
        <MobileLoadoutHeader {...defaultProps} stats={stats} />,
      );
      const slotValue = container.querySelector('.text-red-400');
      expect(slotValue).toBeInTheDocument();
    });

    it('shows heat overage in the shared warning hue, not an error or the amber accent', () => {
      const stats = createStats({ heatGenerated: 25, heatDissipation: 20 });
      const { container } = render(
        <MobileLoadoutHeader {...defaultProps} stats={stats} />,
      );
      expect(STAT_STATUS_TEXT_CLASS.warning).toBe('text-warning');
      expect(screen.getByText('25')).toHaveClass(
        STAT_STATUS_TEXT_CLASS.warning,
      );
      expect(screen.getByText('25')).not.toHaveClass('text-red-400');
      expect(screen.getByText('3 unassigned')).toHaveClass('text-red-400');
      expect(container.querySelector('.text-amber-400')).toBeNull();
    });
  });

  describe('Equipment Count Badge', () => {
    it('should name what the equipment count counts', () => {
      render(<MobileLoadoutHeader {...defaultProps} />);
      expect(screen.getByText('12 items')).toBeInTheDocument();
    });

    it('should use the singular for one item', () => {
      const stats = createStats({ equipmentCount: 1 });
      render(<MobileLoadoutHeader {...defaultProps} stats={stats} />);
      expect(screen.getByText('1 item')).toBeInTheDocument();
    });

    it('should show unassigned count if greater than zero', () => {
      const stats = createStats({ unassignedCount: 5 });
      render(<MobileLoadoutHeader {...defaultProps} stats={stats} />);
      expect(screen.getByText('5 unassigned')).toBeInTheDocument();
      // The error icon goes with the red text, so colour is not the only cue.
      expect(
        screen
          .getByTestId('mobile-loadout-unassigned')
          .querySelector('svg[aria-hidden="true"]'),
      ).not.toBeNull();
    });
  });

  describe('Toggle Behavior', () => {
    it('should call onToggle when clicked', async () => {
      const user = userEvent.setup();
      render(<MobileLoadoutHeader {...defaultProps} />);

      const header = screen.getByRole('button');
      await user.click(header);

      expect(defaultProps.onToggle).toHaveBeenCalled();
    });

    it('should show expand indicator', () => {
      const { container } = render(
        <MobileLoadoutHeader {...defaultProps} isExpanded={false} />,
      );
      expect(
        container.querySelector('[data-icon-name="chevron-up"]'),
      ).toBeInTheDocument();
    });

    it('should rotate indicator when expanded', () => {
      const { container } = render(
        <MobileLoadoutHeader {...defaultProps} isExpanded={true} />,
      );
      const indicator = container.querySelector('.rotate-180');
      expect(indicator).toBeInTheDocument();
    });
  });

  describe('Formatting', () => {
    it('should format large battle values with commas', () => {
      const stats = createStats({ battleValue: 12345 });
      render(<MobileLoadoutHeader {...defaultProps} stats={stats} />);
      expect(screen.getByText('12,345')).toBeInTheDocument();
    });

    it('should handle zero equipment count', () => {
      const stats = createStats({ equipmentCount: 0 });
      render(<MobileLoadoutHeader {...defaultProps} stats={stats} />);
      expect(screen.getByText('0 items')).toBeInTheDocument();
    });

    it('agrees on 0.01 t weight status and display without -0.0', () => {
      const { rerender } = render(
        <MobileLoadoutHeader
          {...defaultProps}
          stats={createStats({ weightUsed: 75.004, weightMax: 75 })}
        />,
      );
      expect(screen.getByText('75.0')).not.toHaveClass('text-red-400');

      rerender(
        <MobileLoadoutHeader
          {...defaultProps}
          stats={createStats({ weightUsed: 75.01, weightMax: 75 })}
        />,
      );
      expect(screen.getByText('75.01')).toHaveClass('text-red-400');

      rerender(
        <MobileLoadoutHeader
          {...defaultProps}
          stats={createStats({ weightUsed: -0.001, weightMax: 75 })}
        />,
      );
      expect(screen.getByText('0.0')).toBeInTheDocument();
      expect(screen.queryByText('-0.0')).not.toBeInTheDocument();
    });
  });
});
