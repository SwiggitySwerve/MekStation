import { act, renderHook } from '@testing-library/react';

import type { IHexTerrain, MapIsometricRotationStep } from '@/types/gameplay';

import { hexagonOf } from '@/utils/gameplay/boardShape';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { generateHexesInRadius } from '../renderHelpers';
import { createTabletopProjection } from '../tabletopProjection';
import { useMapInteraction } from '../useMapInteraction';
import {
  buildMapViewBox,
  fitCameraToHexes,
  panForCenteredHex,
} from '../useMapInteraction.camera';

const hex = { q: -1, r: 1 };
const hill: IHexTerrain = { coordinate: hex, elevation: 2, features: [] };
const surface = {
  hexes: generateHexesInRadius(8),
  terrainLookup: new Map([[coordToKey(hex), hill]]),
};
const viewBox = buildMapViewBox(hexagonOf(8));
const steps: readonly MapIsometricRotationStep[] = [0, 1, 2, 3, 4, 5];

describe('Tabletop camera', () => {
  it('reserves a closer inspection zoom beyond the initial camera fit', () => {
    const { result } = renderHook(() =>
      useMapInteraction(hexagonOf(14), 'tabletop', [], surface),
    );
    const fit = fitCameraToHexes({
      hexes: [hex],
      layers: {
        projectionMode: 'tabletop',
        isometricRotationStep: 0,
        tabletop: result.current.tabletop,
      },
      viewBox: buildMapViewBox(hexagonOf(14)),
      viewport: { width: 720, height: 480 },
    });
    expect(fit?.zoom).toBe(2);
    act(() => result.current.zoomTo(fit!.zoom));
    act(() => result.current.zoomBy(1.2));
    expect(result.current.zoom).toBeCloseTo(2.4);
    act(() => result.current.zoomBy(2));
    expect(result.current.zoom).toBe(3);
    act(() => result.current.zoomBy(1.1));
    expect(result.current.zoom).toBe(3);
  });
  it('does not publish another interaction when only the terrain input identity changes', () => {
    const notify = jest.fn();
    const { rerender } = renderHook(() =>
      useMapInteraction(
        hexagonOf(8),
        'tabletop',
        [],
        { hexes: surface.hexes, terrainLookup: new Map(surface.terrainLookup) },
        notify,
      ),
    );
    expect(notify).toHaveBeenCalledTimes(1);
    rerender();
    expect(notify).toHaveBeenCalledTimes(1);
  });
  it.each(steps)(
    'aims both fit and centre at the actual raised hex at heading %i',
    (step) => {
      const tabletop = createTabletopProjection(
        surface.hexes,
        surface.terrainLookup,
        step,
      );
      const layers = {
        projectionMode: 'tabletop' as const,
        isometricRotationStep: step,
        tabletop,
      };
      const top = tabletop.screen(hex);
      const target = panForCenteredHex({
        hex,
        layers,
        viewBox,
        targetZoom: 1.5,
      });
      expect(target.x).toBeCloseTo(-1.5 * top.x);
      expect(target.y).toBeCloseTo(-1.5 * top.y);
      const fit = fitCameraToHexes({
        hexes: [hex],
        layers,
        viewBox,
        viewport: { width: 1650, height: 900 },
      });
      expect(fit).not.toBeNull();
      if (!fit) return;
      expect(fit.pan.x).toBeCloseTo(-fit.zoom * top.x);
      expect(fit.pan.y).toBeCloseTo(-fit.zoom * top.y);
      expect((80 * fit.zoom * 900) / viewBox.height).toBeCloseTo(112);
    },
  );
  it('keeps relief identity stable on zoom and recomputes it on turn, never changing default flat maps', () => {
    const { result } = renderHook(() =>
      useMapInteraction(hexagonOf(8), 'tabletop', [], surface),
    );
    const start = result.current.tabletop;
    expect(start?.lift(hex)).toBe(22);
    expect(result.current.showElevationBadges).toBe(false);
    act(() => result.current.zoomTo(1.7));
    expect(result.current.tabletop).toBe(start);
    act(() => result.current.rotateIsometricLeft());
    expect(result.current.tabletop?.rotationStep).toBe(5);
    act(() => result.current.centerOn(hex, { animate: false }));
    expect(result.current.pan.y).toBeCloseTo(
      -result.current.zoom * (result.current.tabletop?.screen(hex).y ?? 0),
    );
    act(() => result.current.setShowElevationBadges(true));
    expect(result.current.showElevationBadges).toBe(true);
    act(() => result.current.setProjectionMode('topDown'));
    expect(result.current.tabletop).toBeNull();
    const flat = renderHook(() => useMapInteraction(hexagonOf(8)));
    expect(flat.result.current.showElevationBadges).toBe(true);
  });
});
