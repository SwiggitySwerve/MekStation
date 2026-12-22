/**
 * Keep the gun on its measured axis when its neighbors or its own
 * shroud leave less room than the replacement geometry needs.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  transformByFrame,
  type MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import {
  applyFrame,
  invertFrame,
  rotation,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MIN_HOUSING_SCALE,
  MAX_LIP_EXTENSION,
} from '@/components/gameplay/miniatureHierarchy/hardpointGeometry';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { ISeatFit, Loadout, GalleryTable, CheckLoadout } from './refine';

import { clusterScale, raisedHousingChanges } from './gunCluster';
import { mentions, noNewIssues } from './refine';
import { HEEL_INSET } from './seats';
import { frontFace } from './stripCandidates';
import { stripMesh } from './stripMesh';
import { muzzleRays } from './verifyClearance';

export { clusterScale } from './gunCluster';

/** Look straight down the barrel. The existing contact must be visible
 * through an open center. Sixteen points around the lip must belong to
 * that same connected housing. An open side, visor or intervening wall
 * cannot be treated as a collar. Measure both the outer depth and the
 * available clearance inside the opening, in seat coordinates. */
export function housingLip(
  body: readonly IMiniatureSurface[],
  seat: ISeatHardpoint,
  obstruction?: { level: MountLevel; styles: readonly ModuleStyle[] },
): { front: number; housingScale?: number } | undefined {
  const fit = seat.barrelFit;
  if (!fit || fit.estimated) return;
  const frame = seat.anchor.rest;
  const inverse = invertFrame(frame);
  const mesh = stripMesh(
    transformByFrame(
      body.filter((s) => s.group === seat.group),
      inverse,
    ),
    seat.group,
  );
  const front = (x: number, z: number) => frontFace(mesh, undefined, x, z, 1);
  const center = front(0, 0);
  const size = Math.min(fit.width, fit.height);
  if (
    center.shell === undefined ||
    center.triangle === undefined ||
    mesh.protectedFaces.has(center.triangle) ||
    center.depth >= fit.front ||
    Math.abs(center.depth - HEEL_INSET) > 0.1 * size
  )
    return;
  const onLip = (hit: ReturnType<typeof front>) =>
    hit.shell === center.shell &&
    hit.triangle !== undefined &&
    !mesh.protectedFaces.has(hit.triangle) &&
    hit.depth > fit.front &&
    hit.depth - fit.front <= size * MAX_LIP_EXTENSION;
  const depths: number[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    // Decimation can move a bevel inward on one edge and outward on
    // another. Follow the highest point in the outer quarter of each
    // radius without crossing the measured barrel envelope.
    const hits = [0.375, 0.4, 0.425, 0.45, 0.475, 0.5].map((r) =>
      front(r * fit.width * Math.cos(a), r * fit.height * Math.sin(a)),
    );
    const crest = hits.reduce((a, b) => (a.depth >= b.depth ? a : b));
    if (!onLip(crest)) return;
    depths.push(crest.depth);
  }
  if (Math.max(...depths) - Math.min(...depths) > 0.1 * size) return;
  // Require a positive hit on this very shell for each affected style.
  // A different weapon, another pose group or a central obstruction
  // must stay visible as a failure instead of driving the fit.
  const obstructed: FrameVec3[] = [];
  for (const style of obstruction?.styles ?? []) {
    const { weapons } = seatHardware(seat, [style], obstruction!.level);
    let blocked = false;
    for (const ray of muzzleRays(weapons[0], frame)) {
      const [x, y, z] = applyFrame(inverse, ray.origin.toArray());
      const hit = front(x, z);
      if (hit.depth <= y) continue;
      if (!onLip(hit)) return;
      depths.push(hit.depth);
      obstructed.push([x, y, z]);
      blocked = true;
    }
    if (!blocked) return;
  }
  const raised = Math.max(...depths) + 0.006 * size;
  if (raised - fit.front > size * MAX_LIP_EXTENSION) return;
  const lip = { front: raised };
  // A short recessed lens can more than double its exposure if pushed
  // past the rim. Prefer a smaller transverse change when the blocked
  // rays fit inside the same aperture. Preserve any seat-wide reduction.
  if (!obstructed.length || fit.housingScale || fit.rim) return lip;
  const exposure = fit.front - HEEL_INSET;
  if (exposure <= 0) return lip;
  const inside = (scale: number) =>
    obstructed.every(([x, y, z]) => {
      const hit = front(x * scale, z * scale);
      return (
        hit.shell === center.shell &&
        hit.triangle !== undefined &&
        !mesh.protectedFaces.has(hit.triangle) &&
        hit.depth <= y
      );
    });
  // Compare reciprocal size ratios. The lower bound rules out a larger
  // proportional change than extending the exposed part of the barrel.
  const minimum = Math.max(MIN_HOUSING_SCALE, exposure / (raised - HEEL_INSET));
  let clear = minimum;
  if (!inside(clear)) return lip;
  let blocked = 1;
  // Leave one search step at the edge for the Float32 transform.
  // A separate trial below checks the actual rounded mesh and every ray.
  const step = 0.00001;
  while (blocked - clear > step) {
    const middle = (clear + blocked) / 2;
    if (inside(middle)) clear = middle;
    else blocked = middle;
  }
  return { ...lip, housingScale: Math.max(minimum, clear - step) };
}

