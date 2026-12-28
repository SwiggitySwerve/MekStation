import * as H from './addInteractiveCombatCoreUI.smoke.test-helpers';

const {
  fireEvent,
  openUnitSheet,
  renderLayout,
  screen,
  registerNarrowViewport,
} = H;

describe('12.4 Narrow viewport keeps the record sheet in a panel', () => {
  registerNarrowViewport();

  it('opens the sheet of a unit over the map and closes it again', () => {
    renderLayout({ selectedUnitId: 'unit-player-1' });

    const panel = screen.getByTestId('compact-panel');
    expect(panel).not.toHaveAttribute('data-battle-panel', 'unit');
    expect(panel).not.toHaveTextContent(/Center Torso|CT/);

    openUnitSheet();
    expect(panel).toHaveTextContent(/Atlas/i);

    fireEvent.click(screen.getByTestId('compact-panel-close'));
    expect(panel).not.toHaveAttribute('data-battle-panel', 'unit');
  });
});
