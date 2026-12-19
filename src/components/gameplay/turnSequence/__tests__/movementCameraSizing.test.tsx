// @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
import { render, screen } from '@testing-library/react';
import React from 'react';

import { HEX_COLORS } from '@/constants/hexMap';
import { MovementType } from '@/types/gameplay';

import { TileGlyph } from '../../HexMapDisplay/HexMapDisplay.mpLegendGlyphs';
import { TabletopScaleContext } from '../../HexMapDisplay/TabletopContext';
import { buildMovementBands } from '../movementBands';
import { MovementBands } from '../MovementBandsLayer';
import {
  CHEVRON_PATH,
  GAIT_CHEVRONS,
  cameraWorldSize,
  type IMovementTrace,
} from '../movementTraceModel';
import { MovementTraces } from '../MovementTraces';

const origin = { q: 0, r: 0 };
const cells = buildMovementBands(
  [
    { hex: { q: 1, r: 0 }, movementType: MovementType.Walk },
    { hex: { q: 2, r: 0 }, movementType: MovementType.Walk },
    { hex: { q: 3, r: 0 }, movementType: MovementType.Run },
    { hex: { q: 4, r: 0 }, movementType: MovementType.Run },
  ].map((cell) => ({ ...cell, mpCost: 1, reachable: true })),
  origin,
);
const walkTrace: IMovementTrace = {
  id: 'u',
  friendly: true,
  path: [
    { q: 0, r: 1 },
    { q: 1, r: 0 },
    { q: 2, r: 0 },
  ],
  jumping: false,
  mode: MovementType.Walk,
};

const at = (scale: number, node: React.ReactNode) =>
  render(
    <svg>
      <TabletopScaleContext.Provider value={scale}>
        {node}
      </TabletopScaleContext.Provider>
    </svg>,
  );
/** On-screen pixels of a world-unit attribute at `scale`. */
const px = (el: Element, attr: string, scale: number) =>
  Number(el.getAttribute(attr)) * scale;

describe('cameraWorldSize', () => {
  it('holds a design size between on-screen bounds and a world cap', () => {
    const bounds = { min: 2, max: 3, maxWorld: 8 };
    expect(cameraWorldSize(2, 1, bounds)).toBe(2);
    expect(cameraWorldSize(2, 1 / 3, bounds) / 3).toBeCloseTo(2);
    expect(cameraWorldSize(2, 4, bounds) * 4).toBeCloseTo(3);
    expect(cameraWorldSize(2, 0.1, bounds)).toBe(8);
    expect(cameraWorldSize(2, 0, bounds)).toBe(2);
    expect(cameraWorldSize(2, Number.NaN, bounds)).toBe(2);
  });
});

describe('movement contours at phone zoom', () => {
  const scale = 1 / 3;
  it('keeps every contour at least a clean pixel-and-a-half wide', () => {
    at(scale, <MovementBands cells={cells} />);
    expect(
      px(screen.getByTestId('movement-band-walk'), 'stroke-width', scale),
    ).toBeGreaterThanOrEqual(2);
    expect(
      px(screen.getByTestId('movement-band-run'), 'stroke-width', scale),
    ).toBeGreaterThanOrEqual(2.25);
    expect(
      px(screen.getByTestId('movement-band-evasion'), 'stroke-width', scale),
    ).toBeGreaterThanOrEqual(1.5);
  });

  it('dashes run over a pale keyline and leaves evasion solid near-black', () => {
    at(scale, <MovementBands cells={cells} />);
    const run = screen.getByTestId('movement-band-run');
    expect(run).toHaveAttribute('stroke-dasharray');
    expect(run.previousElementSibling).toHaveAttribute(
      'stroke',
      HEX_COLORS.movementBandKeyline,
    );
    const evasion = screen.getByTestId('movement-band-evasion');
    expect(evasion).not.toHaveAttribute('stroke-dasharray');
    expect(evasion).toHaveAttribute(
      'stroke',
      HEX_COLORS.movementBandEvasionEdge,
    );
    const walk = screen.getByTestId('movement-band-walk');
    expect(walk.previousElementSibling).toHaveAttribute(
      'stroke',
      HEX_COLORS.movementBandEvasionEdge,
    );
  });

  it('draws +N on a dark backed badge with a readable pixel size', () => {
    at(scale, <MovementBands cells={cells} />);
    for (const mark of screen.getAllByTestId('movement-band-mark')) {
      const text = mark.querySelector('text')!;
      expect(px(text, 'font-size', scale)).toBeGreaterThanOrEqual(10);
      expect(text).toHaveAttribute('fill', HEX_COLORS.movementBandKeyline);
      const badge = mark.querySelector('rect')!;
      expect(badge).toHaveAttribute('fill', HEX_COLORS.movementBandEvasionEdge);
      expect(Number(badge.getAttribute('width'))).toBeGreaterThan(
        Number(text.getAttribute('font-size')),
      );
    }
  });

  it('does not swell contours or badges when zoomed far in', () => {
    const near = 4;
    at(near, <MovementBands cells={cells} />);
    expect(
      px(screen.getByTestId('movement-band-run'), 'stroke-width', near),
    ).toBeLessThanOrEqual(3.5);
    const text = screen
      .getAllByTestId('movement-band-mark')[0]
      .querySelector('text')!;
    expect(px(text, 'font-size', near)).toBeLessThanOrEqual(13);
  });
});

describe('movement arrows at phone zoom', () => {
  it('keeps the shaft and gait chevrons visible without changing design sizes at 1:1', () => {
    at(1, <MovementTraces traces={[walkTrace]} />);
    const designShaft = Number(
      screen
        .getByTestId('movement-arrow')
        .querySelectorAll('polyline')[1]
        .getAttribute('stroke-width'),
    );
    expect(designShaft).toBe(3.5);
    document.body.innerHTML = '';
    const scale = 1 / 3;
    at(scale, <MovementTraces traces={[walkTrace]} />);
    const arrow = screen.getByTestId('movement-arrow');
    expect(
      px(arrow.querySelectorAll('polyline')[1], 'stroke-width', scale),
    ).toBeGreaterThanOrEqual(2.5);
    const mark = arrow.querySelector('[data-gait-mark]')!;
    expect(mark.getAttribute('transform')).toMatch(/scale\((\d+(\.\d+)?)\)/);
    const glyphScale = Number(
      /scale\(([\d.]+)\)/.exec(mark.getAttribute('transform')!)![1],
    );
    expect(glyphScale * scale).toBeGreaterThanOrEqual(0.8 - 1e-9);
  });
});

describe('shared gait chevrons', () => {
  it('gives the legend the same chevron shape the map arrow draws', () => {
    expect(GAIT_CHEVRONS).toEqual({ walk: 1, run: 2, jump: 0, undecided: 0 });
    const { container } = render(
      <TileGlyph tile={{ fill: '#000', chevrons: GAIT_CHEVRONS.run }} />,
    );
    const chevrons = container.querySelectorAll('[data-chevron]');
    expect(chevrons).toHaveLength(2);
    for (const c of Array.from(chevrons))
      expect(c).toHaveAttribute('d', CHEVRON_PATH);
    document.body.innerHTML = '';
    at(1, <MovementTraces traces={[walkTrace]} />);
    for (const c of Array.from(document.querySelectorAll('[data-chevron]')))
      expect(c).toHaveAttribute('d', CHEVRON_PATH);
  });
});
