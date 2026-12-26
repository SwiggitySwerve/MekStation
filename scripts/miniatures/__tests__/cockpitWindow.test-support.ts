/**
 * Looks at the cockpit window of a bare body from the front and from both front
 * quarters, and measures how much of it the fitted guns hide.
 * @spec docs/miniature-weapon-mounts.md
 */
import { Ray, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import { firstHit, meshTree } from '../mounts/checks';
import { fittedGuns, type IFittedView } from './fittedGuns.test-support';
import { type Tree } from './meshRays.test-support';

/** The ways from which the window is looked at: level and from a little
 * above, from the front and from both front quarters. */
const LOOKS = [0, 20].flatMap((up) =>
  [-35, 0, 35].map((turn) => {
    const [t, u] = [turn, up].map((deg) => (deg * Math.PI) / 180);
    const [ahead, rise] = [Math.cos(u), Math.sin(u)];
    const way = new Vector3(Math.sin(t) * ahead, Math.cos(t) * ahead, rise);
    return { look: `${turn} turned, ${up} up`, way };
  }),
);

/** The share of the window which hardware hides from each look, of the part
 * that the bare body shows. A lens or lamp elsewhere on the head has the same
 * paint, so `isPane` can leave it out by the middle of each triangle. */
function cockpitWindow(
  surfaces: readonly IMiniatureSurface[],
  isPane: (middle: Vector3) => boolean,
) {
  const body = meshTree(surfaces);
  const hit = new Vector3();
  const spots: { readonly at: Vector3; readonly out: Vector3 }[] = [];
  for (const { material, positions, indices } of surfaces) {
    if (material !== M.Eye) continue;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) =>
        new Vector3().fromArray(positions, indices[i + k] * 3),
      );
      const middle = a.clone().add(b).add(c).divideScalar(3);
      if (!isPane(middle)) continue;
      const [u, v] = [b.sub(a), c.sub(a)];
      const out = new Vector3().crossVectors(u, v);
      const count = Math.ceil(out.length() * 16);
      out.normalize();
      // Spread evenly over the triangle, the same on every run.
      for (let k = 0; k < count; k++) {
        let [x, y] = [0.5 + k * 0.7548776, 0.5 + k * 0.5698403].map(
          (n) => n % 1,
        );
        if (x + y > 1) [x, y] = [1 - x, 1 - y];
        const at = a.clone().addScaledVector(u, x).addScaledVector(v, y);
        spots.push({ at: at.addScaledVector(out, 0.02), out });
      }
    }
  }
  const looks = LOOKS.map(({ look, way }) => ({
    look,
    rays: spots
      .filter(({ out }) => out.dot(way) > 0.05)
      .map(({ at }) => new Ray(at, way))
      .filter((ray) => !Number.isFinite(firstHit(body, ray, hit))),
  }));
  return (hardware: Tree) =>
    looks.map(({ look, rays }) => {
      // Each look must show the glass, or nothing could hide it.
      if (rays.length < 50) throw Error(`No window to see ${look}`);
      const hidden = rays.filter((ray) =>
        Number.isFinite(firstHit(hardware, ray, hit)),
      );
      return { look, hidden: hidden.length / rays.length };
    });
}

interface IWindowCheck extends IFittedView {
  readonly isPane?: (middle: Vector3) => boolean;
}

/** Every loadout and look in which a gun or its bracket hides a part of
 * the window. */
export function coveredWindows({
  surfaces,
  isPane = () => true,
  ...view
}: IWindowCheck): string[] {
  const hides = cockpitWindow(surfaces, isPane);
  return fittedGuns(view).flatMap(({ id, guns, supports }) =>
    hides(meshTree([...supports, ...guns.flatMap((g) => g.surfaces)]))
      .filter(({ hidden }) => hidden)
      .map(
        ({ look, hidden }) =>
          `${id}: ${look}, ${(hidden * 100).toFixed(1)}% hidden`,
      ),
  );
}
