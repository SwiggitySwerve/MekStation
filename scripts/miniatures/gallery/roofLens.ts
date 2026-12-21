/**
 * A short laser lens in a full-length roof sleeve can point forward
 * from behind the waist plane. Measure the insert without removing
 * its surrounding carrier or changing any painted visor faces.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { rosterStatus } from './rosters';
import type { IPairedBattery } from './torsoBattery';
import type { IStripResult } from './types';

import { axialCounterpart } from './axialShell';
import {
  barrelAxis,
  barrelFaces,
  firstHit,
  type IBarrelAxis,
} from './barrelAxis';
import { winding } from './shellWinding';
import { removeCandidate } from './strip';
import {
  barrelShape,
  frontFace,
  removalShortfall,
  supported,
} from './stripCandidates';
import { onCenterRoof } from './stripCenterRoof';
import { visibleLens } from './stripChin';
import { galleryBounds, galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { shellWitness, witnessedShell } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

const target = {
  location: L.HEAD,
  rear: false,
  openings: 0,
  count: 1,
  mortar: false,
};
const missing = removalShortfall(target, 0, 1);

function insert(strip: IStripResult, reference?: IBarrelAxis) {
  const { surfaces, removals, warnings } = strip;
  if (
    !warnings.includes(missing) ||
    removals.some((r) => r.location === L.HEAD)
  )
    return;
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  if (headGroup !== G.Upper || !eye.has) return;
  const { height } = galleryBounds(surfaces),
    mesh = stripMesh(surfaces, G.Upper);
  const links = new ShellContacts(mesh);
  const candidates = mesh.shells.flatMap((part) => {
    const { id, lo, hi } = part;
    const p = { kind: 'shell' as const, shell: id, lo, hi };
    if (
      hi[1] >= 0 ||
      !onCenterRoof(p, eye) ||
      !barrelShape(p, height) ||
      part.triangles.some((t) => mesh.protectedFaces.has(t)) ||
      !winding(mesh, part).closed
    )
      return [];
    // The broad projection normally guards against rear-facing guns.
    // Here the visible insert and its enclosing front lip prove facing.
    const fit = supported(mesh, p, 1, height, true);
    if (fit?.support === undefined) return [];
    const carrier = mesh.shells[fit.support];
    if (![0, 1, 2].every((i) => carrier.lo[i] < lo[i] && carrier.hi[i] > hi[i]))
      return [];
    const contacts = links.neighbors(id);
    if (
      contacts.length !== 2 ||
      !contacts.includes(carrier.id) ||
      !contacts.every(
        (i) => i === carrier.id || links.neighbors(carrier.id).includes(i),
      )
    )
      return [];
    const axis = reference ?? barrelAxis(mesh, fit, 1);
    if (
      !axis ||
      axis.frame.forward[1] < 0.95 ||
      axis.reach < axis.width / 8 ||
      axis.reach > axis.width / 3 ||
      Math.abs(axis.width - axis.height) > axis.width * 0.02 ||
      !visibleLens(mesh, {
        ...fit,
        center: axis.frame.origin,
        width: axis.width,
        height: axis.height,
      })
    )
      return [];
    return [{ part, carrier, fit, axis }];
  });
  if (candidates.length !== 1) return;
  const [{ part, carrier, fit, axis }] = candidates;
  const edits = new StripEdits(mesh);
  const root = removeCandidate(mesh, edits, target, fit, height);
  if (!root || root.removedTriangles !== part.triangles.length) return;
  const bare = edits.apply(surfaces),
    body = stripMesh(bare, G.Upper);
  const [x, y, z] = applyFrame(axis.frame, [0, -axis.reach, 0]);
  const back = frontFace(body, undefined, x, z, 1);
  if (
    back.shell === undefined ||
    back.shell !== witnessedShell(body, shellWitness(carrier))?.id ||
    Math.abs(back.depth - y) > axis.width * 0.001
  )
    return;
  return {
    root,
    mesh,
    part,
    carrier,
    axis,
    strip: {
      surfaces: bare,
      removals: [...removals, root],
      warnings: warnings.filter((w) => w !== missing),
    },
  };
}

export function pairedRoofLens(
  battery: IPairedBattery,
  status: ReturnType<typeof rosterStatus>,
): IPairedBattery {
  const head = status.weapons.filter((w) => w.location === L.HEAD);
  if (
    status.issues ||
    head.length !== 1 ||
    head[0].isRearMounted !== false ||
    head[0].style !== 'laser.s2'
  )
    return battery;
  const high = insert(battery.high),
    low = high && insert(battery.low, high.axis);
  if (
    !high ||
    !low ||
    axialCounterpart(
      high.mesh,
      low.mesh,
      high.part,
      high.axis.frame,
      high.axis.width,
      0.9,
    ) !== low.part
  )
    return battery;
  // Simplification can cut a diagonal across the top of the sleeve.
  // Probe the roof on both sides of the lens at its mounting plane.
  const { frame, width, height, reach } = high.axis;
  const roof = barrelFaces(
    low.mesh,
    { kind: 'shell', shell: low.carrier.id },
    1,
  );
  const ray = new Ray(new Vector3(), new Vector3(...frame.up).negate());
  const clearance = Math.min(
    ...[-width / 4, 0, width / 4].map((x) => {
      ray.origin.fromArray(applyFrame(frame, [x, -reach, height]));
      return height - firstHit(ray, roof);
    }),
  );
  const fitted = new Map(battery.fitted);
  fitted.set(low.root, {
    studio: high.root,
    board: {
      ...low.root,
      axis: high.axis,
      ...(clearance > 0
        ? { boardRoof: { clearance, style: head[0].style } }
        : {}),
    },
  });
  return { high: high.strip, low: low.strip, fitted };
}
