/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { BoxGeometry, ExtrudeGeometry, Path, Shape, Vector3 } from 'three';

import {
  applyFrame,
  frameErrors,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { launcherOutline } from '../gallery/launcherOutline';
import { stripMesh } from '../gallery/stripMesh';

const bores = [
  [-2, -1],
  [-2, 1],
  [0.5, 0],
] as const;
const corners = [
  [-3, -2],
  [3, -2],
  [3, -0.6],
  [1.7, -0.6],
  [1.7, 0.6],
  [3, 0.6],
  [3, 2],
  [-3, 2],
] as const;

/** A yawed, pitched plate, wider at the back. The cutout on the right
 * exposes the flange. The forward perimeter and its three bores are known. */
function fixture(
  sign: number,
  scale: number,
  material = M.Armor,
  openings: readonly (readonly [number, number, number, number])[] = bores.map(
    ([x, z]) => [x, z, 0.55, 0.55],
  ),
  recess = 0,
) {
  const normal = new Vector3(0.15, sign, 0.35).normalize();
  const frame: IFrame = {
    origin: [13, -4, 31],
    forward: normal.toArray(),
    up: new Vector3(0, 0, 1).projectOnPlane(normal).normalize().toArray(),
    scale,
  };
  const ring = new Shape();
  ring.moveTo(...corners[0]);
  for (const [x, z] of corners.slice(1)) ring.lineTo(x, z);
  ring.closePath();
  for (const [x, z, rx, rz] of openings) {
    const opening = new Path();
    opening.absellipse(x, z, rx, rz, 0, Math.PI * 2, true, 0);
    ring.holes.push(opening);
  }
  const geometry = new ExtrudeGeometry(ring, {
    depth: 2,
    bevelEnabled: false,
    curveSegments: 8,
  });
  const p = geometry.getAttribute('position');
  const positions = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = -p.getZ(i),
      z = p.getY(i);
    const flange = y < -1 && Math.abs(x) === 3;
    // A slightly lower bridge between the third bore and the notch.
    const dip = y === 0 && x > -0.2 && x < 2 && Math.abs(z) < 0.7 ? recess : 0;
    positions.set(applyFrame(frame, [flange ? x * 1.5 : x, y - dip, z]), 3 * i);
  }
  const mesh = stripMesh(
    [
      {
        positions,
        normals: new Float32Array(positions.length),
        indices: Uint32Array.from({ length: p.count }, (_, i) => i),
        group: G.Upper,
        material,
      },
    ],
    G.Upper,
  );
  return { mesh, frame };
}

/** The flat plate behind both wells has more surface area than their rim. */
function blindPanel(blocked: boolean) {
  const plate = new Shape();
  plate.moveTo(-2, -1);
  plate.lineTo(2, -1);
  plate.lineTo(2, 1);
  plate.lineTo(-2, 1);
  plate.closePath();
  const coords: number[] = [];
  for (const x of [-1, 1]) {
    const bore = new Path();
    bore.absarc(x, 0, 0.88, 0, Math.PI * 2, true);
    plate.holes.push(bore);
  }
  const plateMesh = new ExtrudeGeometry(plate, {
    depth: 0.4,
    bevelEnabled: false,
    curveSegments: 8,
  });
  const p = plateMesh.getAttribute('position');
  for (let i = 0; i < p.count; i++)
    coords.push(p.getX(i), -p.getZ(i), p.getY(i));
  const back = new BoxGeometry(4, 0.4, 2).translate(0, -0.6, 0).toNonIndexed();
  coords.push(...back.getAttribute('position').array);
  // A thin guard can hide one center from the front even when the bore is intact.
  if (blocked) coords.push(-2, 0, -1, -1, 0, 0.88, -0.12, 0, 0);
  const positions = Float32Array.from(coords);
  return stripMesh(
    [
      {
        positions,
        normals: new Float32Array(positions.length),
        indices: Uint32Array.from(
          { length: positions.length / 3 },
          (_, i) => i,
        ),
        group: G.Upper,
        material: M.Armor,
      },
    ],
    G.Upper,
  );
}

