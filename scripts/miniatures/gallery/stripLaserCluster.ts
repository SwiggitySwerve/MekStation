/**
 * Three recessed laser inserts sharing a profile across the chest and wrist.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IProtrusion } from './stripCandidates';
import type { IStripMesh, StripEdits } from './stripMesh';
import type { IRemoval } from './types';

import { barrelAxis, barrelFaces, section } from './barrelAxis';
import { edgeInRegion, supported } from './stripCandidates';
import { visibleLens } from './stripChin';
import { nestedTubes } from './stripComposite';
import { matchesLensShaft } from './stripPairedLenses';
import { ShellContacts } from './stripSupports';

/** The large insert has a wide, asymmetric heel buried inside the chest.
 * Measure the forward shaft only. The full shell still has to be supported
 * by that same casting and safe to remove in its entirety. */
function forwardShaft(mesh: IStripMesh, p: IProtrusion) {
  const end = p.hi[1],
    length = end - p.lo[1];
  const cut = section(
    barrelFaces(mesh, { kind: 'shell', shell: p.shell }, 1),
    new Vector3(0, 1, 0),
    end - length * 0.32,
    new Vector3(1, 0, 0),
    new Vector3(0, 0, 1),
  );
  if (
    !cut ||
    p.hi[0] - p.lo[0] < 1.5 * cut.width ||
    p.hi[2] - p.lo[2] < 1.5 * cut.height
  )
    return;
  const { x, z, width, height } = cut;
  return {
    ...p,
    lo: [x - width / 2, end - length * 0.4, z - height / 2] as const,
    hi: [x + width / 2, end, z + height / 2] as const,
  };
}

function lens(mesh: IStripMesh, p: IProtrusion, height: number) {
  const c = supported(mesh, p, 1, height, true);
  if (
    c?.support === undefined ||
    c.hi[1] - c.lo[1] < 2.4 * Math.max(c.width, c.height) ||
    c.reach > Math.min(c.width, c.height) / 4 ||
    nestedTubes(mesh, c, 1).length
  )
    return;
  const axis = barrelAxis(mesh, c, 1);
  if (
    axis &&
    Math.abs(axis.width - axis.height) < 0.05 * axis.width &&
    matchesLensShaft(mesh, c, axis) &&
    visibleLens(mesh, c, c.support, [0.1, 0.16], 0.55)
  )
    return { c, axis, support: c.support };
}

/** A central shaft and its identical wrist partner establish the profile.
 * Only a third true bore in the same chest casting can cross the normal
 * side-torso search boundary. Resolve ties by leaving the group alone. */
export function laserCluster(
  mesh: IStripMesh,
  edits: StripEdits,
  barrels: readonly IProtrusion[],
  height: number,
  loadout: readonly IMiniatureMount[],
  accepts: (p: IProtrusion, location: L) => boolean,
): IRemoval[] {
  const locations = [L.CENTER_TORSO, L.RIGHT_ARM, L.RIGHT_TORSO];
  for (const location of locations) {
    const weapons = loadout.filter(
      (m) => m.location === location && weaponModuleStyle(m),
    );
    const style = location === L.RIGHT_TORSO ? 'laser.er.s3' : 'laser.er.s2';
    if (
      weapons.length !== 1 ||
      weapons[0].isRearMounted ||
      weaponModuleStyle(weapons[0]) !== style
    )
      return [];
  }
  const pieces = barrels.filter(
    (p) => p.kind === 'shell' && p.insert === undefined,
  );
  const found = locations.map((location) => {
    const group = pieces.flatMap((p) => {
      const candidate =
        location === L.RIGHT_TORSO
          ? edgeInRegion(p, (q) => accepts(q, location), 1) &&
            forwardShaft(mesh, p)
          : accepts(p, location) && p;
      const fitted = candidate && lens(mesh, candidate, height);
      return fitted ? [fitted] : [];
    });
    return group.length === 1 ? group[0] : undefined;
  });
  if (!found.every((f) => !!f)) return [];
  const [center, wrist, side] = found;
  const contacts = new ShellContacts(mesh);
  const brace = contacts.neighbors(center.c.shell);
  const bearing = brace.find((id) => id !== center.support);
  if (
    side.support !== center.support ||
    wrist.support === center.support ||
    center.c.lo[0] >= 0 ||
    center.c.hi[0] <= 0 ||
    side.c.lo[0] <= center.c.hi[0] ||
    brace.length !== 2 ||
    !brace.includes(center.support) ||
    bearing === undefined ||
    !contacts.neighbors(bearing).includes(center.support) ||
    ![wrist, side].every(({ c, support }) => {
      const links = contacts.neighbors(c.shell);
      return links.length === 1 && links[0] === support;
    })
  )
    return [];
  const { axis } = center;
  const tolerance = 0.05 * axis.width;
  if (
    [wrist, side].some(
      ({ axis: peer }) =>
        Math.abs(peer.width - axis.width) > tolerance ||
        Math.abs(peer.height - axis.height) > tolerance ||
        Math.abs(peer.reach - axis.reach) > tolerance ||
        Math.hypot(
          ...peer.frame.forward.map((v, i) => v - axis.frame.forward[i]),
        ) > 0.025,
    )
  )
    return [];
  if (!edits.remove(found.flatMap(({ c }) => mesh.shells[c.shell].triangles)))
    return [];
  return found.map(({ c, axis }, i) => ({
    location: locations[i],
    rear: false,
    kind: 'shell',
    center: c.center,
    width: c.width,
    height: c.height,
    reach: c.reach,
    axis,
    removedTriangles: mesh.shells[c.shell].triangles.length,
    capTriangles: 0,
  }));
}
