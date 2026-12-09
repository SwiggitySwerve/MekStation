import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';

import type { BattleView3DSceneProps } from '../BattleView3D.types';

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

  it('is a labelled region that points screen-reader users to the 2.5D board', async () => {
    renderView();
    await screen.findByTestId('scene-stub');
    const region = screen.getByRole('region');
    expect(region).toBe(screen.getByTestId('battle-view-3d'));
    expect(region).toHaveAccessibleName(
      expect.stringContaining('turn off 3D View for the accessible 2.5D board'),
    );
  });

  it('hands focus back to the host when it unmounts with focus inside', async () => {
    const view = renderView();
    await screen.findByTestId('scene-stub');
    screen.getByRole('button', { name: 'Rotate 3D Camera Left' }).focus();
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

    fireEvent.click(
      screen.getByRole('button', { name: 'Rotate 3D Camera Right' }),
    );
    expect(host).toHaveAttribute('data-heading-step', '1');
    expect(screen.getByTestId('battle-view-3d-heading')).toHaveTextContent(
      'View 60 deg',
    );

    fireEvent.keyDown(host, { key: 'q' });
    fireEvent.keyDown(host, { key: 'Q' });
    expect(host).toHaveAttribute('data-heading-step', '5');
    expect(sceneProps.current?.headingStep).toBe(5);

    fireEvent.keyDown(host, { key: 'e' });
    expect(host).toHaveAttribute('data-heading-step', '0');
  });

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
