import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import { Facing, MovementType } from '@/types/gameplay';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';
import { getFacingName } from '@/utils/gameplay/unitPosition';

import type { IWaypointRouteTotal } from '../../overlays/waypointBadge';
import type { BattleView3DSceneProps } from '../BattleView3D.types';

import { BoardDirectionsProvider } from '../../HexMapDisplay/BoardDirections';
import { waypointRouteTotalLabel } from '../../overlays/waypointBadge';
import { BattleView3D } from '../BattleView3D';

const sceneProps: { current: BattleView3DSceneProps | null } = {
  current: null,
};

// The real scene needs WebGL; this stand-in records the props the wrapper
// passes and lets the test drive the scene's callbacks.
jest.mock('../BattleView3D.scene', () => ({
  __esModule: true,
  default: function SceneStub(props: BattleView3DSceneProps) {
    sceneProps.current = props;
    return <div data-testid="scene-stub" />;
  },
}));

function renderView(
  overrides: Partial<React.ComponentProps<typeof BattleView3D>> = {},
) {
  const handlers = {
    onHexClick: jest.fn(),
    onHexHover: jest.fn(),
    onTokenClick: jest.fn(),
    onTokenDoubleClick: jest.fn(),
    onContextLost: jest.fn(),
    onUnmountWithFocus: jest.fn(),
  };
  const { unmount } = render(
    <BattleView3D
      radius={3}
      hexTerrain={[]}
      tokens={[]}
      {...handlers}
      {...overrides}
    />,
  );
  return { ...handlers, unmount };
}

beforeEach(() => {
  sceneProps.current = null;
  act(() => {
    useTacticalSettingsStore.getState().resetToDefaults();
  });
});

