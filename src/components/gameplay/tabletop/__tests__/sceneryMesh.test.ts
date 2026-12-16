/** @spec openspec/specs/tactical-map-interface/spec.md */
import type { MapIsometricRotationStep } from '@/types/gameplay';

import {
  buildingFaces,
  blockFaces,
  footprintShadow,
  sceneryDepth,
  type ISceneryFace,
} from '../sceneryMesh';
import {
  SceneryPropKind,
  type ISceneryBlock,
  type ISceneryBuilding,
  type SceneryRoof,
} from '../sceneryModel';

const steps: readonly MapIsometricRotationStep[] = [0, 1, 2, 3, 4, 5];

function parse(points: string): { x: number; y: number }[] {
  return points
    .trim()
    .split(/\s+/)
    .map((pair) => {
      const [x, y] = pair.split(',').map(Number);
      return { x, y };
    });
}

function signedArea(points: string): number {
  const p = parse(points);
  let sum = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

function house(roof: SceneryRoof, yaw = 0.4): ISceneryBuilding {
  return {
    kind: SceneryPropKind.Building,
    x: 4,
    y: -3,
    radius: 7,
    width: 11,
    depth: 8,
    height: 9,
    yaw,
    roof,
    roofRise: roof === 'flat' ? 0 : 4,
    wallTone: 1,
    roofTone: 2,
    windows: 2,
    variant: 1,
  };
}

const solids = (faces: readonly ISceneryFace[]) =>
  faces.filter((face) => face.kind === 'wall' || face.kind === 'roof');

describe('tabletop scenery mesh', () => {
  it.each(steps)(
    'emits only camera-facing facets with one screen winding at heading %d',
    (step) => {
      for (const roof of ['gable', 'hip', 'flat', 'shed'] as SceneryRoof[]) {
        for (const yaw of [0, 0.4, 1.1, 2.5]) {
          const faces = solids(buildingFaces(house(roof, yaw), step));
          expect(faces.length).toBeGreaterThanOrEqual(2);
          for (const face of faces) {
            expect(signedArea(face.points)).toBeGreaterThan(0);
          }
        }
      }
    },
  );

  it.each(steps)('keeps buildings optically upright at heading %d', (step) => {
    const faces = buildingFaces(house('gable'), step);
    const ys = faces.flatMap((face) => parse(face.points).map((p) => p.y));
    const xs = faces.flatMap((face) => parse(face.points).map((p) => p.x));
    const groundShadow = parse(footprintShadow(house('gable'), step));
    const groundBottom = Math.max(...groundShadow.map((p) => p.y));
    // The model rises above its footprint on screen by height x vertical.
    expect(groundBottom - Math.min(...ys)).toBeGreaterThan(13 * 0.6);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(20);
  });

  it('lights roofs brightest and darkens facets turned from the light', () => {
    const faces = buildingFaces(house('flat', 0), 0);
    const roof = faces.find((face) => face.kind === 'roof');
    const walls = faces.filter((face) => face.kind === 'wall');
    expect(roof).toBeDefined();
    expect(walls.length).toBe(1);
    expect(roof!.brightness).toBeGreaterThan(walls[0].brightness);
    const turned = buildingFaces(house('flat', -0.5), 0).filter(
      (face) => face.kind === 'wall',
    );
    expect(turned).toHaveLength(2);
    expect(new Set(turned.map((face) => face.fill)).size).toBe(2);
  });

  it('places a few windows only on visible walls', () => {
    for (const step of steps) {
      const faces = buildingFaces(house('hip'), step);
      const windows = faces.filter((face) => face.kind === 'window');
      expect(windows.length).toBeGreaterThan(0);
      expect(windows.length).toBeLessThanOrEqual(5);
    }
  });

  it('draws plain blocks with a lit top', () => {
    const chunk: ISceneryBlock = {
      kind: SceneryPropKind.Block,
      x: 0,
      y: 0,
      radius: 4,
      width: 6,
      depth: 3,
      height: 3,
      yaw: 0.2,
      tone: 1,
      variant: 0,
    };
    const faces = blockFaces(chunk, 2);
    expect(faces.some((face) => face.kind === 'roof')).toBe(true);
    expect(faces.every((face) => signedArea(face.points) > 0)).toBe(true);
  });

  it('sorts nearer props later at every heading', () => {
    for (const step of steps) {
      const values = [
        { x: 0, y: -20 },
        { x: 0, y: 20 },
        { x: -20, y: 0 },
        { x: 20, y: 0 },
      ].map((p) => sceneryDepth(p, step));
      expect(new Set(values).size).toBe(4);
    }
    expect(sceneryDepth({ x: 0, y: 20 }, 0)).toBeGreaterThan(
      sceneryDepth({ x: 0, y: -20 }, 0),
    );
    expect(sceneryDepth({ x: 0, y: 20 }, 3)).toBeLessThan(
      sceneryDepth({ x: 0, y: -20 }, 3),
    );
  });
});
