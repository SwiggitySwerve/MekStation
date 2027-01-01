/**
 * A deliberately moved camera keeps its subject and zoom when the board
 * turns. An untouched fit, a view switch and Reset View keep their own
 * framing.
 */
import { act, renderHook } from '@testing-library/react';

import type {
  IHexCoordinate,
  IHexTerrain,
  MapIsometricRotationStep,
  MapProjectionMode,
} from '@/types/gameplay';

import { hexToPixel } from '@/constants/hexMap';
import { useAccessibilityStore } from '@/stores/useAccessibilityStore';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { projectMapPoint } from '../projection';
import { generateHexesInRadius } from '../renderHelpers';
import { createTabletopProjection } from '../tabletopProjection';
import { useMapInteraction } from '../useMapInteraction';
import {
  buildMapViewBox,
  cameraViewBox,
  clampPanToViewBox,
  fitBoardCamera,
  type CameraPoint,
} from '../useMapInteraction.camera';
import { sizedSvg } from './mapViewport.test-helpers';

const RADIUS = 8;
const hill = { q: 2, r: -1 };
const terrain: IHexTerrain = { coordinate: hill, elevation: 3, features: [] };
const surface = {
  hexes: generateHexesInRadius(RADIUS),
  terrainLookup: new Map([[coordToKey(hill), terrain]]),
};
const viewBox = buildMapViewBox(hexagonOf(RADIUS));
const VIEWPORT = { width: 720, height: 360 };

function mount(
  mode: MapProjectionMode,
  fitHexes: readonly IHexCoordinate[] = [],
  framing: 'standard' | 'adaptive' = 'standard',
) {
  const hook = renderHook(
    ({ fit }: { fit: readonly IHexCoordinate[] }) =>
      useMapInteraction(hexagonOf(RADIUS), mode, fit, surface, undefined, {
        framing,
      }),
    { initialProps: { fit: fitHexes } },
  );
  (
    hook.result.current
      .viewportSizerRef as React.MutableRefObject<SVGSVGElement>
  ).current = sizedSvg(VIEWPORT.width, VIEWPORT.height);
  // A fresh array re-runs the fit now that a viewport is measured.
  hook.rerender({ fit: [...fitHexes] });
  return hook;
}

