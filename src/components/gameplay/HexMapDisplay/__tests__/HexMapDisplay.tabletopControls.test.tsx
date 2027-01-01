/**
 * The view group offers Tabletop first, keeps the legacy projection toggle
 * on its old paths, rotates the Tabletop camera like the isometric one, and
 * names the WebGL view an Orbit inspection with a way back to Tabletop.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { MapProjectionMode } from '@/types/gameplay';

import { hexagonOf } from '@/utils/gameplay/boardShape';

import type { MapInteractionState } from '../useMapInteraction';

import { HexMapDisplay } from '../HexMapDisplay';
import { OverriddenBoardControls } from '../HexMapDisplay.view3dControls';

type MockTouch = Pick<Touch, 'clientX' | 'clientY'>;

function touch(clientX: number, clientY: number): MockTouch {
  return { clientX, clientY };
}

function renderMap(projectionMode: MapProjectionMode = 'topDown'): {
  readonly getInteraction: () => MapInteractionState;
} {
  let interaction: MapInteractionState | null = null;
  render(
    <HexMapDisplay
      size={hexagonOf(2)}
      tokens={[]}
      selectedHex={null}
      projectionMode={projectionMode}
      view3dToggle={{ pressed: false, onToggle: jest.fn() }}
      onInteractionReady={(next) => {
        interaction = next;
      }}
    />,
  );
  return {
    getInteraction: () => {
      if (!interaction) throw new Error('interaction not ready');
      return interaction;
    },
  };
}

describe('Map view group', () => {
  it('offers a labelled Tabletop view first and switches to it', () => {
    const { getInteraction } = renderMap('topDown');
    const view = screen.getByRole('group', { name: 'View' });
    const buttons = within(view).getAllByRole('button');
    const tabletop = screen.getByTestId('projection-tabletop');
    expect(buttons[0]).toBe(tabletop);
    expect(tabletop).toHaveTextContent('Tabletop');
    expect(tabletop).toHaveAccessibleName('Tabletop');
    // The name is visible from lg up; phones keep it for assistive tech
    // only, so the fixed camera turns fit beside the scroll strip.
    const name = within(tabletop).getByText('Tabletop');
    expect(name.className).toMatch(/(^|\s)sr-only(\s|$)/);
    expect(name.className).toMatch(/(^|\s)lg:not-sr-only(\s|$)/);
    expect(tabletop).toHaveAttribute('aria-pressed', 'false');
    expect(tabletop).toHaveAttribute('data-control-tone', 'idle');

    fireEvent.click(tabletop);
    expect(getInteraction().projectionMode).toBe('tabletop');
    expect(tabletop).toHaveAttribute('aria-pressed', 'true');
    expect(tabletop).toHaveAttribute('data-control-tone', 'view-active');
  });

  it('keeps the legacy projection toggle paths', () => {
    const { getInteraction } = renderMap('tabletop');
    const toggle = screen.getByTestId('projection-toggle');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(toggle).toHaveAttribute(
      'data-map-projection-target-mode',
      'topDown',
    );
    expect(toggle).toHaveAccessibleName(
      expect.stringMatching(
        /^Switch to top-down view; current tabletop 3D; target top-down;/,
      ),
    );

    fireEvent.click(toggle);
    expect(getInteraction().projectionMode).toBe('topDown');
    fireEvent.click(toggle);
    expect(getInteraction().projectionMode).toBe('isometric2d');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(toggle);
    expect(getInteraction().projectionMode).toBe('topDown');
  });

  it('rotates the Tabletop camera with buttons, Q/E and a touch twist', () => {
    const { getInteraction } = renderMap('tabletop');
    const camera = screen.getByRole('group', { name: 'Camera' });
    const heading = within(camera).getByTestId('isometric-rotation-heading');
    expect(heading).toHaveTextContent('View 0 deg');
    expect(heading).toHaveAccessibleName('Tabletop camera heading 0 degrees');
    expect(within(camera).getByTestId('tabletop-compass')).toBeInTheDocument();

    const right = within(camera).getByTestId('projection-rotate-right');
    expect(right).toHaveAccessibleName(
      expect.stringMatching(/^Rotate tabletop camera right; /),
    );
    fireEvent.click(right);
    expect(getInteraction().isometricRotationStep).toBe(1);
    expect(heading).toHaveTextContent('View 60 deg');

    const grid = screen.getByTestId('hex-grid');
    fireEvent.keyDown(grid, { key: 'e' });
    expect(getInteraction().isometricRotationStep).toBe(2);
    fireEvent.keyDown(grid, { key: 'Q' });
    fireEvent.keyDown(grid, { key: 'q' });
    expect(getInteraction().isometricRotationStep).toBe(0);
    fireEvent.click(within(camera).getByTestId('projection-rotate-left'));
    expect(getInteraction().isometricRotationStep).toBe(5);

    fireEvent.touchStart(grid, {
      touches: [touch(100, 100), touch(200, 100)],
    });
    fireEvent.touchMove(grid, {
      touches: [touch(100, 100), touch(150, 187)],
    });
    fireEvent.touchEnd(grid);
    expect(getInteraction().isometricRotationStep).toBe(0);
  });

  it('leaves the top-down camera unrotated by Q/E', () => {
    const { getInteraction } = renderMap('topDown');
    fireEvent.keyDown(screen.getByTestId('hex-grid'), { key: 'e' });
    expect(getInteraction().isometricRotationStep).toBe(0);
    expect(screen.queryByTestId('isometric-rotation-heading')).toBeNull();
  });

  it('names the WebGL view an Orbit inspection', () => {
    renderMap('tabletop');
    const orbit = screen.getByTestId('battle-view-3d-toggle');
    expect(orbit).toHaveAccessibleName('Orbit 3D inspection');
    expect(orbit).toHaveAttribute(
      'title',
      'Orbit with a free camera and movement routes',
    );
    expect(screen.getByTestId('battle-view-3d-toggle-label')).toHaveTextContent(
      'Orbit',
    );
  });
});

describe('Orbit inspection controls', () => {
  it('describes movement, identifies where to find attack overlays and returns to Tabletop', () => {
    const onToggle = jest.fn();
    const onReturnToTabletop = jest.fn();
    render(
      <OverriddenBoardControls
        view3dToggle={{ pressed: true, onToggle }}
        onReturnToTabletop={onReturnToTabletop}
      />,
    );
    expect(screen.getByTestId('battle-view-3d-overlay-hint')).toHaveTextContent(
      /Orbit shows movement.*Tabletop adds attack overlays/i,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back to Tabletop' }));
    expect(onReturnToTabletop).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('returns from Orbit to Tabletop through the map', () => {
    const onToggle = jest.fn();
    let interaction: MapInteractionState | undefined;
    render(
      <HexMapDisplay
        size={hexagonOf(2)}
        tokens={[]}
        selectedHex={null}
        projectionMode="topDown"
        view3dToggle={{ pressed: true, onToggle }}
        boardOverride={() => <div data-testid="board-override" />}
        onInteractionReady={(next) => {
          interaction = next;
        }}
      />,
    );
    fireEvent.click(screen.getByTestId('orbit-return-tabletop'));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(interaction?.projectionMode).toBe('tabletop');
  });
});