interface IVerifier {
  checkLoadout: CheckLoadout;
  checkSections(table: GalleryTable): string[];
}
type Fit = ISeatFit & { sectionIssues: string[] };

/** A barrel can straddle the print's horizontal conversion seam. Keep its
 * measured bore, root and reach. Only the replacement housing can shrink
 * enough to clear the stationary model through the full sweep. */
function twistHousing(
  seat: ISeatHardpoint,
  waist: number,
): ISeatHardpoint | undefined {
  const fit = seat.barrelFit;
  if (seat.group !== G.Upper || !fit || fit.estimated) return;
  const frame = seat.anchor.rest;
  const [right, , up] = rotation(frame);
  const radius =
    (frame.scale *
      (Math.abs(right[2]) * fit.width + Math.abs(up[2]) * fit.height)) /
    2;
  const low = Math.min(
    frame.origin[2],
    applyFrame(frame, [0, fit.front, 0])[2],
  );
  const gap = low - waist;
  if (
    !(
      radius > 0 &&
      gap >= radius * MIN_HOUSING_SCALE &&
      gap < radius * (fit.housingScale ?? 1)
    )
  )
    return;
  const margin =
    4 * 2 ** -23 * Math.max(radius, Math.abs(waist), Math.abs(low));
  const housingScale = Math.max(MIN_HOUSING_SCALE, (gap - margin) / radius);
  return { ...seat, barrelFit: { ...fit, housingScale } };
}

/** Retry all changed members together. A pair of overlapping guns may
 * only clear once both housings have been narrowed. Reject any change
 * that adds another failure, including after a section comes off. */
