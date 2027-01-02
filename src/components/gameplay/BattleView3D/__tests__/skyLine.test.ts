import * as THREE from 'three';

import type { IHexTerrain } from '@/types/gameplay';

import { type IBoardSize, boardHexes } from '@/utils/gameplay/boardShape';

import { MAX_POLAR, ORBIT_FOV } from '../battleView3d.model';
import { buildBoard3D, hexToWorld, landEnd } from '../boardGeometry';
import { skyLine } from '../skyLine';

const boardOf = (size: IBoardSize, north = 0) =>
  buildBoard3D(
    0,
    boardHexes(size).map(
      (coordinate): IHexTerrain => ({
        coordinate,
        elevation: coordinate.r < 0 ? north : 0,
        features: [],
      }),
    ),
  );

function cameraAt(
  azimuth: number,
  tilt: number,
  radius = 60,
  at = { x: 0, y: 0, z: 0 },
) {
  const camera = new THREE.PerspectiveCamera(ORBIT_FOV, 1.6, 0.5, 600);
  camera.position.set(
    at.x + radius * Math.sin(tilt) * Math.sin(azimuth),
    at.y + radius * Math.cos(tilt),
    at.z + radius * Math.sin(tilt) * Math.cos(azimuth),
  );
  camera.lookAt(at.x, at.y, at.z);
  camera.updateMatrixWorld();
  return camera;
}
const lineOf = (
  board: ReturnType<typeof boardOf>,
  camera: THREE.PerspectiveCamera,
) => skyLine(camera, board.beyond.supports, landEnd(board));

const TURNS = Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12);

describe('where the sky begins', () => {
  it.each<[string, IBoardSize]>([
    ['hexagon', { radius: 8, halfWidth: undefined }],
    ['long map', { radius: 14, halfWidth: 7 }],
    ['wide map', { radius: 7, halfWidth: 14 }],
  ])('lies past the edge of a %s at every turn', (_, size) => {
    const board = boardOf(size);
    for (const turn of TURNS)
      for (const tilt of [0.55, 0.9, 1.35]) {
        const camera = cameraAt(turn, tilt);
        const { from, end } = lineOf(board, camera);
        const highest = board.hexes.reduce((most, hex) => {
          const { x, z } = hexToWorld(hex.coordinate);
          return Math.max(most, new THREE.Vector3(x, 0, z).project(camera).y);
        }, -Infinity);
        expect(from).toBeGreaterThan(highest);
        expect(end).toBeGreaterThan(from);
      }
  });

  it.each([
    ['one hill', (q: number, r: number) => (q > 3 && r < 0 ? 12 : 0)],
    ['a slope', (_q: number, r: number) => Math.round((10 - r) * 0.8)],
    ['a flank', (q: number, r: number) => Math.max(0, 2 * q + r)],
    ['a pit', (q: number, r: number) => (Math.abs(q) + Math.abs(r)) >> 1],
  ])('fades upward and never in a line from anywhere over %s', (_, level) => {
    const board = buildBoard3D(
      0,
      boardHexes({ radius: 10, halfWidth: 14 }).map((coordinate) => ({
        coordinate,
        elevation: level(coordinate.q, coordinate.r),
        features: [],
      })),
    );
    const landEnds = landEnd(board);
    let below = 0;
    let least = Infinity;
    for (const { world, topY } of board.hexes.filter((_hex, i) => i % 23 === 0))
      for (const y of [0, topY])
        for (const turn of TURNS)
          for (const tilt of [0.25, 0.6, 0.9, 1.2, MAX_POLAR])
            for (const far of [6, 15, 40, 120]) {
              const camera = cameraAt(turn, tilt, far, { ...world, y });
              const line = skyLine(camera, board.beyond.supports, landEnds);
              if (line.floor > camera.position.y) below++;
              least = Math.min(least, line.end - line.from);
            }
    expect(least).toBeGreaterThan(0.05);
    // The cameras that once turned the fade round are among them.
    expect(below).toBeGreaterThan(20);
  });

  it('is in the opening picture of a desktop, and not in one from above', () => {
    const board = boardOf({ radius: 8, halfWidth: undefined });
    expect(lineOf(board, cameraAt(0, 0.9)).end).toBeLessThan(1);
    for (const far of [60, 150])
      expect(lineOf(board, cameraAt(0, 0.25, far)).end).toBeGreaterThan(1);
  });

  it('follows the height of the land ahead, not that behind', () => {
    const size = { radius: 8, halfWidth: 8 };
    const level = lineOf(boardOf(size), cameraAt(0, 1.2));
    const north = boardOf(size, 6);
    expect(lineOf(north, cameraAt(0, 1.2)).end).toBeGreaterThan(level.end);
    expect(lineOf(north, cameraAt(Math.PI, 1.2)).floor).toBeLessThan(
      lineOf(north, cameraAt(0, 1.2)).floor - 1,
    );
  });
});
