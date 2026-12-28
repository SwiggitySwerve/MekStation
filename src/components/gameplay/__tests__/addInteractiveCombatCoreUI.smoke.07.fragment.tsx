import * as H from './addInteractiveCombatCoreUI.smoke.test-helpers';

const { openUnitSheet, renderLayout, screen } = H;

describe('6.2 Heat bar tick marks at canonical thresholds', () => {
  it('renders a tick and label for each of the 8/13/17/24 breakpoints', () => {
    renderLayout({ selectedUnitId: 'unit-player-1' });
    openUnitSheet();
    for (const threshold of [8, 13, 17, 24]) {
      expect(screen.getByTestId(`heat-tick-${threshold}`)).toBeInTheDocument();
      const label = screen.getByTestId(`heat-tick-label-${threshold}`);
      expect(label).toBeInTheDocument();
      expect(label).toHaveAttribute('data-threshold', String(threshold));
    }
  });
});
