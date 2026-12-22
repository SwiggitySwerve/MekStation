/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry, ExtrudeGeometry, Path, Shape } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { stripMesh, StripEdits } from '../gallery/stripMesh';

function block(x: number, y: number, w: number, d: number): IMiniatureSurface {
  const geo = new BoxGeometry(w, d, d).translate(x, y, 0);
  return {
    positions: Float32Array.from(geo.getAttribute('position').array),
    normals: Float32Array.from(geo.getAttribute('normal').array),
    indices: Uint32Array.from(geo.index!.array),
    group: G.Upper,
    material: M.Armor,
  };
}

const arms = [block(-2.2, 0, 2.5, 4), block(2.2, 0, 2.5, 4)];
const strut = block(0, 0, 3, 0.8);
const spare = block(0, 1.2, 3, 0.7);

function parts(...source: IMiniatureSurface[]) {
  const mesh = stripMesh(source, G.Upper);
  expect(mesh.shells).toHaveLength(source.length);
  const edits = new StripEdits(mesh);
  return {
    remove: (...ids: number[]) =>
      edits.remove(ids.flatMap((id) => mesh.shells[id].triangles)),
    intact: () => expect(edits.apply(source)).toBe(source),
    remaining: () => edits.apply(source).length,
  };
}

describe('retained shell support during weapon removal', () => {
  it('rejects removal of a structural bridge without committing a partial edit', () => {
    const body = parts(...arms, strut);
    expect(body.remove(2)).toBe(false);
    body.intact();
    expect(body.remove(1, 2)).toBe(true);
    expect(body.remaining()).toBe(1);
  });

  it('can use a real alternate support once, never after its removal', () => {
    const body = parts(...arms, strut, spare);
    expect(body.remove(2)).toBe(true);
    expect(body.remove(3)).toBe(false);
    expect(body.remaining()).toBe(3);
    const both = parts(...arms, strut, spare);
    expect(both.remove(2, 3)).toBe(false);
    both.intact();
  });

  it('checks a connected assembly together, even if neither half touches both arms', () => {
    const body = parts(
      ...arms,
      block(-0.7, 0, 1.8, 0.8),
      block(0.7, 0, 1.8, 0.6),
    );
    expect(body.remove(2, 3)).toBe(false);
    body.intact();
  });

  it('ignores disconnected islands, including bounding boxes that overlap without surface contact', () => {
    const internal = block(0, 0, 0.3, 0.3);
    const body = parts(
      ...arms,
      strut,
      internal,
      block(15, 0, 3, 4),
      block(13.4, 0, 0.5, 0.5),
    );
    expect(body.remove(1, 2, 5)).toBe(true);
    expect(body.remaining()).toBe(3);
  });

  it('retains the rear collar fully embedded inside a solid forearm', () => {
    const body = parts(
      block(0, 0, 6, 5),
      block(0, 1, 1, 1.6),
      block(0, 3, 0.5, 4),
    );
    expect(body.remove(2)).toBe(true);
    expect(body.remaining()).toBe(2);
  });

  it.each(['outward', 'inward', 'conflicting', 'late conflict'])(
    'requires consistent outward crossings from every insert vertex in a doubled casing (%s)',
    (mode) => {
      // These layers share the four corners at x = -3. Each exit from
      // the buried collar hits both layers of the same connected shell.
      const outer = block(0, 0, 6, 5);
      const inner = block(-0.5, 0, 5, 5);
      if (mode === 'inward') outer.indices.reverse();
      if (mode === 'inward' || mode === 'conflicting') inner.indices.reverse();
      // Only a later corner of the insert sees this reversed +X face.
      if (mode === 'late conflict') inner.indices.subarray(3, 6).reverse();
      const [casing] = merge([outer, inner]);
      const body = parts(casing, block(0, 1, 1, 1.6), block(0, 3, 0.5, 4));
      expect(body.remove(2)).toBe(mode === 'outward');
      if (mode === 'outward') expect(body.remaining()).toBe(2);
      else body.intact();
    },
  );

  it('recognizes an embedded collar regardless of source order and other casing contacts', () => {
    const insert = block(0, 1, 1, 1.6);
    const housing = block(0, 0, 6, 5);
    const rim = block(0, 3, 1.4, 1.3);
    const gun = block(0, 3, 0.5, 4);
    for (const order of [
      [insert, housing, rim],
      [rim, housing, insert],
    ]) {
      const body = parts(...order, gun);
      expect(body.remove(3)).toBe(true);
      expect(body.remaining()).toBe(3);
    }
  });

  it('does not count the empty interior of an open tube as solid backing', () => {
    const ring = new Shape();
    ring.absarc(0, 0, 3, 0, Math.PI * 2, false);
    const hole = new Path();
    hole.absarc(0, 0, 1.5, 0, Math.PI * 2, true);
    ring.holes.push(hole);
    const geo = new ExtrudeGeometry(ring, {
      depth: 3,
      bevelEnabled: false,
    }).translate(0, 0, -1.5);
    const points = geo.getAttribute('position');
    const casing = {
      ...block(0, 0, 1, 1),
      positions: Float32Array.from(points.array),
      normals: Float32Array.from(geo.getAttribute('normal').array),
      indices: Uint32Array.from({ length: points.count }, (_, i) => i),
    };
    const body = parts(casing, block(0, 0, 0.9, 1), block(0, 0, 5, 0.4));
    expect(body.remove(2)).toBe(false);
    body.intact();
  });

  itWithModels(
    'keeps the Shugenja 8H breech inside its layered left arm when the PPC comes off',
    () => {
      const {
        jobs: [job],
        directory,
      } = readGalleryJobs(['shugenja-sja-7d']);
      const asset = job.body.models.find((m) => m.id === 'shugenja-sja-8h')!;
      for (const level of ['studio', 'board'] as const) {
        const source = readGalleryLevel(asset, level, directory);
        const mesh = stripMesh(source, G.Upper);
        const barrel = mesh.shells[level === 'studio' ? 9 : 10];
        const breech = mesh.shells[barrel.id - 1];
        expect(barrel.triangles).toHaveLength(level === 'studio' ? 355 : 75);
        expect(breech.triangles).toHaveLength(level === 'studio' ? 282 : 182);
        const edits = new StripEdits(mesh);
        expect(edits.remove(barrel.triangles)).toBe(true);
        const retained = stripMesh(edits.apply(source), G.Upper);
        expect(retained.indices.length).toBe(
          mesh.indices.length - 3 * barrel.triangles.length,
        );
        expect(
          retained.shells.some(
            (s) =>
              s.lo.every(
                (x, i) => x === breech.lo[i] && s.hi[i] === breech.hi[i],
              ) && s.triangles.length === breech.triangles.length,
          ),
        ).toBe(true);
      }
    },
  );

  itWithModels(
    'preserves the Cossack arm supports even if a detector requests the whole chest',
    () => {
      const {
        jobs: [job],
        directory,
      } = readGalleryJobs(['cossack-c-sk1']);
      const asset = job.body.models.find((m) => m.id === 'cossack-standing')!;
      for (const level of ['studio', 'board'] as const) {
        const source = readGalleryLevel(asset, level, directory);
        const mesh = stripMesh(source, G.Upper);
        const chest = mesh.shells[58];
        expect(chest.triangles.some((t) => mesh.protectedFaces.has(t))).toBe(
          false,
        );
        const edits = new StripEdits(mesh);
        expect(edits.remove(chest.triangles)).toBe(false);
        expect(edits.apply(source)).toBe(source);
      }
    },
  );
});
