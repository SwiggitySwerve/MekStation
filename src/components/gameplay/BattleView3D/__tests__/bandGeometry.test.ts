// @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
import type { IHexCoordinate } from '@/types/gameplay';

import { HEX_COLORS } from '@/constants/hexMap';
import { hexNeighbors } from '@/utils/gameplay/hexMath';

import type {
  IMovementBandCell,
  MovementBandEdgeKind,
} from '../../turnSequence/movementBands';

import {
  BAND_CONTOUR_LIFT,
  BAND_TINT_LIFT,
  buildBandGeometry,
  hexColourToRgb,
} from '../bandGeometry';
import { buildBoard3D, hexToWorld } from '../battleView3d.model';

const board = buildBoard3D(3, []);
const cells: IMovementBandCell[] = [
  {
    hex: { q: 0, r: 0 },
    mode: 'walk',
    evasion: 1,
    edges: [{ neighbor: { q: 1, r: 0 }, kind: 'walk' }],
  },
  {
    hex: { q: 1, r: 0 },
    mode: 'run',
    evasion: 2,
    edges: [
      { neighbor: { q: 0, r: 0 }, kind: 'walk' },
      { neighbor: { q: 2, r: 0 }, kind: 'evasion' },
    ],
  },
  { hex: { q: 9, r: 9 }, mode: 'jump', evasion: 0, edges: [] },
];

const rgbAt = (colours: readonly number[], vertex: number) =>
  colours.slice(vertex * 3, vertex * 3 + 3);

type V3 = readonly [number, number, number];
/** The six vertices (two triangles) of contour strip `index`. */
const strip = (positions: readonly number[], index: number): V3[] =>
  Array.from({ length: 6 }, (_, v) => {
    const at = (index * 6 + v) * 3;
    return [positions[at], positions[at + 1], positions[at + 2]] as const;
  });

/** Distance from the hex centre along the normal of the shared edge. */
const depths = (hex: IHexCoordinate, neighbor: IHexCoordinate, vs: V3[]) => {
  const a = hexToWorld(hex);
  const b = hexToWorld(neighbor);
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  return vs.map(
    ([x, , z]) => ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / len,
  );
};
const APOTHEM = Math.sqrt(3) / 2;

const oneEdge = (
  kind: MovementBandEdgeKind,
  hex: IHexCoordinate = { q: 0, r: 0 },
  neighbor: IHexCoordinate = { q: 1, r: 0 },
): IMovementBandCell => ({
  hex,
  mode: 'walk',
  evasion: 0,
  edges: [{ neighbor, kind }],
});

