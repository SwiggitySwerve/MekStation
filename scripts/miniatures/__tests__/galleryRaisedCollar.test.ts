/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { LatheGeometry, Vector2 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { barrelAxis, barrelFaces } from '../gallery/barrelAxis';
import { barrelAxesAgree } from '../gallery/barrels';
import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { sliceHardware, supported } from '../gallery/stripCandidates';
import {
  galleryBounds,
  stripMesh,
  type IStripMesh,
} from '../gallery/stripMesh';

function collar(mesh: IStripMesh, depth: number, height: number, x = 0) {
  const layer = sliceHardware(
    mesh,
    depth,
    1,
    new Uint8Array(mesh.shells.length).fill(1),
  );
  const parts = layer.filter((p) => p.lo[0] < x && p.hi[0] > x);
  expect(parts).toHaveLength(1);
  const c = supported(mesh, { ...parts[0], kind: 'trim' }, 1, height);
  expect(c).toBeDefined();
  return c!;
}

/** Canted sleeve emerging from a wide arm plate. The first two sampling
 * planes lie on a raised flange, offset from the actual center line. */
function fixture(shape: 'open' | 'flat' | 'bent' | 'crooked' = 'open') {
  const floor = shape === 'flat' ? 6 : 5.8;
  const outline = [
    [0, -3],
    [2.5, -3],
    [2.5, -0.2],
    [1, -0.2],
    [1, 0.3],
    [1, 0.4],
    [1, 1.55],
    [1, 1.6],
    [1, 5.5],
    [0.75, 6],
    [0.58, 6],
    [0.58, floor],
    [0, floor],
  ];
  const g = new LatheGeometry(
    outline.map(([r, y]) => new Vector2(r, y)),
    24,
  );
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const depth = p.getY(i);
    if (depth > 0.35 && depth < 1.58)
      p.setZ(i, p.getZ(i) * 1.18 + (shape === 'crooked' ? 0.4 : 0.12));
    if (shape === 'bent' && depth === 6 && p.getX(i) > 0.74)
      p.setY(i, depth - 0.04);
  }
  g.rotateX(0.016).rotateZ(-0.005);
  const mesh = stripMesh(
    [
      {
        group: G.Upper,
        material: M.Armor,
        positions: Float32Array.from(p.array),
        normals: Float32Array.from(g.getAttribute('normal').array),
        indices: Uint32Array.from(g.index!.array),
      },
    ],
    G.Upper,
  );
  return { mesh, c: collar(mesh, 0, 10) };
}

it('takes aim from the recessed rim and returns to the original trim', () => {
  const { mesh, c } = fixture();
  const axis = barrelAxis(mesh, c, 1);
  expect(axis).toBeDefined();
  expect(axis!.frame.forward[0]).toBeCloseTo(0.005, 4);
  expect(axis!.frame.forward[2]).toBeCloseTo(0.016, 4);
  expect(axis!.reach).toBeCloseTo(6, 4);
  expect(axis!.height).toBeCloseTo(2, 3);
  expect(applyFrame(axis!.frame, [0, -axis!.reach, 0])[1]).toBeCloseTo(0, 6);
});

it.each(['flat', 'bent', 'crooked'] as const)(
  'refuses a raised collar with a %s profile',
  (shape) => {
    const { mesh, c } = fixture(shape);
    expect(barrelAxis(mesh, c, 1)).toBeUndefined();
  },
);

it('requires the real collar and the unprotected source faces', () => {
  const { mesh, c } = fixture();
  expect(barrelAxis(mesh, { ...c, ring: undefined }, 1)).toBeUndefined();
  expect(barrelAxis(mesh, { ...c, center: [1, 0, 0] }, 1)).toBeUndefined();
  const protectedFaces = new Set(mesh.shells[c.shell].triangles);
  expect(barrelAxis({ ...mesh, protectedFaces }, c, 1)).toBeUndefined();
});

itWithModels(
  'recovers the same canted ASN-22 forearm bore on both original cuts',
  () => {
    const {
      jobs: [job],
      directory,
    } = readGalleryJobs(['assassin-asn-21']);
    const asset = job.body.models.find((m) => m.id === 'assassin-asn-22')!;
    const observe = (level: 'studio' | 'board') => {
      const original = readGalleryLevel(asset, level, directory);
      const mesh = stripMesh(original, G.Upper);
      const c = collar(mesh, 6.006, galleryBounds(original).height, 13.34);
      expect(barrelFaces(mesh, c, 1)).toHaveLength(
        level === 'studio' ? 1424 : 309,
      );
      const axis = barrelAxis(mesh, c, 1);
      expect(axis).toBeDefined();
      expect(axis!.frame.forward[0]).toBeCloseTo(0.0052, 3);
      expect(axis!.frame.forward[2]).toBeCloseTo(0.0163, 4);
      expect(applyFrame(axis!.frame, [0, -axis!.reach, 0])[1]).toBeCloseTo(
        6.006,
        6,
      );
      return axis!;
    };
    const studio = observe('studio');
    const board = observe('board');
    expect(barrelAxesAgree(studio, board)).toBe(true);
    expect(studio.frame.origin[2]).toBeCloseTo(34.63746, 4);
    expect(studio.reach).toBeCloseTo(11.20416, 4);
  },
);
