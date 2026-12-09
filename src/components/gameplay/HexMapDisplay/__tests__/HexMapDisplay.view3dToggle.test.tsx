import { fireEvent, render, screen } from '@testing-library/react';

import { HexMapDisplay } from '../HexMapDisplay';

describe('HexMapDisplay 3D View toggle and board override', () => {
  it('shows no 3D View toggle unless the host opts in', () => {
    render(<HexMapDisplay radius={2} tokens={[]} selectedHex={null} />);
    expect(screen.queryByTestId('battle-view-3d-toggle')).toBeNull();
    expect(screen.getByTestId('hex-grid')).not.toHaveStyle({
      visibility: 'hidden',
    });
  });

  it('renders a Title Case "3D View" toggle wired to the host', () => {
    const onToggle = jest.fn();
    const { rerender } = render(
      <HexMapDisplay
        radius={2}
        tokens={[]}
        selectedHex={null}
        view3dToggle={{ pressed: false, onToggle }}
      />,
    );
    const toggle = screen.getByRole('button', { name: '3D View' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(
      <HexMapDisplay
        radius={2}
        tokens={[]}
        selectedHex={null}
        view3dToggle={{ pressed: true, onToggle }}
      />,
    );
    expect(screen.getByRole('button', { name: '3D View' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('hides the SVG board behind an override but keeps it mounted and keeps the controls', () => {
    render(
      <HexMapDisplay
        radius={2}
        tokens={[]}
        selectedHex={null}
        view3dToggle={{ pressed: true, onToggle: jest.fn() }}
        boardOverride={<div data-testid="board-override" />}
      />,
    );
    expect(screen.getByTestId('board-override')).toBeInTheDocument();
    const svg = screen.getByTestId('hex-grid');
    expect(svg).toHaveStyle({ visibility: 'hidden' });
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('zoom-controls')).toBeInTheDocument();
  });
});
