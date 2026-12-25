import { fireEvent, render, screen } from '@testing-library/react';

import type { IUnitToken } from '@/types/gameplay';

import { Facing, GameSide, TerrainType, TokenUnitType } from '@/types/gameplay';

import type { MapInteractionState } from '../useMapInteraction';

import { HexMapDisplay } from '../HexMapDisplay';
import { isometricRotationStepForTouchGesture } from '../mapTouchGestures';
import { stubMapViewport } from './mapViewport.test-helpers';

type MockTouch = Pick<Touch, 'clientX' | 'clientY'>;

function touch(clientX: number, clientY: number): MockTouch {
  return { clientX, clientY };
}

function makeToken(overrides: Partial<IUnitToken>): IUnitToken {
  return {
    unitId: 'unit',
    name: 'Unit',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'UNT',
    unitType: TokenUnitType.Mech,
    ...overrides,
  } as IUnitToken;
}

// jsdom lays nothing out; give the map viewport a 400x400 box so the
// gesture preview can compute the on-screen transform it draws.
function layOutGrid(): HTMLElement {
  stubMapViewport(400, 400);
  return screen.getByTestId('hex-grid');
}

// What the user sees mid-gesture: the board layer's CSS transform.
function boardTransform(): string {
  return screen.getByTestId('map-camera-layer').style.transform;
}

function renderCameraMap(): {
  readonly getInteraction: () => MapInteractionState;
} {
  let interaction: MapInteractionState | null = null;

  render(
    <HexMapDisplay
      mapId="camera-interaction-map"
      radius={2}
      tokens={[]}
      selectedHex={null}
      projectionMode="isometric2d"
      onInteractionReady={(nextInteraction) => {
        interaction = nextInteraction;
      }}
    />,
  );

  return {
    getInteraction: () => {
      if (!interaction) {
        throw new Error('Expected HexMapDisplay interaction state');
      }
      return interaction;
    },
  };
}

/** How far the board has moved in the 400x400 viewport at zoom 1, in px. */
function movedOnScreen({ pan, transformedViewBox }: MapInteractionState): {
  readonly x: number;
  readonly y: number;
} {
  const [, , width, height] = transformedViewBox.split(' ').map(Number);
  const scale = Math.min(400 / width, 400 / height);
  const px = (units: number) => Number((units * scale).toFixed(6));
  return { x: px(pan.x), y: px(pan.y) };
}

