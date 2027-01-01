import type { IHexTerrain, MapIsometricRotationStep } from '@/types/gameplay';

import { HEX_HEIGHT } from '@/constants/hexMap';
import { TerrainType } from '@/types/gameplay';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import { getMapProjectionTransform, projectMapPoint } from '../projection';
import { hexToPixel, generateHexesInRadius } from '../renderHelpers';
import {
  createTabletopProjection,
  projectTabletopVertex,
  tabletopHeadingDegrees,
} from '../tabletopProjection';

const steps: readonly MapIsometricRotationStep[] = [0, 1, 2, 3, 4, 5];
const origin = { q: 0, r: 0 };
const small = generateHexesInRadius(2);
const terrain = (q: number, r: number, elevation: number): IHexTerrain => ({
  coordinate: { q, r },
  elevation,
  features: [],
});
function fields(...rows: IHexTerrain[]) {
  return new Map(rows.map((t) => [coordToKey(t.coordinate), t]));
}

describe('tabletop projection', () => {
  it('shares the actual affine transform with the camera, independent of the old shear', () => {
    expect(getMapProjectionTransform('tabletop', 1)).toBe(
      'scale(1 0.76) rotate(60)',
    );
    expect(projectMapPoint({ x: 10, y: 20 }, 'tabletop', 0)).toEqual({
      x: 10,
      y: 15.2,
    });
    expect(getMapProjectionTransform('isometric2d', 2)).toBe(
      'matrix(1 0 0.28 0.72 0 0) rotate(120)',
    );
    expect(getMapProjectionTransform('topDown')).toBeUndefined();
    expect(projectMapPoint({ x: 10, y: 20 }, 'topDown')).toEqual({
      x: 10,
      y: 20,
    });
    // A flat board that lies turned is neither sheared nor foreshortened.
    expect(getMapProjectionTransform('topDown', 1)).toBe('rotate(60)');
    const turned = projectMapPoint({ x: 10, y: 20 }, 'topDown', 1);
    expect(turned.x).toBeCloseTo(5 - 10 * Math.sqrt(3), 8);
    expect(turned.y).toBeCloseTo(10 + 5 * Math.sqrt(3), 8);
  });
  it.each(steps)(
    'keeps world up vertical and the lifted hit point registered at heading %d',
    (step) => {
      const board = createTabletopProjection(
        small,
        fields(terrain(-1, 1, -1), terrain(0, 0, 2)),
        step,
      );
      expect(board.levelHeight).toBeCloseTo(22 / 3, 8);
      for (const h of small) {
        const top = projectMapPoint(board.center(h), 'tabletop', step);
        const flat = projectMapPoint(hexToPixel(h), 'tabletop', step);
        expect(top.x).toBeCloseTo(flat.x, 8);
        expect(top.y).toBeCloseTo(flat.y - board.lift(h), 8);
        expect(board.screen(h).x).toBeCloseTo(top.x, 8);
        expect(board.screen(h).y).toBeCloseTo(top.y, 8);
      }
      expect(board.screen(origin).y).toBeCloseTo(-44 / 3, 8);
      expect(board.lift({ q: -1, r: 1 })).toBeCloseTo(-22 / 3, 8);
      expect(projectTabletopVertex(0, 0, 32, step).y).toBeCloseTo(
        -32 * Math.sqrt(1 - 0.76 ** 2),
        8,
      );
    },
  );
  it.each(steps)(
    'points the overhead arrow at all six axial neighbours after a camera turn of %d',
    (step) => {
      hexNeighbors(origin).forEach((hex, facing) => {
        const p = projectMapPoint(hexToPixel(hex), 'tabletop', step);
        const a = (tabletopHeadingDegrees(facing, step) * Math.PI) / 180;
        expect(Math.sin(a)).toBeCloseTo(p.x / Math.hypot(p.x, p.y), 8);
        expect(-Math.cos(a)).toBeCloseTo(p.y / Math.hypot(p.x, p.y), 8);
      });
    },
  );
  it('preserves gradual slopes on a broad map, excluding terrain outside the actual radius', () => {
    const hexes = generateHexesInRadius(14);
    const rows = hexes.map(({ q, r }) => terrain(q, r, q));
    const board = createTabletopProjection(
      hexes,
      fields(...rows, terrain(15, 0, -70)),
      0,
    );
    expect(board.levelHeight).toBe(12);
  });
  it.each(steps)(
    'gives a one-level hollow the same readable step as a hill in view %d',
    (step) => {
      const near = hexNeighbors(origin)[(9 - step) % 6];
      const far = hexNeighbors(origin)[(6 - step) % 6];
      const board = createTabletopProjection(
        small,
        fields(terrain(near.q, near.r, 1), terrain(far.q, far.r, -1)),
        step,
      );
      expect(board.lift(near)).toBe(12);
      expect(board.lift(far)).toBe(-12);
      expect(board.baseClearance(far)).toBeCloseTo(
        (0.76 * HEX_HEIGHT) / 2 - 12,
      );
      expect(board.screen(near).y - board.screen(far).y).toBeCloseTo(
        2 * (0.76 * HEX_HEIGHT - 12),
      );
    },
  );
  it.each(steps)(
    'caps the steepest real cliff globally without hiding a centre in view %d',
    (step) => {
      const forward = hexNeighbors(origin)[(9 - step) % 6];
      const board = createTabletopProjection(
        small,
        fields(terrain(0, 0, -2), terrain(forward.q, forward.r, 3)),
        step,
      );
      expect(board.levelHeight).toBeCloseTo(4.4);
      expect(board.baseClearance(origin)).toBeCloseTo(
        (0.76 * HEX_HEIGHT) / 2 - 22,
      );
      expect(board.baseClearance(forward)).toBeCloseTo((0.76 * HEX_HEIGHT) / 2);
      expect(board.screen(forward).y - board.screen(origin).y).toBeCloseTo(
        0.76 * HEX_HEIGHT - 22,
      );
    },
  );
  it('never treats a tower as raised ground', () => {
    const tower = {
      ...terrain(0, 0, 0),
      features: [{ type: TerrainType.Building, level: 4 }],
    };
    const board = createTabletopProjection(small, fields(tower), 0);
    expect(board.lift(origin)).toBe(0);
  });
});
