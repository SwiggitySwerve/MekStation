import * as H from './addInteractiveCombatCoreUI.smoke.test-helpers';

const { fireEvent, renderLayout, screen, registerNarrowViewport } = H;

describe('12.4 Narrow viewport collapses record sheet into drawer', () => {
  registerNarrowViewport();

  it('hides the split-view record sheet panel and exposes a drawer toggle', () => {
    renderLayout({ selectedUnitId: 'unit-player-1' });

    // Split-view panel and resize handle are absent below `lg:`.
    expect(screen.queryByTestId('record-sheet-panel')).not.toBeInTheDocument();
    expect(screen.queryByTestId('resize-handle')).not.toBeInTheDocument();

    // Drawer is not yet open — overlay should NOT be mounted.
    expect(screen.queryByTestId('record-sheet-drawer')).not.toBeInTheDocument();

    const toggle = screen.getByTestId('record-sheet-drawer-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);

    const drawer = screen.getByTestId('record-sheet-drawer');
    expect(drawer).toBeInTheDocument();
    expect(screen.getByTestId('record-sheet-drawer-toggle')).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    // The drawer renders the same record-sheet body, keyed to the
    // same selection — confirm by looking for the unit-name header
    // inside the drawer element.
    expect(drawer).toHaveTextContent(/Atlas/i);

    // Closing via the drawer's own close button hides it again.
    fireEvent.click(screen.getByTestId('record-sheet-drawer-close'));
    expect(screen.queryByTestId('record-sheet-drawer')).not.toBeInTheDocument();
  });
});
