/**
 * Two horizontal launchers can share one tall measured shoulder insert.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '../../miniatureHierarchy/hardpoints';
import type { IPodProfile } from '../../miniatureHierarchy/podProfile';
import type { ModuleStyle } from './styles';

import { isBareShoulder } from '../../miniatureHierarchy/hardpoints';
import { podBounds, podPanels } from '../../miniatureHierarchy/podProfile';
import { isLauncherStyle, launcherOpenings, prescribedPodGrid } from './layout';
import { launcherRegion, podCellGeometry } from './podCellGeometry';

type Row = NonNullable<ReturnType<typeof podCellGeometry>>;

/** Four corners prove containment only on a convex backing. Leave every
 * shaped, recessed or angled fitting to the original seat geometry. */
function flatBacking(profile: IPodProfile): boolean {
  if (Object.keys(profile).some((key) => key !== 'outline' && key !== 'wells'))
    return false;
  const { outline } = profile;
  return outline.every(([x, z], i) => {
    const [u, v] = outline[(i + 1) % outline.length];
    const [p, q] = outline[(i + 2) % outline.length];
    return (u - x) * (q - z) >= (v - z) * (p - x);
  });
}

interface IPairedPodRows {
  readonly recess: number;
  readonly rows: readonly Row[];
}

export function pairedPodRows(
  seat: ISeatHardpoint,
  styles: readonly ModuleStyle[],
  tube?: number,
): IPairedPodRows | undefined {
  const [style, other] = styles;
  if (styles.length !== 2 || style !== other || !isLauncherStyle(style)) return;
  const { podFace: pod, emptyCover: cover, ...shoulder } = seat;
  if (
    !pod?.profile ||
    !cover ||
    cover.retainDoor ||
    seat.collarFront !== pod.front ||
    seat.launcherGrade !== undefined ||
    seat.weaponLayouts ||
    !isBareShoulder(shoulder)
  )
    return;
  const region = launcherRegion(seat.location);
  const prescribed = prescribedPodGrid(style, region);
  const { outline, wells } = pod.profile;
  if (
    prescribed?.rows !== 1 ||
    prescribed.columns !== launcherOpenings(style) ||
    wells?.length !== 2 * prescribed.columns ||
    !flatBacking(pod.profile)
  )
    return;
  const { top, bottom, height, width } = podBounds(outline);
  if (height <= width) return;

  // Bisect the measured outline at its own midpoint, keeping the original
  // chamfers and axes. A zero grade splits the face without tilting it.
  const panels = podPanels({
    outline,
    ramp: { bend: (bottom + top) / 2, grade: 0 },
  });
  const rows: Row[] = [];
  for (const half of panels) {
    const bounds = podBounds(half);
    const row = podCellGeometry(
      {
        width: bounds.width,
        height: bounds.height,
        front: pod.front,
        profile: { outline: half },
      },
      cover.depth,
      style,
      region,
      tube,
    );
    // An irregular contour can force a clipped pattern. Only a complete,
    // straight line satisfies the prescribed layout.
    if (
      !row ||
      row.grid.length !== prescribed.columns ||
      row.grid.some((well) => well.z !== row.grid[0].z)
    )
      return;
    rows.push(row);
  }
  // Both sleeves must meet the same continuous backing, even when the
  // top and bottom widths differ. Emit the top launcher first.
  const recess = Math.min(...rows.map((row) => row.recess));
  return {
    recess,
    rows: rows.reverse().map((row) => ({
      ...row,
      depthScale: (row.depthScale * recess) / row.recess,
    })),
  };
}