describe('HexMapDisplay camera interactions', () => {
  it('stops a cancelled pan and allows a fresh touch gesture', () => {
    const { getInteraction } = renderCameraMap();
    const grid = layOutGrid();

    fireEvent.touchStart(grid, { touches: [touch(80, 90)] });
    fireEvent.touchMove(grid, { touches: [touch(104, 118)] });
    // The board follows the finger before the gesture ends.
    expect(boardTransform()).toMatch(/^translate\(/);

    fireEvent.touchCancel(grid);
    const panBeforeCancel = getInteraction().pan;
    // The board stays where the finger dragged it: 24 px right, 28 px down.
    expect(movedOnScreen(getInteraction())).toEqual({ x: 24, y: 28 });
    expect(boardTransform()).toBe('');

    fireEvent.touchMove(grid, { touches: [touch(140, 150)] });
    expect(boardTransform()).toBe('');
    expect(getInteraction().pan).toEqual(panBeforeCancel);

    fireEvent.touchStart(grid, { touches: [touch(100, 100)] });
    fireEvent.touchMove(grid, { touches: [touch(110, 115)] });
    fireEvent.touchEnd(grid);
    expect(movedOnScreen(getInteraction())).toEqual({ x: 34, y: 43 });
  });

  it('clears a cancelled pinch and rotation before the next gesture', () => {
    const { getInteraction } = renderCameraMap();
    const grid = layOutGrid();

    fireEvent.touchStart(grid, {
      touches: [touch(100, 100), touch(200, 100)],
    });
    fireEvent.touchCancel(grid);
    fireEvent.touchMove(grid, {
      touches: [touch(100, 100), touch(100, 300)],
    });
    expect(getInteraction().zoom).toBe(1);
    expect(getInteraction().isometricRotationStep).toBe(0);

    fireEvent.touchStart(grid, {
      touches: [touch(100, 100), touch(200, 100)],
    });
    fireEvent.touchMove(grid, {
      touches: [touch(100, 100), touch(250, 100)],
    });
    // Mid-pinch the board is drawn 1.5x; the camera lands on release.
    expect(boardTransform()).toMatch(/scale\(1\.5\)$/);
    fireEvent.touchEnd(grid);
    expect(getInteraction().zoom).toBeCloseTo(1.5);
    expect(boardTransform()).toBe('');
  });

  it('rounds touch twist deltas symmetrically to isometric camera headings', () => {
    expect(isometricRotationStepForTouchGesture(0, 0, 90)).toBe(2);
    expect(isometricRotationStepForTouchGesture(0, 0, -90)).toBe(4);
  });

  it('keeps pointer pan, touch pan, pinch zoom, and touch rotation on the shared isometric camera surface', () => {
    const { getInteraction } = renderCameraMap();
    const grid = screen.getByTestId('hex-grid');
    const projectionLayer = screen.getByTestId('map-projection-layer');

    expect(grid).toHaveAttribute(
      'data-isometric-pointer-camera-source',
      'shared-tactical-map-projection',
    );
    expect(grid).toHaveAttribute(
      'data-isometric-pointer-camera-channel',
      'isometric-camera',
    );
    expect(grid).toHaveAttribute(
      'data-isometric-pointer-camera-rules-surface',
      'presentation',
    );
    expect(grid).toHaveAttribute(
      'data-isometric-pointer-camera-controls',
      'mouse-pan|touch-pan|pinch-zoom|touch-rotate|touch-rotate-buttons',
    );

    fireEvent.mouseDown(grid, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(grid, { buttons: 1, clientX: 138, clientY: 126 });
    fireEvent.mouseUp(grid);

    expect(getInteraction().pan).toEqual({ x: 38, y: 26 });

    fireEvent.touchStart(grid, { touches: [touch(80, 90)] });
    fireEvent.touchMove(grid, { touches: [touch(104, 118)] });
    fireEvent.touchEnd(grid);

    expect(getInteraction().pan).toEqual({ x: 62, y: 54 });

    fireEvent.touchStart(grid, {
      touches: [touch(100, 100), touch(200, 100)],
    });
    fireEvent.touchMove(grid, {
      touches: [touch(100, 100), touch(250, 100)],
    });
    fireEvent.touchEnd(grid);

    expect(getInteraction().zoom).toBeCloseTo(1.5);

    fireEvent.touchStart(grid, {
      touches: [touch(100, 100), touch(200, 100)],
    });
    fireEvent.touchMove(grid, {
      touches: [touch(100, 100), touch(150, 187)],
    });

    expect(projectionLayer).toHaveAttribute(
      'data-isometric-rotation-step',
      '1',
    );
    expect(getInteraction().isometricRotationStep).toBe(1);
  });

  it('retargets isometric occlusion metadata when camera rotation moves a tall hex behind the unit', () => {
    const occluded = makeToken({
      unitId: 'occluded',
      name: 'Occluded unit',
      position: { q: 0, r: 0 },
    });

    render(
      <HexMapDisplay
        mapId="camera-occlusion-map"
        radius={2}
        tokens={[occluded]}
        selectedHex={null}
        projectionMode="isometric2d"
        hexTerrain={[
          {
            coordinate: { q: 1, r: 0 },
            elevation: 4,
            features: [{ type: TerrainType.Building, level: 1 }],
          },
          {
            coordinate: { q: -1, r: 0 },
            elevation: 4,
            features: [{ type: TerrainType.Building, level: 1 }],
          },
        ]}
      />,
    );

    expect(screen.getByTestId('isometric-rotation-heading')).toHaveAttribute(
      'data-isometric-rotation-step',
      '0',
    );
    expect(
      screen.getByTestId('isometric-scene-token-occluded'),
    ).toHaveAttribute('data-isometric-occluder-hexes', '1,0');
    expect(
      screen.getByTestId('isometric-scene-token-occluded'),
    ).toHaveAttribute('data-isometric-occlusion-rotation-steps', '0');
    expect(
      screen.getByTestId('hex-isometric-occluder-highlight-1-0'),
    ).toHaveAttribute('data-isometric-occluder-rotation-step', '0');
    expect(
      screen.queryByTestId('hex-isometric-occluder-highlight--1-0'),
    ).toBeNull();

    fireEvent.click(screen.getByTestId('projection-rotate-right'));
    fireEvent.click(screen.getByTestId('projection-rotate-right'));
    fireEvent.click(screen.getByTestId('projection-rotate-right'));

    expect(screen.getByTestId('isometric-rotation-heading')).toHaveAttribute(
      'data-isometric-rotation-step',
      '3',
    );
    expect(
      screen.getByTestId('isometric-scene-token-occluded'),
    ).toHaveAttribute('data-isometric-occluder-hexes', '-1,0');
    expect(
      screen.getByTestId('isometric-scene-token-occluded'),
    ).toHaveAttribute('data-isometric-occlusion-rotation-steps', '3');
    expect(
      screen.getByTestId('isometric-scene-token-occluded'),
    ).toHaveAttribute('aria-label', expect.stringContaining('camera step 3'));
    expect(
      screen.queryByTestId('hex-isometric-occluder-highlight-1-0'),
    ).toBeNull();
    expect(
      screen.getByTestId('hex-isometric-occluder-highlight--1-0'),
    ).toHaveAttribute('data-isometric-occluder-rotation-step', '3');
    expect(screen.getByTestId('hex-elevation-stack--1-0')).toHaveAttribute(
      'data-isometric-occluder-rotation-step',
      '3',
    );
  });
});
