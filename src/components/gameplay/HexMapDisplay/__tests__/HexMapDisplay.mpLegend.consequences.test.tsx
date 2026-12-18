// @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
import { render, screen, within } from '@testing-library/react';
import React from 'react';

import { HEX_COLORS } from '@/constants/hexMap';

import { MapMovementPointLegend } from '../HexMapDisplay.mpLegend';

type Presentation = 'key' | 'interactive';

function renderLegend(presentation: Presentation) {
  return render(
    <MapMovementPointLegend
      active="walk"
      jumpAvailable
      keyOnly={presentation === 'key'}
      walkMP={4}
      runMP={6}
      jumpMP={4}
      onMovementModeSelect={jest.fn()}
    />,
  );
}

function glyph(testId: string): SVGElement {
  const svg = screen.getByTestId(testId).querySelector('svg');
  if (!svg) throw new Error(`${testId} has no glyph`);
  return svg;
}

function mockReducedMotion(reduce: boolean): () => void {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: reduce && query.includes('reduce'),
    media: query,
    onchange: null,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    addListener: jest.fn(),
    removeListener: jest.fn(),
    dispatchEvent: jest.fn(),
  })) as unknown as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}

describe.each<Presentation>(['key', 'interactive'])(
  'MapMovementPointLegend movement consequences (%s)',
  (presentation) => {
    it('draws walk and run as cyan/teal shades with solid vs dashed edges and single vs double chevrons', () => {
      renderLegend(presentation);

      const walk = screen.getByTestId('mp-legend-walk');
      expect(walk).toHaveAttribute('data-band-edge', 'solid');
      expect(walk).toHaveAttribute('data-chevrons', '1');
      const walkTile = glyph('mp-legend-walk').querySelector('[data-tile]');
      expect(walkTile).toHaveAttribute('fill', HEX_COLORS.movementRangeWalk);
      expect(walkTile).toHaveAttribute(
        'stroke',
        HEX_COLORS.movementBandWalkEdge,
      );
      expect(walkTile).not.toHaveAttribute('stroke-dasharray');
      expect(
        glyph('mp-legend-walk').querySelectorAll('[data-chevron]'),
      ).toHaveLength(1);

      const run = screen.getByTestId('mp-legend-run');
      expect(run).toHaveAttribute('data-band-edge', 'dashed');
      expect(run).toHaveAttribute('data-chevrons', '2');
      expect(run).toHaveAttribute('data-non-color-encoding', 'dashed-border');
      const runTile = glyph('mp-legend-run').querySelector('[data-tile]');
      expect(runTile).toHaveAttribute('fill', HEX_COLORS.movementRangeRun);
      expect(runTile).toHaveAttribute('stroke', HEX_COLORS.movementBandRunEdge);
      expect(runTile).toHaveAttribute('stroke-dasharray');
      expect(
        glyph('mp-legend-run').querySelectorAll('[data-chevron]'),
      ).toHaveLength(2);

      expect(
        glyph('mp-legend-jump').querySelectorAll('[data-chevron]'),
      ).toHaveLength(0);
      expect(
        glyph('mp-legend-jump').querySelector('[data-tile]'),
      ).toHaveAttribute('fill', HEX_COLORS.movementRangeJump);
      expect(
        glyph('mp-legend-jump').querySelectorAll('[data-hatch]').length,
      ).toBeGreaterThan(0);
      expect(
        glyph('mp-legend-blocked').querySelector('[data-tile]'),
      ).toHaveAttribute('fill', HEX_COLORS.movementRangeUnreachable);
      expect(
        glyph('mp-legend-blocked').querySelectorAll('[data-hatch]').length,
      ).toBeGreaterThan(1);
    });

    it('keys the fine black evasion contour and its +N measured from the start hex', () => {
      renderLegend(presentation);

      const evasion = screen.getByTestId('mp-legend-evasion');
      expect(evasion).toHaveAttribute(
        'aria-label',
        'Evasion threshold: fine black contour; +N target modifier counted from the start hex',
      );
      expect(evasion).toHaveTextContent('+N');
      const contour =
        glyph('mp-legend-evasion').querySelector('[data-contour]');
      expect(contour).toHaveAttribute(
        'stroke',
        HEX_COLORS.movementBandEvasionEdge,
      );
      expect(
        glyph('mp-legend-evasion').querySelector('[data-keyline]'),
      ).toHaveAttribute('stroke', HEX_COLORS.movementBandKeyline);
      expect(evasion.className).toMatch(/(^|\s)sm:not-sr-only(\s|$)/);
    });

    it('keys pending routes as animated and locked routes as steady', () => {
      renderLegend(presentation);

      const route = screen.getByTestId('mp-legend-route');
      expect(route.className).toMatch(/(^|\s)md:not-sr-only(\s|$)/);
      const pending = within(route).getByTestId('mp-legend-route-pending');
      const locked = within(route).getByTestId('mp-legend-route-locked');
      expect(pending).toHaveAttribute('data-motion', 'flow');
      expect(pending.querySelector('animate')).not.toBeNull();
      expect(pending.querySelector('[data-end-marker="open"]')).not.toBeNull();
      expect(pending).toHaveAttribute(
        'aria-label',
        'Pending route: animated dashes, open end ring',
      );
      expect(locked).toHaveAttribute('data-motion', 'static');
      expect(locked.querySelector('animate')).toBeNull();
      expect(locked.querySelector('[data-end-marker="solid"]')).not.toBeNull();
      expect(locked).toHaveAttribute(
        'aria-label',
        'Locked route: steady line, filled end marker',
      );
    });

    it('holds the pending route still under reduced motion', () => {
      const restore = mockReducedMotion(true);
      try {
        renderLegend(presentation);
        const pending = screen.getByTestId('mp-legend-route-pending');
        expect(pending).toHaveAttribute('data-motion', 'static');
        expect(pending.querySelector('animate')).toBeNull();
        expect(pending.querySelector('[data-route-shaft]')).toHaveAttribute(
          'stroke-dasharray',
        );
      } finally {
        restore();
      }
    });
  },
);

describe('MapMovementPointLegend consequence layout', () => {
  it('keeps the passive key a single non-interactive overlay above the map controls', () => {
    renderLegend('key');
    const legend = screen.getByTestId('mp-legend');
    expect(legend).toHaveClass(
      'pointer-events-none',
      'bottom-20',
      'lg:bottom-2',
    );
    expect(legend.className).toMatch(/max-w-\[calc\(100%-12rem\)\]/);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    for (const id of ['mp-legend-evasion', 'mp-legend-route']) {
      expect(screen.getByTestId(id).className).not.toMatch(
        /pointer-events-auto/,
      );
    }
  });

  it('keeps interactive MP buttons and adds the consequences as one passive row', () => {
    renderLegend('interactive');
    expect(screen.getAllByRole('button')).toHaveLength(3);
    const row = screen.getByTestId('mp-legend-consequences');
    expect(row).toContainElement(screen.getByTestId('mp-legend-evasion'));
    expect(row).toContainElement(screen.getByTestId('mp-legend-route'));
    expect(row.className).not.toMatch(/pointer-events-auto/);
  });
});
