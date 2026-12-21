/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IBarrelFit } from '../../miniatureHierarchy/hardpoints';
import type { IMiniatureSurface } from '../format';
import type { ModuleStyle } from '../weapons';

import { MechPartGroup as G } from '../../tabletop/mechKitParts';
import { sculptFittedBarrel } from '../fitBarrel';
import { groupBounds, surfaceDigest } from '../surfaces';
import { LEVELS, sculpt, surfaces } from '../weaponGeometry';
import { sculptModule } from '../weapons';

// A plane through a long, straight barrel need not contain any vertices.
// Intersect its triangles to measure the actual outside diameter there.
function spanAt(mesh: readonly IMiniatureSurface[], y: number, axis: 0 | 2) {
  let lo = Infinity,
    hi = -Infinity;
  for (const { positions, indices } of mesh) {
    for (let i = 0; i < indices.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const a = 3 * indices[i + k],
          b = 3 * indices[i + ((k + 1) % 3)];
        const ya = positions[a + 1],
          yb = positions[b + 1];
        if (y < Math.min(ya, yb) || y >= Math.max(ya, yb)) continue;
        const v =
          positions[a + axis] +
          ((positions[b + axis] - positions[a + axis]) * (y - ya)) / (yb - ya);
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
  }
  expect(hi).toBeGreaterThan(lo);
  return hi - lo;
}

const long = { width: 2.4, height: 1.9, front: 7 };
const guns = [
  'ppc.plasma.s2',
  'laser.er.s3',
  'ppc.light.s1',
  'ppc.s2',
] as const;

describe.each(LEVELS)('fitting a single printed barrel on %s', (level) => {
  function compare(style: ModuleStyle, fit: IBarrelFit) {
    const native = surfaces(
      sculpt(level, (f) => sculptModule(f, style)),
      G.Lower,
    );
    const { lo, hi } = groupBounds(native, G.Lower);
    const sx = fit.width / (hi[0] - lo[0]),
      sy = fit.front / hi[1],
      sz = fit.height / (hi[2] - lo[2]);
    const uniform = surfaces(
      sculpt(level, (f) =>
        sculptModule(
          f.map('uniform', ([x, y, z]) => [x * sx, y * sy, z * sz]),
          style,
        ),
      ),
      G.Lower,
    );
    const fitted = surfaces(
      sculpt(level, (f) => sculptFittedBarrel(f, style, fit, native, G.Lower)),
      G.Lower,
    );
    return { uniform, fitted };
  }

  it.each(guns)(
    'fills the shaft and muzzle of %s without enlarging the plug',
    (style) => {
      const { uniform, fitted } = compare(style, long);
      for (const axis of [0, 2] as const) {
        const at = (mesh: readonly IMiniatureSurface[], t: number) =>
          spanAt(mesh, t * long.front, axis);
        expect(at(fitted, 0.08)).toBeCloseTo(at(uniform, 0.08), 5);
        for (const t of [0.65, 0.9]) {
          const gain = at(fitted, t) / at(uniform, t);
          expect(gain).toBeGreaterThan(1.1);
          expect(gain).toBeLessThan(1.65);
        }
      }
    },
  );

  it('leaves a flush torso lens alone', () => {
    const { uniform, fitted } = compare('laser.er.s2', {
      width: 1.6,
      height: 1.6,
      front: 1.1,
    });
    expect(surfaceDigest(fitted)).toBe(surfaceDigest(uniform));
  });

  it('fits both heavy-flamer side tanks into a long rectangular socket without shortening the bell', () => {
    const { uniform, fitted } = compare('flamer.heavy.s2', long);
    for (const fraction of [0.12, 0.36]) {
      for (const axis of [0, 2] as const)
        expect(spanAt(fitted, fraction * long.front, axis)).toBeCloseTo(
          spanAt(uniform, fraction * long.front, axis),
          5,
        );
    }
    expect(groupBounds(fitted, G.Lower).hi[1]).toBeCloseTo(long.front, 5);
  });

  it.each([
    ...guns,
    'gauss.improved-heavy.s3',
    'flamer.heavy.s2',
    'rotary.s1.r5',
  ] as const)(
    'keeps the full envelope, paint, detail and unit normals of %s',
    (style) => {
      const { uniform, fitted } = compare(style, long);
      const before = groupBounds(uniform, G.Lower),
        after = groupBounds(fitted, G.Lower);
      for (const side of ['lo', 'hi'] as const)
        for (let i = 0; i < 3; i++)
          expect(after[side][i]).toBeCloseTo(before[side][i], 5);
      const detail = (s: IMiniatureSurface) => [s.material, s.indices.length];
      expect(fitted.map(detail)).toEqual(uniform.map(detail));
      let error = 0;
      for (const { normals } of fitted)
        for (let i = 0; i < normals.length; i += 3) {
          error = Math.max(
            error,
            Math.abs(
              1 - Math.hypot(normals[i], normals[i + 1], normals[i + 2]),
            ),
          );
        }
      expect(error).toBeLessThan(1e-5);
    },
  );
});
