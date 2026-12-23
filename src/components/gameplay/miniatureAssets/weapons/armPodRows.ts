/**
 * Side tabs widen a tall arm launcher at its middle only. Retain the
 * measured columns on the main plate and center a short last row.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  podBounds,
  rimClearance,
  type IPodProfile,
  type IPodWell,
} from '../../miniatureHierarchy/podProfile';
import { shortPodRows } from './layout';

export function armPodRows(
  { outline, wells, maxSleeveDepth, bayHeight }: IPodProfile,
  openings: number,
): IPodWell[] | undefined {
  if (!wells?.length || maxSleeveDepth || bayHeight) return;
  const { left, right, top, height, width } = podBounds(outline);
  if (width >= height) return;

  // Require a full rectangular bank. Allow only small rounding differences
  // between the measured centers of an axis on successive rows.
  const tolerance = Math.min(...wells.map((w) => w.radius)) * 0.001;
  const sorted = [...wells].sort((a, b) => b.z - a.z);
  const columns = sorted.filter((w) => sorted[0].z - w.z < tolerance).length;
  const rows = shortPodRows(openings, columns);
  if (!rows || columns === wells.length || wells.length % columns) return;
  const xs = new Array<number>(columns).fill(0);
  const first = sorted.slice(0, columns).sort((a, b) => a.x - b.x);
  // Both tabs must project at least one radius beyond the outer openings.
  const a = first[0],
    b = first[columns - 1];
  if (a.x - left < 2 * a.radius || right - b.x < 2 * b.radius) return;
  for (let j = 0; j < sorted.length; j += columns) {
    const row = sorted.slice(j, j + columns).sort((a, b) => a.x - b.x);
    for (const [i, w] of row.entries()) {
      if (
        Math.abs(row[0].z - w.z) >= tolerance ||
        Math.abs(w.x - first[i].x) >= tolerance
      )
        return;
      xs[i] += w.x;
    }
  }
  const axes = xs.map((sum) => sum / (wells.length / columns));
  const last = axes.slice(1).map((x, i) => (axes[i] + x) / 2);
  const pitch = height / rows;
  let radius = pitch / 2;
  for (let i = 1; i < columns; i++)
    radius = Math.min(radius, (axes[i] - axes[i - 1]) / 2);
  const cells: Pick<IPodWell, 'x' | 'z'>[] = [];
  for (let j = 0; j < rows; j++) {
    const z = top - (j + 0.5) * pitch;
    for (const x of j === rows - 1 ? last : axes) {
      radius = Math.min(radius, rimClearance(outline, x, z));
      cells.push({ x, z });
    }
  }
  if (radius > 0) return cells.map((c) => ({ ...c, radius: radius * 0.98 }));
  return undefined;
}
