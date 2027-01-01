import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IHexTerrain } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import { HexMapDisplay } from '../HexMapDisplay';
import { generateHexesInRadius } from '../renderHelpers';

const RADIUS = 3;

const terrain: IHexTerrain[] = generateHexesInRadius(RADIUS).map(
  ({ q, r }) => ({
    coordinate: { q, r },
    elevation: 0,
    features:
      r === 0
        ? [{ type: TerrainType.Pavement, level: 0 }]
        : q > 1
          ? [{ type: TerrainType.Building, level: 2 }]
          : [{ type: TerrainType.LightWoods, level: 1 }],
  }),
);

describe.each(['topDown', 'isometric2d'] as const)(
  'HexMapDisplay board surround (%s)',
  (projectionMode) => {
    function renderMap(onHexClick = jest.fn()) {
      render(
        <HexMapDisplay
          mapId="surround"
          size={hexagonOf(RADIUS)}
          tokens={[]}
          selectedHex={null}
          hexTerrain={terrain}
          projectionMode={projectionMode}
          onHexClick={onHexClick}
        />,
      );
      return onHexClick;
    }

    it('paints a decorative, inert surround under the board', () => {
      renderMap();
      const surround = screen.getByTestId('board-surround');
      const layer = screen.getByTestId('map-projection-layer');
      // Inside the projection layer, so it follows pan, zoom, rotation and
      // shear, and before the board so every playable hex paints over it.
      expect(layer.firstElementChild).toBe(surround);
      expect(surround.getAttribute('aria-hidden')).toBe('true');
      expect(surround.getAttribute('pointer-events')).toBe('none');
      expect(surround.querySelector('[tabindex],[role],[aria-label]')).toBe(
        null,
      );
      expect(surround.querySelector('[data-testid^="hex-"]')).toBeNull();
    });

    it('continues terrain art to the horizon with no blank backdrop', () => {
      renderMap();
      const surround = screen.getByTestId('board-surround');
      const near = screen.getByTestId('board-surround-near');
      const symbolRefs = new Set(
        Array.from(near.querySelectorAll('use')).map((u) =>
          u.getAttribute('href'),
        ),
      );
      expect(symbolRefs.has('#terrain-pavement')).toBe(true);
      expect(symbolRefs.has('#terrain-light-woods')).toBe(true);
      expect(symbolRefs.has('#terrain-medium-building')).toBe(true);

      const far = screen.getByTestId('board-surround-far');
      const fill = far.getAttribute('fill') ?? '';
      const patternId = /^url\(#(.+)\)$/.exec(fill)?.[1];
      expect(patternId).toBeTruthy();
      const pattern = surround.querySelector(`pattern[id="${patternId}"]`);
      expect(pattern?.querySelectorAll('use').length).toBeGreaterThan(8);
      // The tiled field spans far past the rendered viewBox.
      const [, , vbWidth] = (
        screen.getByTestId('hex-grid').getAttribute('viewBox') ?? ''
      )
        .split(' ')
        .map(Number);
      expect(Number(far.getAttribute('width'))).toBeGreaterThan(vbWidth);

      // Darkened outside the board, and the container never shows a pale
      // blank backdrop.
      expect(screen.getByTestId('board-surround-shade')).toBeTruthy();
      expect(screen.getByTestId('hex-map-container').className).not.toMatch(
        /bg-slate-100/,
      );
    });

    it('varies upright woods on both sides of the repeating scenery seam', () => {
      renderMap();
      const surround = screen.getByTestId('board-surround');
      for (const layer of [
        screen.getByTestId('board-surround-near'),
        surround.querySelector('pattern')!,
      ]) {
        const woods = Array.from(
          layer.querySelectorAll('use[href^="#terrain-light-woods"]'),
        );
        expect(
          new Set(woods.map((use) => use.getAttribute('href'))).size,
        ).toBeGreaterThan(2);
        for (const use of woods) {
          // Mirroring an already upright tree also reverses its camera turn.
          expect(use.parentElement!.getAttribute('transform')).toBeNull();
          const id = use.getAttribute('href')!.slice(1);
          expect(document.getElementById(id)).toBeTruthy();
        }
      }
    });

    it('serializes surround paths at fixed precision so SSR hydration matches', () => {
      renderMap();
      const paths = Array.from(
        screen.getByTestId('board-surround').querySelectorAll('path'),
      ).map((p) => p.getAttribute('d') ?? '');
      expect(paths.length).toBeGreaterThan(8);
      for (const d of paths) {
        expect(d).not.toMatch(/\d\.\d{3}|e[-+]\d/);
      }
    });

    it('traces a rim and brass edge around the outer hex sides', () => {
      renderMap();
      const border = screen.getByTestId('board-surround-border');
      const rim = border.querySelector('[data-border-part="rim"]');
      const brass = border.querySelector('[data-border-part="edge"]');
      expect(rim?.getAttribute('d')).toMatch(/^M.+Z$/);
      expect(brass?.getAttribute('d')).toBe(rim?.getAttribute('d'));
      expect(border.querySelector('[data-border-part="shadow"]')).toBeTruthy();
    });

    it('never picks a hex from the surround', () => {
      const onHexClick = renderMap();
      const cell = screen
        .getByTestId('board-surround-near')
        .querySelector('use') as Element;
      fireEvent.click(cell);
      expect(onHexClick).not.toHaveBeenCalled();
    });
  },
);
