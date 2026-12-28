import * as H from './addInteractiveCombatCoreUI.smoke.test-helpers';

const { fireEvent, openUnitSheet, renderLayout, screen } = H;

describe('12.4 Narrow viewport keeps the record sheet in a panel', () => {
  /**
   * jsdom's default matchMedia mock (defined in jest.setup.js)
   * answers `matches: false` for every query — i.e., desktop. We
   * can't redefine the property (not configurable), so instead we
   * re-wire the existing jest.fn() implementation for this block
   * and restore it afterward. That keeps the global mock in place
   * for the rest of the suite.
   */
  const mmFn = window.matchMedia as jest.Mock;
  const originalImpl = mmFn.getMockImplementation();
  const originalInnerWidth = window.innerWidth;

  beforeEach(() => {
    mmFn.mockImplementation((query: string) => ({
      matches: /max-width:\s*1023/.test(query),
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }));
    // innerWidth is read on initial state (SSR-safe fallback path);
    // push it below the breakpoint so the first render is narrow.
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: 800,
    });
  });

  afterEach(() => {
    if (originalImpl) {
      mmFn.mockImplementation(originalImpl);
    } else {
      mmFn.mockReset();
    }
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: originalInnerWidth,
    });
  });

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
