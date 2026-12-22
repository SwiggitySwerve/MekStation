/**
 * Fit several complete racks on a single backing. Each module keeps its
 * own openings, bore direction and depth.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '../../miniatureHierarchy/hardpoints';
import type { IPodProfile } from '../../miniatureHierarchy/podProfile';
import type { ModuleStyle } from './styles';

import { isBareShoulder } from '../../miniatureHierarchy/hardpoints';
import { podBounds, rimClearance } from '../../miniatureHierarchy/podProfile';
import { isLauncherStyle, launcherOpenings, prescribedPodGrid } from './layout';
import { launcherRegion } from './podCellGeometry';

interface ILauncherGrid {
  readonly roll: boolean;
  readonly factor: number;
  readonly slots: readonly (readonly [number, number])[];
}

interface IPlate {
  readonly width: number;
  readonly height: number;
}

/** Four corners prove containment only on a convex backing. Leave every
 * shaped, recessed or angled fitting to the original seat geometry. */
export function flatBacking(profile: IPodProfile): boolean {
  if (Object.keys(profile).some((key) => key !== 'outline' && key !== 'wells'))
    return false;
  const { outline } = profile;
  return outline.every(([x, z], i) => {
    const [u, v] = outline[(i + 1) % outline.length];
    const [p, q] = outline[(i + 2) % outline.length];
    return (u - x) * (q - z) >= (v - z) * (p - x);
  });
}

export function launcherGrid(
  seat: ISeatHardpoint,
  styles: readonly ModuleStyle[],
  rack: IPlate,
  rowFit: number,
  plate?: IPlate,
): ILauncherGrid | undefined {
  const n = styles.length;
  const style = styles[0];
  if (
    n < 3 ||
    !seat.customOnly ||
    seat.collarFront === undefined ||
    seat.allowed ||
    seat.weaponLayouts ||
    seat.barrelFit ||
    seat.saddle ||
    seat.launcherGrade !== undefined ||
    !isLauncherStyle(style) ||
    !styles.every((other) => other === style) ||
    launcherOpenings(style) < 2 ||
    prescribedPodGrid(style, launcherRegion(seat.location))
  )
    return;

  const profile = seat.podFace?.profile;
  if (profile) {
    if (!seat.emptyCover || seat.emptyCover.retainDoor || !flatBacking(profile))
      return;
  } else if (!isBareShoulder(seat)) return;
  const bounds = profile && podBounds(profile.outline);
  const backing = bounds ?? plate;
  if (!backing) return;
  const { width, height } = backing;
  const cx = bounds ? bounds.left + width / 2 : 0;
  const cz = bounds ? bounds.bottom + height / 2 : 0;
  let best: ILauncherGrid | undefined;
  // Keep the original roll on a tie. Leave 10% of each pitch clear.
  for (const roll of [false, true]) {
    const w = roll ? rack.height : rack.width;
    const h = roll ? rack.width : rack.height;
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const dx = width / cols,
        dz = height / rows;
      const factor = Math.min(1, (0.9 * dx) / w, (0.9 * dz) / h);
      if (factor <= (best?.factor ?? rowFit)) continue;
      const slots = styles.map((_, i) => {
        const row = Math.floor(i / cols);
        const used = Math.min(cols, n - row * cols);
        return [
          cx + ((i % cols) - (used - 1) / 2) * dx,
          cz + ((rows - 1) / 2 - row) * dz,
        ] as const;
      });
      if (
        profile &&
        slots.some(([x, z]) =>
          [-1, 1].some((sx) =>
            [-1, 1].some(
              (sz) =>
                rimClearance(
                  profile.outline,
                  x + (sx * w * factor) / 2,
                  z + (sz * h * factor) / 2,
                ) <= 0,
            ),
          ),
        )
      )
        continue;
      best = { roll, factor, slots };
    }
  }
  return best;
}