describe('BattleView3D', () => {
  it('passes the board view-model and the SVG board handlers straight to the scene', async () => {
    const handlers = renderView();
    await screen.findByTestId('scene-stub');
    const props = sceneProps.current;
    expect(props?.radius).toBe(3);
    expect(props?.onHexClick).toBe(handlers.onHexClick);
    expect(props?.onHexHover).toBe(handlers.onHexHover);
    expect(props?.onTokenClick).toBe(handlers.onTokenClick);
    expect(props?.onTokenDoubleClick).toBe(handlers.onTokenDoubleClick);
    expect(props?.onContextLost).toBe(handlers.onContextLost);
  });

  it('passes the board projection target set to the scene', async () => {
    const validTargetUnitIds = new Set(['enemy-1']);
    renderView({ validTargetUnitIds });
    await screen.findByTestId('scene-stub');
    expect(sceneProps.current?.validTargetUnitIds).toBe(validTargetUnitIds);
  });

  it('passes movement routes and bands to the scene unchanged', async () => {
    const traces = [
      { id: 'u', friendly: true, path: [], jumping: false, draft: true },
    ];
    const movementBands = [
      { hex: { q: 0, r: 0 }, mode: 'walk' as const, evasion: 0, edges: [] },
    ];
    renderView({ traces, movementBands });
    await screen.findByTestId('scene-stub');
    expect(sceneProps.current?.traces).toBe(traces);
    expect(sceneProps.current?.movementBands).toBe(movementBands);
  });

  it('announces the drafted route and facing without a permanent visible hint', async () => {
    const routeTotal: IWaypointRouteTotal = {
      mode: MovementType.Run,
      mp: 5,
      facing: Facing.Southeast,
    };
    renderView({ routeTotal });
    await screen.findByTestId('scene-stub');
    const status = screen.getByTestId('battle-view-3d-route-total');
    expect(screen.getByRole('status', { name: 'Route total' })).toBe(status);
    expect(status).toHaveClass('sr-only');
    expect(status).toHaveTextContent(
      `${waypointRouteTotalLabel(routeTotal)}, facing ${getFacingName(Facing.Southeast)}`,
    );
    expect(status).toHaveTextContent('Run total 5 MP, facing Southeast');
  });

  it('shows no route status without a drafted route total', async () => {
    renderView();
    await screen.findByTestId('scene-stub');
    expect(screen.queryByTestId('battle-view-3d-route-total')).toBeNull();
    expect(screen.getAllByRole('status')).toEqual([
      screen.getByTestId('battle-view-3d-heading'),
    ]);
  });

  it('is a labelled map that tells how its keys work, as the Tabletop does', async () => {
    const cursor = {
      help: (step: number) => `Arrow keys explore hexes from ${step}.`,
      press: jest.fn(() => true),
      reset: jest.fn(),
    };
    renderView({ cursor });
    await screen.findByTestId('scene-stub');
    const region = screen.getByRole('region');
    expect(region).toBe(screen.getByTestId('battle-view-3d'));
    expect(region).toHaveAccessibleName(
      '3D battle map, camera heading 0 degrees',
    );
    expect(region).toHaveAttribute('aria-roledescription', '3D battle map');
    expect(region).toHaveAttribute(
      'aria-description',
      'Arrow keys explore hexes from 0.',
    );
  });

  it('hands the keys to the cursor in its own heading, and keeps Q and E', async () => {
    const cursor = {
      help: () => '',
      press: jest.fn<boolean, [unknown, { readonly step: number }]>(() => true),
      reset: jest.fn(),
    };
    renderView({ cursor });
    await screen.findByTestId('scene-stub');
    const region = screen.getByRole('region');
    fireEvent.keyDown(region, { key: 'e' });
    expect(cursor.press).not.toHaveBeenCalled();
    fireEvent.keyDown(region, { key: 'ArrowUp' });
    expect(cursor.press).toHaveBeenCalledTimes(1);
    expect(cursor.press.mock.calls[0][1].step).toBe(1);
    // The pointer takes over, and so does a control outside the map. The orders
    // menu goes back to the cursor.
    fireEvent.pointerDown(region);
    expect(cursor.reset).toHaveBeenCalledTimes(1);
    const menu = document.createElement('div');
    menu.dataset.mapMenu = '';
    fireEvent.blur(region, { relatedTarget: menu });
    expect(cursor.reset).toHaveBeenCalledTimes(1);
    fireEvent.blur(region, { relatedTarget: document.body });
    expect(cursor.reset).toHaveBeenCalledTimes(2);
  });

  it('names its camera controls after Orbit', async () => {
    renderView();
    await screen.findByTestId('scene-stub');
    expect(
      screen.getByRole('button', { name: 'Rotate Orbit Camera Left' }),
    ).toHaveAttribute('title', 'Rotate Orbit Camera Left (Q)');
    expect(
      screen.getByRole('button', { name: 'Rotate Orbit Camera Right' }),
    ).toHaveAttribute('title', 'Rotate Orbit Camera Right (E)');
    for (const direction of ['left', 'right']) {
      expect(
        screen
          .getByTestId(`battle-view-3d-rotate-${direction}`)
          .querySelector(`[data-icon-name="turn-map-${direction}"]`),
      ).toBeVisible();
    }
  });

  it('hands focus back to the host when it unmounts with focus inside', async () => {
    const view = renderView();
    await screen.findByTestId('scene-stub');
    screen.getByRole('button', { name: 'Rotate Orbit Camera Left' }).focus();
    view.unmount();
    expect(view.onUnmountWithFocus).toHaveBeenCalledTimes(1);
  });

  it('leaves focus alone when it unmounts without focus inside', async () => {
    const view = renderView();
    await screen.findByTestId('scene-stub');
    view.unmount();
    expect(view.onUnmountWithFocus).not.toHaveBeenCalled();
  });

  it('exposes a rendered-frame signal on the host without re-rendering', async () => {
    renderView();
    await screen.findByTestId('scene-stub');
    const host = screen.getByTestId('battle-view-3d');
    expect(host).toHaveAttribute('data-frame-rendered', 'false');
    act(() => sceneProps.current?.onFrame(1));
    expect(host).toHaveAttribute('data-frame-rendered', 'true');
    expect(host).toHaveAttribute('data-frame-count', '1');
  });

  it('snaps the camera heading with the buttons and with Q / E', async () => {
    renderView();
    await screen.findByTestId('scene-stub');
    const host = screen.getByTestId('battle-view-3d');
    expect(sceneProps.current?.headingStep).toBe(0);
    const heading = screen.getByTestId('battle-view-3d-heading');
    expect(heading).toHaveClass('sr-only');
    expect(screen.getByRole('status', { name: 'Camera heading' })).toBe(
      heading,
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Rotate Orbit Camera Right' }),
    );
    expect(host).toHaveAttribute('data-heading-step', '1');
    expect(heading).toHaveTextContent('View 60 deg');

    fireEvent.keyDown(host, { key: 'q' });
    fireEvent.keyDown(host, { key: 'Q' });
    expect(host).toHaveAttribute('data-heading-step', '5');
    expect(sceneProps.current?.headingStep).toBe(5);

    fireEvent.keyDown(host, { key: 'e' });
    expect(host).toHaveAttribute('data-heading-step', '0');
  });

  it('leaves a modified Q or E to the browser', async () => {
    renderView();
    const host = screen.getByTestId('battle-view-3d');
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) {
      expect(fireEvent.keyDown(host, { key: 'e', [modifier]: true })).toBe(
        true,
      );
    }
    expect(host).toHaveAttribute('data-heading-step', '0');
  });

  it('keeps the camera buttons top right, clear of the map tools tray and inset by the unit tray', async () => {
    renderView();
    await screen.findByTestId('scene-stub');
    const host = screen.getByTestId('battle-view-3d');
    const classes = screen
      .getByTestId('battle-view-3d-heading-controls')
      .className.split(/\s+/);
    // The map tools corner (navigation, battle log and layout) owns the
    // map's top-left corner and the
    // camera toolbar its bottom right.
    expect(classes).toEqual(
      expect.arrayContaining([
        'absolute',
        'z-10',
        'top-2',
        'right-2',
        'lg:top-4',
        'lg:right-4',
      ]),
    );
    expect(classes.filter((name) => /(^|:)(left|bottom)-/.test(name))).toEqual(
      [],
    );

    // Both directions step the heading from the buttons themselves.
    const left = screen.getByRole('button', {
      name: 'Rotate Orbit Camera Left',
    });
    const right = screen.getByRole('button', {
      name: 'Rotate Orbit Camera Right',
    });
    fireEvent.click(right);
    expect(host).toHaveAttribute('data-heading-step', '1');
    fireEvent.click(left);
    expect(host).toHaveAttribute('data-heading-step', '0');
    fireEvent.click(left);
    expect(host).toHaveAttribute('data-heading-step', '5');
    for (const button of [left, right]) {
      expect(button.className.split(/\s+/)).toEqual(
        expect.arrayContaining(['min-h-[44px]', 'min-w-[44px]']),
      );
    }
  });

  it.each([
    ['a hexagon', { radius: 17, halfWidth: undefined }, 0],
    ['a long map', RECTANGLE_SIZES.long, 1],
    ['a wide map', RECTANGLE_SIZES.wide, 5.5],
  ] as const)(
    'opens %s as the Tabletop does and counts its turns from there',
    async (_, size, step) => {
      render(
        <BoardDirectionsProvider size={size}>
          <BattleView3D
            radius={3}
            hexTerrain={[]}
            tokens={[]}
            onContextLost={jest.fn()}
          />
        </BoardDirectionsProvider>,
      );
      await screen.findByTestId('scene-stub');
      const heading = screen.getByTestId('battle-view-3d-heading');
      expect(sceneProps.current?.headingStep).toBe(step);
      expect(heading).toHaveTextContent('View 0 deg');
      fireEvent.click(screen.getByTestId('battle-view-3d-rotate-left'));
      expect(sceneProps.current?.headingStep).toBe((step + 5) % 6);
      expect(heading).toHaveTextContent('View 300 deg');
    },
  );

  it('accepts a heading snapped by an orbit drag', async () => {
    renderView();
    await screen.findByTestId('scene-stub');
    act(() => sceneProps.current?.onHeadingChange(4));
    expect(screen.getByTestId('battle-view-3d')).toHaveAttribute(
      'data-heading-step',
      '4',
    );
  });

  it('passes reduced motion from the tactical setting', async () => {
    act(() => {
      useTacticalSettingsStore.getState().setReducedMotion(true);
    });
    renderView();
    await screen.findByTestId('scene-stub');
    expect(sceneProps.current?.reducedMotion).toBe(true);
    expect(screen.getByTestId('battle-view-3d')).toHaveAttribute(
      'data-reduced-motion',
      'true',
    );
  });
});
