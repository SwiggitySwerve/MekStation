/**
 * A plasma rifle may have two intersecting, individually supported shells.
 * Both hide the other's mounting surface. Check their axes separately and
 * recover the exact pair as one stock piece.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import {
  batteryArms,
  confirmedArmStrips,
  type IArmStrips,
} from './armBatteryProof';
import { barrelAxis } from './barrelAxis';
import { distance } from './seats';
import { removeCandidate } from './strip';
import { profile } from './stripArmBore';
import { barrelShape, removalShortfall, supported } from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { attachedOnlyTo, shellWitness, span } from './stripShellGeometry';

const style = 'ppc.plasma.s2';

function observe(strip: IStripResult, location: L) {
  const warning = removalShortfall({ location, rear: false }, 0, 1);
  if (
    !strip.warnings.includes(warning) ||
    strip.removals.some((r) => r.location === location)
  )
    return;
  const mesh = stripMesh(strip.surfaces, G.Upper);
  const { height } = galleryBounds(strip.surfaces);
  const left = location === L.LEFT_ARM;
  const parts = mesh.shells
    .filter(
      (s) =>
        (left ? -s.hi[0] : s.lo[0]) > height * 0.15 && s.hi[1] > height * 0.35,
    )
    .sort((a, b) => b.hi[1] - a.hi[1]);
  if (parts.length !== 2) return;
  const [core, sleeve] = parts;
  if (
    core.lo[1] >= sleeve.lo[1] ||
    core.hi[1] <= sleeve.hi[1] ||
    parts.some((s) =>
      s.triangles.some(
        (t) =>
          mesh.materialByTriangle[t] !== M.Frame &&
          mesh.materialByTriangle[t] !== M.Weapon,
      ),
    )
  )
    return;
  const [inner, outer] = parts.map(({ id, lo, hi }, i) => {
    const piece = {
      kind: 'shell' as const,
      shell: id,
      insert: parts[1 - i].id,
      lo,
      hi,
    };
    if (barrelShape(piece, height)) return supported(mesh, piece, 1, height);
  });
  if (inner?.support === undefined || outer?.support !== inner.support) return;
  const backing = mesh.shells[inner.support];
  if (
    [0, 2].some((i) => span(backing, i) <= span(sleeve, i)) ||
    !attachedOnlyTo(mesh, core, [sleeve.id, backing.id]) ||
    !attachedOnlyTo(mesh, sleeve, [core.id, backing.id])
  )
    return;
  const jacket = barrelAxis(mesh, outer, 1);
  const edits = new StripEdits(mesh);
  const root = removeCandidate(
    mesh,
    edits,
    { location, rear: false, count: 1, mortar: false, openings: 0 },
    inner,
    height,
  );
  if (
    !root?.axis ||
    !jacket ||
    root.removedTriangles !== core.triangles.length + sleeve.triangles.length
  )
    return;
  const { frame, width, height: h, reach } = root.axis;
  const size = Math.min(width, h);
  const extension = reach - jacket.reach;
  // The inner muzzle projects just past the closed sleeve nose, and their
  // centerlines meet at the forearm. A second, parallel gun must stay put.
  if (
    frame.forward[1] < 0.95 ||
    jacket.width <= width ||
    jacket.height <= h ||
    reach < 3 * Math.max(width, h) ||
    extension <= 0 ||
    extension > size ||
    distance(frame.forward, jacket.frame.forward) > 0.02 ||
    distance(applyFrame(frame, [0, -extension, 0]), jacket.frame.origin) >
      size * 0.06
  )
    return;
  const { center, rim } = profile(mesh, inner, root.axis);
  if (
    !(center > 0.1 && center < 0.5) ||
    rim.filter((d) => d < center - 0.02).length < 4 ||
    profile(mesh, outer, jacket).center > 0.025
  )
    return;
  const gun: IRemoval = {
    ...root,
    sleeveWells: 1,
    stockPiece: { style, shells: parts.map(shellWitness) },
  };
  return {
    surfaces: edits.apply(strip.surfaces),
    removals: [...strip.removals, gun],
    warnings: strip.warnings.filter((w) => w !== warning),
  };
}

export function pairedPlasmaRifle(
  base: IArmStrips,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): IArmStrips | undefined {
  if (geometry.rigid || geometry.configuration !== C.BIPED || status.issues)
    return;
  const guns = status.weapons.filter(
    (w) => w.location && batteryArms.includes(w.location),
  );
  if (guns.length !== 1) return;
  const [{ location, style: weapon, isRearMounted }] = guns;
  if (weapon !== style || !location || isRearMounted !== false) return;
  const high = observe(base.high, location);
  const low = high && observe(base.low, location);
  if (high && low)
    return confirmedArmStrips(
      high,
      low,
      location === L.LEFT_ARM ? [1, 0] : [0, 1],
    );
}
