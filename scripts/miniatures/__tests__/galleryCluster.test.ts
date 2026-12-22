/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import {
  BoxGeometry,
  LatheGeometry,
  Vector2,
  type BufferGeometry,
} from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { barrelAxis } from '../gallery/barrelAxis';
import { barrelShells, supported } from '../gallery/stripCandidates';
import { clusteredBarrels } from '../gallery/stripCluster';
import { stripMesh, StripEdits } from '../gallery/stripMesh';

const height = 50;

function cluster(sign: number, change = '') {
  const surface = (
    geometry: BufferGeometry,
    material = M.Weapon,
  ): IMiniatureSurface => {
    if (sign < 0) geometry.rotateX(Math.PI);
    return {
      material,
      group: G.Upper,
      positions: Float32Array.from(geometry.getAttribute('position').array),
      normals: Float32Array.from(geometry.getAttribute('normal').array),
      indices: Uint32Array.from(geometry.getIndex()!.array),
    };
  };
  const box = (w: number, d: number, y: number) =>
    surface(new BoxGeometry(w, d, w).translate(0, y, 0), M.Armor);
  const backing = box(5, 4, 8);
  const housing = box(4.3, 5.4, 12.4);
  const tubes = [0, 1, 2].map((i) => {
    const angle = (i * Math.PI * 2) / 3;
    const radius = 0.96;
    const base = change === 'short' && i === 1 ? 10.5 : 9.4;
    const outline = [
      [0, base],
      [radius, base],
      [radius, 16.1],
    ];
    if (change !== 'flat' || i !== 1) outline.push([0.55, 16.1], [0.55, 15.9]);
    outline.push([0, outline.at(-1)![1]]);
    const tube = new LatheGeometry(
      outline.map(([r, y]) => new Vector2(r, y)),
      24,
    );
    tube.translate(1.04 * Math.cos(angle), 0, 1.04 * Math.sin(angle));
    return surface(tube, change === 'protected' && i === 1 ? M.Eye : M.Weapon);
  });
  const extras =
    change === 'attached'
      ? [surface(new BoxGeometry(0.2, 0.4, 1).translate(1.95, 15.5, 0))]
      : [];
  const original = [backing, housing, ...tubes, ...extras];
  const mesh = stripMesh(original, G.Upper);
  const pieces = mesh.shells
    .filter((s) => !s.triangles.some((t) => mesh.protectedFaces.has(t)))
    .map((s) => ({ kind: 'shell' as const, shell: s.id, lo: s.lo, hi: s.hi }));
  const barrels = barrelShells(mesh, pieces, sign, height);
  const candidates = barrels.flatMap(
    (p) => supported(mesh, p, sign, height) ?? [],
  );
  return {
    original,
    mesh,
    barrels,
    candidates,
    resolve: (count = 3) =>
      clusteredBarrels(mesh, candidates, barrels, count, sign, height),
  };
}

describe.each([1, -1])(
  'three independent emitters through one shroud, facing %i',
  (sign) => {
    it('removes just the tubes and measures the retaining face for each bore', () => {
      const { mesh, original, resolve } = cluster(sign);
      const tubes = resolve();
      expect(tubes).toHaveLength(3);
      const edits = new StripEdits(mesh);
      const points = tubes!.map((c) => {
        const axis = barrelAxis(mesh, c, sign)!;
        expect(axis.reach).toBeCloseTo(1, 4);
        expect(c.center[1]).toBeCloseTo(sign * 15.1, 4);
        expect(edits.remove(mesh.shells[c.shell].triangles)).toBe(true);
        return c.center;
      });
      expect(new Set(points.map((p) => p.join(','))).size).toBe(3);
      const remaining = edits.apply(original);
      expect(remaining).toEqual(original.slice(0, 2));
    });

    it('reconciles a candidate list containing just the shroud or one exposed lip', () => {
      const { barrels, candidates, mesh } = cluster(sign);
      const shroud = candidates.find((c) => c.width > 4)!;
      const lip = candidates.find((c) => c.support === shroud.shell)!;
      for (const visible of [[shroud], [lip, shroud]]) {
        const tubes = clusteredBarrels(mesh, visible, barrels, 3, sign, height);
        expect(tubes?.map((t) => t.support)).toEqual([
          shroud.shell,
          shroud.shell,
          shroud.shell,
        ]);
      }
    });

    it('requires the whole cluster and no competing stock candidate', () => {
      const { resolve, barrels, candidates, mesh } = cluster(sign);
      expect(resolve(2)).toBeUndefined();
      expect(resolve(4)).toBeUndefined();
      expect(
        clusteredBarrels(
          mesh,
          [...candidates, { ...candidates[0], kind: 'trim' }],
          barrels,
          3,
          sign,
          height,
        ),
      ).toBeUndefined();
    });

    it.each(['flat', 'short', 'protected', 'attached'])(
      'leaves an ambiguous %s tube untouched',
      (change) => {
        expect(cluster(sign, change).resolve()).toBeUndefined();
      },
    );
  },
);