describe('buildBandGeometry', () => {
  const band = buildBandGeometry(board, cells);

  it('tints each on-board cell in its shared movement colour', () => {
    // Six triangles per on-board cell; the off-board cell draws nothing.
    expect(band.tintPositions).toHaveLength(2 * 6 * 9);
    expect(rgbAt(band.tintColours, 0)).toEqual([
      ...hexColourToRgb(HEX_COLORS.movementRangeWalk),
    ]);
    expect(rgbAt(band.tintColours, 18)).toEqual([
      ...hexColourToRgb(HEX_COLORS.movementRangeRun),
    ]);
    const ys = band.tintPositions.filter((_, n) => n % 3 === 1);
    expect(new Set(ys)).toEqual(new Set([BAND_TINT_LIFT]));
  });

  it('strokes contours in the same edge colours as the 2D MovementBands layer', () => {
    const colourOf = (kind: MovementBandEdgeKind) =>
      rgbAt(buildBandGeometry(board, [oneEdge(kind)]).contourColours, 0);
    expect(colourOf('walk')).toEqual([
      ...hexColourToRgb(HEX_COLORS.movementBandWalkEdge),
    ]);
    expect(colourOf('run')).toEqual([
      ...hexColourToRgb(HEX_COLORS.movementBandRunEdge),
    ]);
    expect(colourOf('evasion')).toEqual([
      ...hexColourToRgb(HEX_COLORS.movementBandEvasionEdge),
    ]);
    // Three distinct colours, evasion nearly black.
    expect(
      new Set(
        ['walk', 'run', 'evasion'].map((k) =>
          String(colourOf(k as MovementBandEdgeKind)),
        ),
      ).size,
    ).toBe(3);
    expect(Math.max(...colourOf('evasion'))).toBeLessThan(0.1);
  });

  it('keeps a walk edge inside a run edge on the same side, with a thin evasion edge on the rim above both', () => {
    const hex = { q: 0, r: 0 };
    const neighbor = { q: 1, r: 0 };
    const geometry = buildBandGeometry(board, [
      {
        hex,
        mode: 'walk',
        evasion: 0,
        edges: [
          { neighbor, kind: 'walk' },
          { neighbor, kind: 'run' },
          { neighbor, kind: 'evasion' },
        ],
      },
    ]);
    const [walk, run, evasion] = [0, 1, 2].map((i) => {
      const vs = strip(geometry.contourPositions, i);
      const d = depths(hex, neighbor, vs);
      return {
        outer: Math.max(...d),
        inner: Math.min(...d),
        y: vs[0][1],
      };
    });
    // Run and evasion start on the shared edge; walk sits wholly inside run.
    expect(run.outer).toBeCloseTo(APOTHEM, 5);
    expect(evasion.outer).toBeCloseTo(APOTHEM, 5);
    expect(walk.outer).toBeLessThan(run.inner - 1e-6);
    // Evasion is the thinnest strip and draws above the run strip it edges.
    expect(evasion.outer - evasion.inner).toBeLessThan(run.outer - run.inner);
    expect(evasion.outer - evasion.inner).toBeLessThan(walk.outer - walk.inner);
    expect(evasion.y).toBeGreaterThan(run.y);
    expect(run.y).toBeCloseTo(BAND_CONTOUR_LIFT, 5);
  });

  it('orients a strip onto the shared edge for every neighbour, mitred at the corners', () => {
    const hex = { q: 0, r: 0 };
    for (const kind of ['walk', 'run', 'evasion'] as const) {
      for (const neighbor of hexNeighbors(hex)) {
        const vs = strip(
          buildBandGeometry(board, [oneEdge(kind, hex, neighbor)])
            .contourPositions,
          0,
        );
        const d = depths(hex, neighbor, vs);
        const outer = Math.max(...d);
        const inner = Math.min(...d);
        expect(outer).toBeGreaterThan(inner);
        // Inside the owner cell, parallel to the shared edge.
        expect(outer).toBeLessThanOrEqual(APOTHEM + 1e-9);
        // Every corner lies on a centre-to-corner ray, so strips on
        // neighbouring edges meet in a clean mitre without overlapping.
        const c = hexToWorld(hex);
        for (const [x, , z] of vs) {
          const angle = Math.atan2(z - c.z, x - c.x);
          const sector = angle / (Math.PI / 3);
          expect(Math.abs(sector - Math.round(sector))).toBeLessThan(1e-6);
        }
      }
    }
  });

  it('sits on water surfaces and raised hex tops, seen from either side of a cliff', () => {
    const low = board.byKey.get('0,0')!;
    const high = board.byKey.get('1,0')!;
    const stepped = {
      ...board,
      byKey: new Map(board.byKey).set('1,0', { ...high, topY: 1.2 }),
    };
    // The lower cell owns its edge at the foot of the cliff...
    const foot = buildBandGeometry(stepped, [oneEdge('run')]);
    const footYs = foot.contourPositions.filter((_, n) => n % 3 === 1);
    expect(Math.max(...footYs)).toBeCloseTo(low.topY + BAND_CONTOUR_LIFT, 5);
    // ...and the raised cell owns its edge at the lip, on its own top.
    const lip = buildBandGeometry(stepped, [
      oneEdge('run', { q: 1, r: 0 }, { q: 0, r: 0 }),
    ]);
    const lipYs = lip.contourPositions.filter((_, n) => n % 3 === 1);
    expect(Math.min(...lipYs)).toBeCloseTo(1.2 + BAND_CONTOUR_LIFT, 5);

    const tinted = buildBandGeometry(stepped, [cells[1]]);
    expect(tinted.tintPositions[1]).toBeCloseTo(1.2 + BAND_TINT_LIFT, 5);
    const wet = {
      ...board,
      byKey: new Map(board.byKey).set('0,0', { ...low, waterSurfaceY: 0.4 }),
    };
    expect(buildBandGeometry(wet, [cells[0]]).tintPositions[1]).toBeCloseTo(
      0.4 + BAND_TINT_LIFT,
      5,
    );
    expect(buildBandGeometry(board, [])).toEqual({
      tintPositions: [],
      tintColours: [],
      contourPositions: [],
      contourColours: [],
    });
  });
});
