/**
 * Resolve independent, overlapping gun tubes seated in one wider housing.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ICandidate, IProtrusion } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import { barrelAxis, type IBarrelAxis } from './barrelAxis';
import { supported } from './stripCandidates';
import { nestedTubes } from './stripComposite';
import { attachedOnlyTo, span, tip } from './stripShellGeometry';

/** Called only for non-launcher arm targets. A shroud can pass the usual
 * barrel test while hiding the support behind each short, overlapping lip.
 * Never substitute a partial set or discard a competing candidate. */
export function clusteredBarrels(
  mesh: IStripMesh,
  candidates: readonly ICandidate[],
  barrels: readonly IProtrusion[],
  count: number,
  sign: number,
  height: number,
): ICandidate[] | undefined {
  if (count < 2 || !candidates.length || candidates.length > count + 1) return;
  const carriers = candidates.filter(
    (c) =>
      c.kind === 'shell' &&
      c.insert === undefined &&
      !c.fittings &&
      candidates.every(
        (o) => o === c || (o.kind === 'shell' && o.support === c.shell),
      ),
  );
  if (carriers.length !== 1) return;
  const carrier = carriers[0];
  const tubes = housedBarrels(mesh, carrier, barrels, count, sign, height);
  if (
    tubes &&
    candidates.every(
      (c) => c === carrier || tubes.some((p) => p.shell === c.shell),
    )
  )
    return tubes;
}

/** A housing can be identified independently of the muzzle search.
 * Its backing and every tube still have to be in physical contact. */
export function housedBarrels(
  mesh: IStripMesh,
  carrier: Pick<ICandidate, 'shell' | 'support'>,
  barrels: readonly IProtrusion[],
  count: number,
  sign: number,
  height: number,
): ICandidate[] | undefined {
  const backing = carrier.support;
  if (backing === undefined) return;
  const shroud = mesh.shells[carrier.shell];
  const tubes: ICandidate[] = [];
  for (const p of barrels) {
    if (
      p.kind !== 'shell' ||
      p.shell === carrier.shell ||
      p.insert !== undefined
    )
      continue;
    const s = mesh.shells[p.shell];
    const diameter = Math.max(span(s, 0), span(s, 2));
    const ahead = tip(s, sign) - tip(shroud, sign);
    if (
      ahead <= 0 ||
      ahead >= diameter ||
      span(s, 1) < 2 * diameter ||
      [0, 2].some(
        (i) =>
          span(s, i) >= span(shroud, i) ||
          s.lo[i] < shroud.lo[i] - diameter * 0.1 ||
          s.hi[i] > shroud.hi[i] + diameter * 0.1,
      )
    )
      continue;
    // Query the support face without requiring a free lip on three sides.
    // The neighboring tubes occupy that lip. Verify each actual bore below.
    const tube = supported(mesh, p, sign, height, true);
    if (tube?.support === carrier.shell) tubes.push(tube);
  }
  if (tubes.length !== count) return;
  const ids = tubes.map((t) => t.shell);
  // Every shell intersects the backing and all the others. An unrelated
  // attachment, including a small part that would be swept up on removal,
  // disqualifies the entire cluster.
  if (!attachedOnlyTo(mesh, shroud, [backing, ...ids])) return;
  const measured: IBarrelAxis[] = [];
  for (const tube of tubes) {
    const axis = barrelAxis(mesh, tube, sign);
    if (
      !axis ||
      nestedTubes(mesh, tube, sign).length ||
      !attachedOnlyTo(mesh, mesh.shells[tube.shell], [
        backing,
        carrier.shell,
        ...ids.filter((id) => id !== tube.shell),
      ])
    )
      return;
    // Distinct, parallel bores only. A liner or a second part of the same
    // barrel cannot claim a separate seat.
    for (const other of measured) {
      const distance = Math.hypot(
        ...axis.frame.origin.map((v, i) => v - other.frame.origin[i]),
      );
      const turn = Math.hypot(
        ...axis.frame.forward.map((v, i) => v - other.frame.forward[i]),
      );
      if (
        distance <
          Math.min(axis.width, axis.height, other.width, other.height) * 0.75 ||
        turn > 0.04
      )
        return;
    }
    measured.push(axis);
  }
  return tubes;
}