/** The world point at the middle of the screen. */
function screenCentre(pan: CameraPoint, zoom: number): CameraPoint {
  const box = cameraViewBox({ pan, viewBox, zoom });
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function hillScreen(
  mode: MapProjectionMode,
  step: MapIsometricRotationStep,
): CameraPoint {
  if (mode === 'tabletop') {
    return createTabletopProjection(
      surface.hexes,
      surface.terrainLookup,
      step,
    ).screen(hill);
  }
  return projectMapPoint(hexToPixel(hill.q, hill.r), mode, step);
}

describe('camera rotation pivot', () => {
  it.each(['tabletop', 'isometric2d'] as const)(
    'keeps a centred %s subject and zoom through all six headings each way',
    (mode) => {
      const { result } = mount(mode);
      act(() => result.current.zoomTo(2));
      act(() => result.current.centerOn(hill, { animate: false }));
      for (const turn of [
        'rotateIsometricRight',
        'rotateIsometricLeft',
      ] as const) {
        for (let i = 0; i < 6; i++) {
          act(() => result.current[turn]());
          const step = result.current.isometricRotationStep;
          const centre = screenCentre(result.current.pan, result.current.zoom);
          const target = hillScreen(mode, step);
          expect(result.current.zoom).toBe(2);
          expect(centre.x).toBeCloseTo(target.x, 6);
          expect(centre.y).toBeCloseTo(target.y, 6);
        }
        expect(result.current.isometricRotationStep).toBe(0);
      }
    },
  );

  it('keeps an off-centre view on the same ground point and restores it after a full turn', () => {
    const { result } = mount('tabletop');
    act(() => result.current.zoomTo(1.6));
    act(() => result.current.centerOn(hill, { animate: false }));
    act(() => result.current.panBy(23, -17));
    const start = result.current.pan;
    // Ground-plane distance from the hill top, before foreshortening.
    const offset = (step: MapIsometricRotationStep) => {
      const centre = screenCentre(result.current.pan, result.current.zoom);
      const top = hillScreen('tabletop', step);
      return Math.hypot(centre.x - top.x, (centre.y - top.y) / 0.76);
    };
    const before = offset(0);
    expect(before).toBeGreaterThan(5);
    act(() => result.current.rotateIsometricRight());
    expect(offset(1)).toBeCloseTo(before, 6);
    act(() => result.current.rotateIsometricLeft());
    expect(result.current.pan.x).toBeCloseTo(start.x, 6);
    expect(result.current.pan.y).toBeCloseTo(start.y, 6);
    for (let i = 0; i < 6; i++)
      act(() => result.current.rotateIsometricRight());
    expect(result.current.pan.x).toBeCloseTo(start.x, 6);
    expect(result.current.pan.y).toBeCloseTo(start.y, 6);
    expect(result.current.zoom).toBe(1.6);
  });

  it('keeps a camera at the map edge within the normal bounds', () => {
    const { result } = mount('tabletop');
    act(() => result.current.zoomTo(2));
    act(() => result.current.panBy(100000, -100000));
    for (let i = 0; i < 6; i++) {
      act(() => result.current.rotateIsometricRight());
      const { pan, zoom } = result.current;
      expect(clampPanToViewBox(pan, zoom, viewBox)).toEqual(pan);
    }
  });

  it('refits an untouched compact auto-fit at the new heading', () => {
    const units = [
      { q: 2, r: -1 },
      { q: 3, r: -1 },
    ];
    const { result } = mount('tabletop', units, 'adaptive');
    const fitted = result.current.pan;
    expect(fitted).not.toEqual({ x: 0, y: 0 });
    const from = result.current.isometricRotationStep;
    act(() => result.current.rotateIsometricRight());
    const step = result.current.isometricRotationStep;
    expect(step).toBe((from + 1) % 6);
    const expected = fitBoardCamera(
      {
        hexes: units,
        layers: {
          projectionMode: 'tabletop',
          isometricRotationStep: step,
          tabletop: result.current.tabletop,
        },
        viewBox,
        viewport: VIEWPORT,
      },
      'fixed',
    )!;
    expect(result.current.zoom).toBeCloseTo(expected.target.zoom, 6);
    expect(result.current.pan.x).toBeCloseTo(expected.target.pan.x, 6);
    expect(result.current.pan.y).toBeCloseTo(expected.target.pan.y, 6);
  });

  it('leaves a view switch and Reset View to their own framing', () => {
    const { result } = mount('tabletop');
    act(() => result.current.zoomTo(2));
    act(() => result.current.centerOn(hill, { animate: false }));
    act(() => result.current.rotateIsometricRight());
    const kept = result.current.pan;
    act(() => result.current.setProjectionMode('topDown'));
    expect(result.current.pan).toEqual(kept);
    expect(result.current.zoom).toBe(2);
    act(() => result.current.setProjectionMode('tabletop'));
    act(() => result.current.resetView());
    expect(result.current.isometricRotationStep).toBe(0);
    expect(result.current.pan).toEqual({ x: 0, y: 0 });
    expect(result.current.zoom).toBe(1);
  });

  it('turns a long board back to the heading it opened on', () => {
    const { result } = renderHook(() =>
      useMapInteraction({ radius: 8, halfWidth: 5 }, 'tabletop'),
    );
    expect(result.current.isometricRotationStep).toBe(1);
    act(() => result.current.rotateIsometricRight());
    act(() => result.current.rotateIsometricRight());
    expect(result.current.isometricRotationStep).toBe(3);
    act(() => result.current.resetView());
    expect(result.current.isometricRotationStep).toBe(1);
  });
});

describe('camera keys and motion preference', () => {
  it('leaves a modified Q or E to the browser', () => {
    const { result } = mount('isometric2d');
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) {
      const preventDefault = jest.fn();
      act(() =>
        result.current.handleKeyDown({
          key: 'e',
          [modifier]: true,
          preventDefault,
          stopPropagation: jest.fn(),
        } as unknown as React.KeyboardEvent),
      );
      expect(preventDefault).not.toHaveBeenCalled();
    }
    expect(result.current.isometricRotationStep).toBe(0);
  });

  it('centres at once when reduced motion is asked for, even if told to ease', () => {
    act(() => useAccessibilityStore.setState({ reduceMotion: true }));
    const { result } = mount('isometric2d');
    act(() => result.current.zoomTo(2));
    const before = result.current.pan;
    act(() => result.current.centerOn(hill, { animate: true }));
    expect(result.current.pan).not.toEqual(before);
    act(() => useAccessibilityStore.setState({ reduceMotion: false }));
  });
});