export function refineGunClearance(
  initial: Fit,
  loadouts: readonly Loadout[],
  verifier: IVerifier,
  body: readonly IMiniatureSurface[],
  level: MountLevel,
): Fit {
  let fit = initial;
  const trial = (
    changes: Map<ISeatHardpoint, ISeatHardpoint>,
    mustClear?: (issue: string) => boolean,
  ) => {
    if (!changes.size) return;
    const table = {
      ...fit.table,
      hardpoints: fit.table.hardpoints.map((s) => changes.get(s) ?? s),
    };
    const issues = loadouts.map((rows) => verifier.checkLoadout(rows, table));
    if (
      (mustClear && issues.some((row) => row.some(mustClear))) ||
      issues.some((row, i) => !noNewIssues(fit.issues[i], row)) ||
      !issues.some((row, i) => row.length < fit.issues[i].length)
    )
      return;
    const sectionIssues = verifier.checkSections(table);
    if (!noNewIssues(fit.sectionIssues, sectionIssues)) return;
    fit = {
      table,
      issues,
      sectionIssues,
      moved: [
        ...new Set([...fit.moved, ...Array.from(changes.keys(), (s) => s.id)]),
      ],
    };
  };
  const collisions = initial.issues
    .flat()
    .filter((issue) => issue.startsWith('collision:'));
  if (collisions.length) {
    const changes = new Map<ISeatHardpoint, ISeatHardpoint>();
    for (const seat of fit.table.hardpoints) {
      const clashes = collisions.filter((i) => mentions([i], seat.id));
      if (!seat.barrelFit || !clashes.length) continue;
      const housingScale = clusterScale(
        seat,
        fit.table.hardpoints.filter((p) => mentions(clashes, p.id)),
        fit.table.hardpoints,
      );
      if (housingScale < 1)
        changes.set(seat, {
          ...seat,
          barrelFit: { ...seat.barrelFit, housingScale },
        });
    }
    trial(changes);
    if (fit === initial && changes.size) {
      // Exact tangency can round the two housings onto the same Float32
      // coordinate. Leave four rounding units in the model frame, then
      // rerun the same collision and damage checks at the adjusted size.
      for (const [seat, placed] of changes) {
        const { origin, scale } = seat.anchor.rest;
        const barrel = placed.barrelFit!;
        const size = scale * Math.min(barrel.width, barrel.height);
        const margin =
          (4 * 2 ** -23 * Math.max(size, ...origin.map(Math.abs))) / size;
        const housingScale = Math.max(
          MIN_HOUSING_SCALE,
          barrel.housingScale! - margin,
        );
        changes.set(seat, {
          ...placed,
          barrelFit: { ...barrel, housingScale },
        });
      }
      trial(changes);
    }
    trial(raisedHousingChanges(fit, loadouts, level));
  }
  const twists = fit.issues
    .flat()
    .filter((issue) => issue.startsWith('twist:'));
  if (twists.length) {
    const lower = groupBounds(body, G.Lower);
    for (const seat of fit.table.hardpoints) {
      if (!lower.has || !mentions(twists, seat.id)) continue;
      const adjusted = twistHousing(seat, lower.hi[2]);
      if (adjusted)
        trial(new Map([[seat, adjusted]]), (issue) =>
          issue.startsWith('twist:' + seat.id + '@'),
        );
    }
  }
  for (const seat of fit.table.hardpoints) {
    if (!seat.barrelFit || seat.barrelFit.estimated) continue;
    const styles = new Set<ModuleStyle>();
    for (const [i, issues] of fit.issues.entries()) {
      if (!issues.includes('blocked:' + seat.id + '[0]')) continue;
      const { placements } = assembleCustomMount({
        assetId: fit.table.chassisId,
        level,
        table: fit.table,
        bodySurfaces: [],
        loadout: loadouts[i],
      });
      const guns = placements.filter((p) => p.hardpointId === seat.id);
      if (guns.length === 1 && !isLauncherStyle(guns[0].style))
        styles.add(guns[0].style);
    }
    if (!styles.size) continue;
    const affected = [...styles].sort();
    const lip = housingLip(body, seat, { level, styles: affected });
    if (!lip) continue;
    const { front, housingScale } = lip;
    if (housingScale !== undefined) {
      const before = fit;
      const barrelFit = {
        ...seat.barrelFit,
        housingScale,
        housingStyles: affected,
      };
      trial(
        new Map([[seat, { ...seat, barrelFit }]]),
        (issue) => issue === 'blocked:' + seat.id + '[0]',
      );
      if (before !== fit) continue;
    }
    trial(
      new Map([
        [
          seat,
          {
            ...seat,
            barrelFit: { ...seat.barrelFit, rim: { front, styles: affected } },
          },
        ],
      ]),
    );
  }
  return fit;
}