describe('launcherOutline', () => {
  it('separates a bore from the notch without moving the face behind the rim', () => {
    const { mesh, frame } = fixture(1, 1, M.Armor, undefined, 0.002);
    const lip = launcherOutline(mesh, 0, 1, 3)!;
    expect(lip.wells).toHaveLength(3);
    expect(
      new Vector3(...lip.frame.origin).distanceTo(new Vector3(...frame.origin)),
    ).toBeLessThan(0.005);
    expect(lip.outline).toHaveLength(corners.length);
    for (const [x, z] of bores) {
      expect(
        lip.wells!.some(
          (w) =>
            Math.hypot(w.x - x, w.z - z) < 0.015 &&
            Math.abs(w.radius - 0.55) < 0.02,
        ),
      ).toBe(true);
    }
    expect(launcherOutline(mesh, 0, 1, 4)?.wells).toBeUndefined();
  });

  it('finds the measured front lip when the strongest parallel face is the well floor', () => {
    const mesh = blindPanel(false);
    expect(mesh.shells).toHaveLength(1);
    const lip = launcherOutline(mesh, 0, 1, 2)!;
    expect(lip.wells).toHaveLength(2);
    expect(lip.frame.origin[1]).toBeCloseTo(0, 5);
    expect(lip.frame.forward).toEqual([0, 1, 0]);
    for (const x of [-1, 1]) {
      expect(
        lip.wells!.some(
          (w) =>
            Math.hypot(w.x - x, w.z) < 0.01 && Math.abs(w.radius - 0.88) < 0.02,
        ),
      ).toBe(true);
    }
    expect(launcherOutline(mesh, 0, 1, 3)?.wells).toBeUndefined();
  });

  it('does not recover a bore obscured by a guard in front of the well', () => {
    const mesh = blindPanel(true);
    expect(mesh.shells).toHaveLength(1);
    expect(launcherOutline(mesh, 0, 1, 2)?.wells).toBeUndefined();
  });

  it.each([
    [1, 1],
    [-1, 2.25],
    [1, 0.4],
  ])(
    'recovers the artist lip and bore centers at sign %s and scale %s',
    (sign, scale) => {
      const { mesh, frame } = fixture(sign, scale);
      expect(mesh.shells).toHaveLength(1);
      const lip = launcherOutline(mesh, 0, sign, bores.length)!;
      expect(lip).toBeDefined();
      expect(frameErrors(lip.frame)).toEqual([]);
      expect(lip.frame.scale).toBe(1);
      const vector = (p: readonly number[]) => new Vector3().fromArray(p);
      expect(
        vector(lip.frame.origin).distanceTo(vector(frame.origin)),
      ).toBeLessThan(0.025 * scale);
      expect(
        vector(lip.frame.forward).dot(vector(frame.forward)),
      ).toBeGreaterThan(0.99999);
      expect(vector(lip.frame.up).dot(vector(frame.up))).toBeGreaterThan(
        0.99999,
      );
      expect(lip.width / scale).toBeCloseTo(6, 1);
      expect(lip.height / scale).toBeCloseTo(4, 1);
      const polygon = lip.outline;
      expect(new Set(polygon.map((p) => p.join(','))).size).toBe(
        polygon.length,
      );
      const area = polygon.reduce((sum, [x, z], i) => {
        const [nx, nz] = polygon[(i + 1) % polygon.length];
        return sum + (x * nz - z * nx) / 2;
      }, 0);
      expect(area / scale ** 2).toBeCloseTo(22.44, 0);
      for (const [x, z] of corners)
        expect(
          Math.min(
            ...polygon.map(([u, v]) =>
              Math.hypot(x - u / scale, z - v / scale),
            ),
          ),
        ).toBeLessThan(0.06);
      expect(lip.wells).toHaveLength(bores.length);
      for (const [x, z] of bores) {
        const center = lip.wells!.find(
          (w) => Math.hypot(w.x / scale - x, w.z / scale - z) < 0.035,
        );
        expect(center).toBeDefined();
        expect(center!.radius / scale).toBeCloseTo(0.55, 1);
      }
    },
  );

  it('does not invent well locations for a different tube count', () => {
    const { mesh } = fixture(1, 1);
    expect(launcherOutline(mesh, 0, 1, 4)?.wells).toBeUndefined();
  });

  it('keeps circular inserts inside the lip and apart on a coarse, distorted rim', () => {
    const { mesh } = fixture(1, 1, M.Armor, [
      [-2.6, -0.9, 0.34, 0.77],
      [-1, 0.35, 0.7, 0.25],
      [-1, 0.97, 0.7, 0.25],
    ]);
    const lip = launcherOutline(mesh, 0, 1, 3)!;
    expect(lip.wells).toHaveLength(3);
    for (const w of lip.wells!) {
      expect(w.x - w.radius).toBeGreaterThan(-lip.width / 2);
      for (const other of lip.wells!)
        if (other !== w)
          expect(w.radius + other.radius).toBeLessThan(
            Math.hypot(w.x - other.x, w.z - other.z),
          );
    }
  });

  it('declines missing or protected shells and invalid facing', () => {
    const { mesh } = fixture(1, 1);
    expect(launcherOutline(mesh, 4, 1, 3)).toBeUndefined();
    expect(launcherOutline(mesh, 0, 0, 3)).toBeUndefined();
    expect(launcherOutline(fixture(1, 1, M.Eye).mesh, 0, 1, 3)).toBeUndefined();
  });
});
