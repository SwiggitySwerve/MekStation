/**
 * A rotary gun can be modeled as a single shaft assembly of separate shells.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { coversCircle, roundRing } from './barrelSections';
import { frontFace } from './stripCandidates';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Shell = IStripMesh['shells'][number];

function rim(mesh: IStripMesh, part: Shell) {
  const points = new Set<number>();
  for (const t of part.triangles)
    for (let j = 0; j < 3; j++) {
      const v = mesh.indices[t * 3 + j];
      if (mesh.positions[v * 3 + 1] === part.hi[1]) points.add(v);
    }
  return roundRing(
    Array.from(points, (v) => new Vector3().fromArray(mesh.positions, 3 * v)),
    Math.PI * 0.95,
  );
}

/** Only the last band touches all five shafts and nothing else. Follow
 * them back through every spacer to a shared, retained mounting plate.
 * Four independently circular and aligned planes establish the rotor axis,
 * including on board meshes that have lost the individual muzzle rims. */
function cluster(
  mesh: IStripMesh,
  links: ShellContacts,
  end: Shell,
  location: L,
) {
  const neighbors = (s: Shell) =>
    links.neighbors(s.id).map((id) => mesh.shells[id]);
  const tubes = neighbors(end);
  if (tubes.length !== 5) return;
  const ring = rim(mesh, end);
  if (!ring) return;
  const { x, z, radius } = ring;
  const diameter = 2 * radius;
  const tip = tubes[0].hi[1],
    heel = tubes[0].lo[1];
  if (tip <= end.hi[1] || tip - end.hi[1] > radius || tip - heel < diameter * 3)
    return;
  const angles: number[] = [];
  for (const tube of tubes) {
    const dx = (tube.lo[0] + tube.hi[0]) / 2 - x;
    const dz = (tube.lo[2] + tube.hi[2]) / 2 - z;
    const r = Math.hypot(dx, dz);
    if (
      r < radius * 0.45 ||
      r > radius * 0.7 ||
      Math.max(span(tube, 0), span(tube, 2)) > radius * 0.8 ||
      Math.abs(tube.hi[1] - tip) > radius * 0.01 ||
      Math.abs(tube.lo[1] - heel) > radius * 0.01
    )
      return;
    angles.push(Math.atan2(dz, dx));
  }
  if (!coversCircle(angles, Math.PI * 0.48)) return;
  const common = neighbors(tubes[0]).filter((part) =>
    tubes.every((t) => links.neighbors(t.id).includes(part.id)),
  );
  const armor = common.filter(
    (s) => span(s, 0) > diameter * 2 && span(s, 2) > diameter * 2,
  );
  const [plate, ...bands] = common
    .filter((s) => !armor.includes(s))
    .sort((a, b) => a.hi[1] - b.hi[1]);
  if (
    armor.length !== 1 ||
    bands.length !== 4 ||
    bands.at(-1) !== end ||
    plate.lo[1] >= heel ||
    plate.hi[1] <= heel
  )
    return;
  let previous = plate;
  for (const band of bands) {
    const circle = rim(mesh, band);
    if (
      !circle ||
      band.lo[1] <= previous.hi[1] ||
      Math.hypot(circle.x - x, circle.z - z, circle.radius - radius) >
        radius * 0.01 ||
      neighbors(band).some((s) => s !== armor[0] && !tubes.includes(s))
    )
      return;
    previous = band;
  }
  const parts = [...bands, ...tubes];
  for (const tube of tubes) {
    const extras = neighbors(tube).filter((s) => !common.includes(s));
    const [insert] = extras;
    if (
      extras.length !== 1 ||
      neighbors(insert).length !== 1 ||
      insert.lo[1] <= end.hi[1] ||
      insert.hi[1] >= tip ||
      [0, 2].some(
        (i) =>
          insert.lo[i] < tube.lo[i] - radius * 0.2 ||
          insert.hi[i] > tube.hi[i] + radius * 0.2,
      )
    )
      return;
    parts.push(insert);
  }
  const hit = frontFace(mesh, undefined, x, z, 1, plate.hi[1] + radius * 0.01);
  if (
    hit.shell !== plate.id ||
    Math.abs(hit.depth - plate.hi[1]) > radius * 0.01
  )
    return;
  const reach = tip - hit.depth;
  const triangles = parts.flatMap((s) => s.triangles);
  const root: IRemoval = {
    kind: 'shell',
    location,
    rear: false,
    center: [x, hit.depth, z],
    width: diameter,
    height: diameter,
    reach,
    axis: {
      frame: { ...IDENTITY_FRAME, origin: [x, tip, z] },
      reach,
      width: diameter,
      height: diameter,
    },
    removedTriangles: triangles.length,
    capTriangles: 0,
  };
  return { root, triangles, parts };
}

export function rotaryCluster(
  mesh: IStripMesh,
  location: L,
  above: number,
): ReturnType<typeof cluster> {
  const links = new ShellContacts(mesh);
  const hits = mesh.shells.flatMap((s) => {
    if (
      s.lo[2] <= above ||
      s.lo[1] <= 0 ||
      (location === L.LEFT_TORSO ? s.hi[0] >= 0 : s.lo[0] <= 0) ||
      span(s, 1) > Math.max(span(s, 0), span(s, 2))
    )
      return [];
    const match = cluster(mesh, links, s, location);
    return match ? [match] : [];
  });
  if (hits.length === 1) return hits[0];
}
