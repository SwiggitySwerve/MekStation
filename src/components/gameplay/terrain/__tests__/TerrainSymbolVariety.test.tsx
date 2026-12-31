/**
 * Printed woods and stones: upright at every camera heading, different from
 * hex to hex, and always the same for one hex.
 * @spec docs/features/playing-a-battle.md
 */
import { render } from '@testing-library/react';
import React from 'react';

import type { IHexTerrain, MapProjectionMode } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';
import { hexNeighbors } from '@/utils/gameplay/hexMath';

import {
  normalizeRotationStep,
  projectMapPoint,
} from '../../HexMapDisplay/projection';
import { IsometricHeading } from '../../HexMapDisplay/TabletopContext';
import { TerrainArtLayer } from '../TerrainArtLayer';
import { TerrainSymbolDefs } from '../TerrainSymbolDefs';

interface Point {
  readonly x: number;
  readonly y: number;
}
type View = readonly [mode: MapProjectionMode, step: number];

const FLAT: View = ['topDown', 0];
const VIEWS: readonly View[] = [
  FLAT,
  ...[0, 1, 2, 3, 4, 5].map((step): View => ['isometric2d', step]),
];
const NATURAL = {
  'light-woods': { type: TerrainType.LightWoods, level: 1 },
  'heavy-woods': { type: TerrainType.HeavyWoods, level: 2 },
  rough: { type: TerrainType.Rough, level: 0 },
} as const;
type NaturalKey = keyof typeof NATURAL;
const WOODS = ['light-woods', 'heavy-woods'] as const;

/** The symbols as the battle's camera leaves them. */
function symbolsFor([mode, step]: View): Element {
  return render(
    <IsometricHeading.Provider
      value={mode === 'topDown' ? null : normalizeRotationStep(step)}
    >
      <svg>
        <TerrainSymbolDefs />
      </svg>
    </IsometricHeading.Provider>,
  ).container;
}

function symbolsOf(root: Element, key: NaturalKey): Element[] {
  return Array.from(root.querySelectorAll('symbol')).filter(
    ({ id }) => id === `terrain-${key}` || id.startsWith(`terrain-${key}--v`),
  );
}

/** Where a drawn point lands on the board, after every parent transform. */
function onBoard(node: Element, point: Point): Point {
  let { x, y } = point;
  for (
    let at: Element | null = node;
    at && at.tagName !== 'symbol';
    at = at.parentElement
  ) {
    const transform = at.getAttribute('transform');
    if (!transform) continue;
    const [name, values] = transform.split('(');
    const n = values.split(/[\s,)]+/).map(Number);
    if (name === 'translate') {
      x += n[0];
      y += n[1];
    } else {
      expect(name).toBe('matrix');
      [x, y] = [n[0] * x + n[2] * y + n[4], n[1] * x + n[3] * y + n[5]];
    }
  }
  return { x, y };
}

/** Every canopy triangle, tip first, in board units. */
function canopies(symbol: Element): Point[][] {
  return Array.from(symbol.querySelectorAll('polygon'))
    .filter((node) => !node.closest('clipPath'))
    .map((node) =>
      (node.getAttribute('points') ?? '')
        .trim()
        .split(/\s+/)
        .map((pair) => pair.split(',').map(Number))
        .map(([x, y]) => onBoard(node, { x, y })),
    )
    .filter((points) => points.length === 3);
}

/** How far a point is outside the 200-unit symbol hex; negative inside. */
function outside({ x, y }: Point): number {
  return Math.max(
    ...[30, 90, 150, 210, 270, 330].map((degrees) => {
      const angle = (degrees * Math.PI) / 180;
      return (
        (x - 100) * Math.cos(angle) + (y - 100) * Math.sin(angle) - 86.6025
      );
    }),
  );
}

function symbolUsedAt(key: NaturalKey, q: number, r: number): string {
  const terrain: IHexTerrain = {
    coordinate: { q, r },
    elevation: 0,
    features: [NATURAL[key]],
  };
  const { container, unmount } = render(
    <svg>
      <TerrainArtLayer
        hex={terrain.coordinate}
        terrain={terrain}
        terrainLookup={new Map([[`${q},${r}`, terrain]])}
      />
    </svg>,
  );
  const href = container
    .querySelector(`use[data-visual-key="${key}"]`)
    ?.getAttribute('href');
  unmount();
  return href ?? '';
}

describe.each(VIEWS)('printed trees in %s at heading %i', (...view) => {
  it.each(WOODS)('stand upright and inside the hex: %s', (key) => {
    const symbols = symbolsOf(symbolsFor(view), key);
    expect(symbols.length).toBeGreaterThan(0);
    for (const symbol of symbols) {
      const trees = canopies(symbol);
      expect(trees.length).toBeGreaterThan(0);
      for (const tree of trees) {
        const [tip, left, right] = tree.map((p) => projectMapPoint(p, ...view));
        expect(tip.y).toBeLessThan(left.y - 1);
        expect(left.y).toBeCloseTo(right.y, 0);
        expect(Math.max(...tree.map(outside))).toBeLessThanOrEqual(0.5);
      }
    }
  });
});

describe('ground scenery varies from hex to hex', () => {
  const keys = Object.keys(NATURAL) as NaturalKey[];

  it.each(keys)('repeats few %s hexes beside each other', (key) => {
    const root = symbolsFor(FLAT);
    const used = new Map<string, string>();
    const at = (q: number, r: number): string => {
      const id = `${q},${r}`;
      const href = used.get(id) ?? symbolUsedAt(key, q, r);
      used.set(id, href);
      return href;
    };
    let repeats = 0;
    let pairs = 0;
    for (let q = -3; q <= 3; q++) {
      for (let r = -3; r <= 3; r++) {
        for (const next of hexNeighbors({ q, r })) {
          pairs += 1;
          if (at(q, r) === at(next.q, next.r)) repeats += 1;
        }
      }
    }
    expect(repeats / pairs).toBeLessThan(0.25);
    for (const href of used.values()) {
      expect(root.querySelector(`symbol${href}`)).not.toBeNull();
    }
    // The choice belongs to the hex, not to the order it was drawn in.
    expect(symbolUsedAt(key, 2, -1)).toBe(at(2, -1));
  });

  it.each(keys)('draws every %s layout differently', (key) => {
    const symbols = symbolsOf(symbolsFor(FLAT), key);
    expect(symbols.length).toBeGreaterThanOrEqual(5);
    const art = symbols.map(
      (symbol) => symbol.querySelector('[data-shape]')?.innerHTML,
    );
    expect(new Set(art).size).toBe(symbols.length);
  });

  it('keeps light woods open and heavy woods full', () => {
    const root = symbolsFor(FLAT);
    const counts = (key: NaturalKey): number[] =>
      symbolsOf(root, key).map(
        (symbol) => symbol.querySelectorAll('[data-tree]').length,
      );
    expect(Math.min(...counts('light-woods'))).toBeGreaterThanOrEqual(3);
    expect(Math.min(...counts('heavy-woods'))).toBeGreaterThanOrEqual(
      2 * Math.max(...counts('light-woods')),
    );
  });

  it.each(WOODS)('mixes tree species in %s', (key) => {
    const species = new Set(
      symbolsOf(symbolsFor(FLAT), key).flatMap((symbol) =>
        Array.from(symbol.querySelectorAll('[data-tree]'), (tree) =>
          tree.getAttribute('data-tree'),
        ),
      ),
    );
    expect(species.size).toBeGreaterThanOrEqual(3);
  });
});
