import { fireEvent, render, screen } from '@testing-library/react';

import { hexagonOf } from '@/utils/gameplay/boardShape';

import { HexMapDisplay } from '../HexMapDisplay';

describe('HexMapDisplay Orbit toggle and board override', () => {
  it('shows no Orbit toggle unless the host opts in', () => {
    render(
      <HexMapDisplay size={hexagonOf(2)} tokens={[]} selectedHex={null} />,
    );
    expect(screen.queryByTestId('battle-view-3d-toggle')).toBeNull();
    expect(screen.getByTestId('hex-grid')).not.toHaveStyle({
      visibility: 'hidden',
    });
  });

  it('renders a Title Case "Orbit" inspection toggle wired to the host', () => {
    const onToggle = jest.fn();
    const { rerender } = render(
      <HexMapDisplay
        size={hexagonOf(2)}
        tokens={[]}
        selectedHex={null}
        view3dToggle={{ pressed: false, onToggle }}
      />,
    );
    const toggle = screen.getByRole('button', { name: 'Orbit 3D inspection' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(
      <HexMapDisplay
        size={hexagonOf(2)}
        tokens={[]}
        selectedHex={null}
        view3dToggle={{ pressed: true, onToggle }}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Orbit 3D inspection' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('hides the SVG board behind an override but keeps it mounted', () => {
    const boardOverride = jest.fn(() => <div data-testid="board-override" />);
    render(
      <HexMapDisplay
        size={hexagonOf(2)}
        tokens={[]}
        selectedHex={null}
        view3dToggle={{ pressed: true, onToggle: jest.fn() }}
        boardOverride={boardOverride}
      />,
    );
    expect(screen.getByTestId('board-override')).toBeInTheDocument();
    // No combat projection here, so the override gets no target set and
    // each token's own flag applies, as on the SVG board.
    expect(boardOverride).toHaveBeenCalledWith(
      expect.objectContaining({ validTargetUnitIds: undefined }),
    );
    const svg = screen.getByTestId('hex-grid');
    expect(svg).toHaveStyle({ visibility: 'hidden' });
    expect(svg).toHaveAttribute('aria-hidden', 'true');
  });

  it('keeps only the Orbit toggle, a hint and a return while the board is overridden', () => {
    render(
      <HexMapDisplay
        size={hexagonOf(2)}
        tokens={[]}
        selectedHex={null}
        view3dToggle={{ pressed: true, onToggle: jest.fn() }}
        boardOverride={() => <div data-testid="board-override" />}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Orbit 3D inspection' }),
    ).toBeVisible();
    expect(screen.getByTestId('battle-view-3d-overlay-hint')).toHaveTextContent(
      'Orbit shows every order and mark. Tabletop adds terrain layers.',
    );
    for (const testId of [
      'zoom-in-btn',
      'zoom-out-btn',
      'reset-view-btn',
      'projection-toggle',
      'overlay-toggle-movement',
      'overlay-toggle-elevation',
      'overlay-toggle-cover',
      'overlay-toggle-arcs',
      'overlay-toggle-los',
    ]) {
      expect(screen.queryByTestId(testId)).toBeNull();
    }
  });

  it('pauses the hidden SVG board animations and resumes them on return', () => {
    const proto = SVGSVGElement.prototype as unknown as {
      pauseAnimations?: () => void;
      unpauseAnimations?: () => void;
    };
    const pause = jest.fn();
    const unpause = jest.fn();
    proto.pauseAnimations = pause;
    proto.unpauseAnimations = unpause;
    try {
      const props = {
        size: hexagonOf(2),
        tokens: [],
        selectedHex: null,
        view3dToggle: { pressed: true, onToggle: jest.fn() },
      };
      const { rerender } = render(
        <HexMapDisplay {...props} boardOverride={() => <div />} />,
      );
      expect(pause).toHaveBeenCalledTimes(1);
      rerender(<HexMapDisplay {...props} />);
      expect(unpause).toHaveBeenCalled();
      expect(screen.getByTestId('zoom-in-btn')).toBeInTheDocument();
    } finally {
      delete proto.pauseAnimations;
      delete proto.unpauseAnimations;
    }
  });
});
