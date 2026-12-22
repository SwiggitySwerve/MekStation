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
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { barrelAxis } from '../gallery/barrelAxis';
import { resolveAmbiguous } from '../gallery/resolveAmbiguous';
import { supported } from '../gallery/stripCandidates';
import { stripMesh, StripEdits } from '../gallery/stripMesh';

function setup(sign: number, arm: boolean, change = '') {
  const surface = (
    geometry: BufferGeometry,
    material = M.Weapon,
  ): IMiniatureSurface => {
    if (sign < 0) geometry.scale(1, -1, 1);
    return {
      material,
      group: G.Upper,
      positions: Float32Array.from(geometry.getAttribute('position').array),
      normals: Float32Array.from(geometry.getAttribute('normal').array),
      indices: Uint32Array.from(geometry.getIndex()!.array),
    };
  };
  const box = (
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    h: number,
  ) => surface(new BoxGeometry(w, d, h).translate(x, y, z));
  const lathe = (points: number[][], x: number, z: number, paint = M.Armor) =>
    surface(
      new LatheGeometry(
        points.map(([r, y]) => new Vector2(r, y)),
        24,
      ).translate(x, 0, z),
      paint,
    );
  const base = arm ? 12 : 1;
  const tip = arm ? 19 : 10;
  const x = arm ? -16.5 : -10;
  const z = arm ? 32 : 44;
  const backing = arm ? box(x, 9, z, 6, 10, 6) : box(x, 4.8, z, 4, 9.6, 5);
  const shaft = [
    [0, base],
    [1, base],
    [1, tip],
  ];
  if (change !== 'flat') shaft.push([0.55, tip], [0.55, tip - 0.18]);
  shaft.push([0, shaft.at(-1)![1]]);
  const gun = lathe(shaft, x, z, change === 'protected' ? M.Eye : M.Armor);
  const original = [backing, gun];
  const ids = [1];
  if (arm) {
    for (let i = 0; i < 2; i++) {
      const cx = -12 + i;
      ids.push(original.length);
      original.push(
        box(cx, 20, 31.5, 0.92, 1.8, 1.16),
        box(cx, 19, 31.8, 0.8, 0.94, 1.6),
        box(cx, 20.35, change === 'gap' && !i ? 33.4 : 32.7, 0.96, 1.55, 2.3),
      );
    }
    if (change === 'touch') original.push(box(x + 1, 16, z, 0.5, 0.5, 0.5));
  } else {
    const needle = change === 'wide' ? 0.55 : 0.06;
    const offset = change === 'centered' ? 0 : 0.44;
    // Two rings joined into one offset probe. The whole root is supported by the nose.
    const probe = new LatheGeometry(
      [
        [0, 13],
        [1.2, 13],
        [1.2, 16.3],
        [needle, 17],
        [needle, 20],
        [0, 20],
      ].map(([r, y]) => new Vector2(r, y)),
      16,
    );
    const points = probe.getAttribute('position');
    for (let i = 0; i < points.count; i++) {
      if (points.getY(i) < 17) continue;
      points.setX(i, points.getX(i) + offset);
      points.setZ(i, points.getZ(i) + offset);
    }
    ids.push(original.length);
    original.push(
      surface(probe.translate(-7, 0, 37)),
      box(-7, 13, 37, 6, 5, 6),
    );
  }
  const mesh = stripMesh(original, G.Upper);
  const candidates = ids.map((id) => {
    const { lo, hi } = mesh.shells[id];
    return supported(mesh, { kind: 'shell', shell: id, lo, hi }, sign, 48)!;
  });
  expect(candidates.every(Boolean)).toBe(true);
  const location = arm ? L.LEFT_ARM : L.LEFT_TORSO;
  const resolve = () => resolveAmbiguous(mesh, candidates, location, sign);
  return { original, mesh, candidates, location, resolve };
}

describe.each([1, -1])('one measured bore facing %i', (sign) => {
  it.each([true, false])(
    'retains the complete non-weapon assembly, arm %s',
    (arm) => {
      const { original, mesh, candidates, resolve, location } = setup(
        sign,
        arm,
      );
      const chosen = resolve();
      expect(chosen).toBe(candidates[0]);
      expect(barrelAxis(mesh, chosen!, sign)).toBeDefined();
      expect(
        resolveAmbiguous(mesh, [...candidates].reverse(), location, sign),
      ).toBe(chosen);
      const edits = new StripEdits(mesh);
      expect(edits.remove(mesh.shells[chosen!.shell].triangles)).toBe(true);
      expect(edits.apply(original)).toEqual([
        original[0],
        ...original.slice(2),
      ]);
    },
  );

  it.each(['gap', 'touch', 'flat', 'protected'])(
    'rejects a hand with %s evidence',
    (change) => {
      expect(setup(sign, true, change).resolve()).toBeUndefined();
    },
  );

  it.each(['centered', 'wide', 'flat', 'protected'])(
    'rejects a nose with %s evidence',
    (change) => {
      expect(setup(sign, false, change).resolve()).toBeUndefined();
    },
  );

  it('refuses extra contenders, a lone finger, the wrong location or an unverified trim', () => {
    const { mesh, candidates, location } = setup(sign, true);
    const [gun, finger] = candidates;
    expect(
      resolveAmbiguous(mesh, [gun, finger], location, sign),
    ).toBeUndefined();
    expect(
      resolveAmbiguous(mesh, [...candidates, gun], location, sign),
    ).toBeUndefined();
    expect(
      resolveAmbiguous(mesh, candidates, L.LEFT_TORSO, sign),
    ).toBeUndefined();
    expect(
      resolveAmbiguous(
        mesh,
        [{ ...gun, kind: 'trim' }, ...candidates.slice(1)],
        location,
        sign,
      ),
    ).toBeUndefined();
  });
});
