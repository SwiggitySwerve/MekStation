/**
 * A long weapon forearm can carry two short optical sleeves, staggered
 * in depth. The surrounding casting and both real contacts must remain.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import {
  batteryArms,
  confirmedArmStrips,
  type IArmStrips,
} from './armBatteryProof';
import { measureArmSleeve } from './armSleeves';
import { removalShortfall } from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

function expose(strip: IStripResult, location: L) {
  const { surfaces, removals, warnings } = strip;
  const warning = removalShortfall({ location, rear: false }, 0, 2);
  if (
    !warnings.includes(warning) ||
    removals.some((r) => batteryArms.includes(r.location))
  )
    return;
  const { height } = galleryBounds(surfaces);
  const mesh = stripMesh(surfaces, G.Upper);
  const sleeves = mesh.shells
    .flatMap((s) => {
      const fit = measureArmSleeve(mesh, s, height);
      return fit?.root.location === location ? [{ ...fit, s }] : [];
    })
    .sort((a, b) => b.root.center[2] - a.root.center[2]);
  if (sleeves.length !== 2 || sleeves[0].support !== sleeves[1].support) return;
  const side = location === L.LEFT_ARM ? -1 : 1;
  const carrier = mesh.shells[sleeves[0].support];
  const [upper, lower] = sleeves.map((s) => s.root.axis!);
  const separation = new Vector3(...upper.frame.origin).sub(
    new Vector3(...lower.frame.origin),
  );
  const size = upper.width;
  if (
    side * (side > 0 ? carrier.lo[0] : carrier.hi[0]) < 0.1 * height ||
    carrier.hi[1] < height * 0.4 ||
    span(carrier, 1) < 4 * span(carrier, 0) ||
    span(carrier, 1) < 2 * span(carrier, 2) ||
    Math.abs(upper.width - lower.width) > size * 0.03 ||
    new Vector3(...upper.frame.forward).distanceTo(
      new Vector3(...lower.frame.forward),
    ) > 0.015 ||
    Math.abs(separation.x) > size * 0.05 ||
    separation.y < size ||
    separation.y > 1.5 * size ||
    separation.z < size ||
    separation.z > 1.5 * size
  )
    return;
  const contacts = new ShellContacts(mesh);
  const edits = new StripEdits(mesh);
  const roots: IRemoval[] = [];
  for (const { root, s, triangles } of sleeves) {
    const links = contacts.neighbors(s.id);
    if (
      links.length !== 1 ||
      links[0] !== carrier.id ||
      !edits.remove(triangles)
    )
      return;
    const axis = root.axis!;
    const up = separation
      .clone()
      .projectOnPlane(new Vector3(...axis.frame.forward))
      .normalize()
      .toArray();
    roots.push({
      ...root,
      steppedLens: true,
      axis: { ...axis, frame: { ...axis.frame, up } },
    });
  }
  return {
    surfaces: edits.apply(surfaces),
    removals: [...removals, ...roots],
    warnings: warnings.filter((w) => w !== warning),
  };
}

export function pairedSteppedForearm(
  base: IArmStrips,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): IArmStrips | undefined {
  if (status.issues || geometry.configuration !== C.BIPED || geometry.rigid)
    return;
  const guns = status.weapons.filter(
    (w) => w.location && batteryArms.includes(w.location),
  );
  const location = guns[0]?.location;
  if (
    !location ||
    guns.length !== 2 ||
    guns.some(
      (w) =>
        w.location !== location ||
        w.isRearMounted !== false ||
        w.style !== 'laser.s2',
    )
  )
    return;
  const left = location === L.LEFT_ARM;
  if (
    !geometry.sections.includes(left ? S.LEFT_FOREARM : S.RIGHT_FOREARM) ||
    geometry.sections.includes(left ? S.LEFT_HAND : S.RIGHT_HAND)
  )
    return;
  const high = expose(base.high, location);
  const low = high && expose(base.low, location);
  if (high && low) return confirmedArmStrips(high, low, left ? [2, 0] : [0, 2]);
}
