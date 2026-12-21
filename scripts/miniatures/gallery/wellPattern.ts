/**
 * Distinct blind pockets only form a bank if the mouths have comparable
 * areas and spacing, with no isolated pairs of vents elsewhere on the shell.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IWell } from './stripWellsPatch';

export function oneBank(wells: readonly IWell[]): boolean {
  if (wells.length < 2) return false;
  const areas = wells.map((w) => w.area);
  if (Math.min(...areas) < 0.4 * Math.max(...areas)) return false;
  const pitches = wells.map((w) =>
    Math.min(
      ...wells.filter((q) => q !== w).map((q) => w.mouth.distanceTo(q.mouth)),
    ),
  );
  const largestPitch = Math.max(...pitches);
  if (Math.min(...pitches) < 0.74 * largestPitch) return false;
  const connected = new Set([wells[0]]);
  for (const w of connected)
    for (const q of wells)
      if (w.mouth.distanceTo(q.mouth) <= largestPitch * 1.5) connected.add(q);
  return connected.size === wells.length;
}
