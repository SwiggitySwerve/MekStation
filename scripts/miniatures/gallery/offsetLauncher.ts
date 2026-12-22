/**
 * On the offset cockpit casting the three sockets under the grille are
 * laser bores. Fit a removable missile plate to the closed armor above
 * them. The plate is an estimate, never an additional artist removal.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import {
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { Loadout } from './refine';
import type { fitShoulderBrackets } from './shoulderBrackets';

import { fitBlankPanel } from './blankPanel';
import { lipHeight } from './launcherClearance';
import { launcherTargets } from './raisedRacks';
import { distance, makeSeat, seatContact } from './seats';
import { frontFace } from './stripCandidates';
import { stripMesh } from './stripMesh';

type Input = Parameters<typeof fitShoulderBrackets>[0];

export function fitOffsetLauncher(
  { geometry, paired, seats, cuts, surfaces, reference }: Input,
  loadouts: readonly Loadout[],
): readonly ISeatHardpoint[] {
  const guns = seats.filter(
    (s) => s.location === L.LEFT_TORSO && s.facing === HardpointFacing.FRONT,
  );
  const rack = paired.find(
    (r) =>
      r.location === L.RIGHT_TORSO &&
      !r.rear &&
      r.kind === 'wells' &&
      r.openings === 15,
  );
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    !rack ||
    guns.length !== 3 ||
    guns.some(
      (s) => !s.barrelFit || s.section !== S.LEFT_TORSO || s.group !== G.Upper,
    ) ||
    !loadouts.some((row) =>
      launcherTargets(row).some(
        ({ mount }) => mount.location === L.LEFT_TORSO && !mount.isRearMounted,
      ),
    )
  )
    return seats;

  const head = cuts.find((c) => c.section === S.HEAD);
  const arm = cuts.find((c) => c.section === S.LEFT_UPPER_ARM);
  const side = cuts.find((c) => c.section === S.LEFT_TORSO && !c.bounds);
  const plate = cuts.find(
    (c) => c.section === S.LEFT_TORSO && c.clipBounds && c.bounds,
  );
  if (
    !head?.bounds ||
    !head.clipBounds ||
    head.plane.normal[2] !== 1 ||
    !plate?.bounds ||
    !side ||
    !arm ||
    [side, arm, plate].some((c) => c.plane.normal[0] !== -1) ||
    head.bounds.lo[0] <= side.plane.point[0] ||
    head.bounds.hi[0] >= 0
  )
    return seats;

  // The outer end of the lip has two corners at the same depth. The line
  // between them sets roll, while the weapons still fire straight forward.
  const mesh = stripMesh(surfaces, G.Upper);
  const { positions: p } = mesh;
  const width = rack.width;
  const inside = side.plane.point[0],
    outside = arm.plane.point[0];
  const bottom = plate.bounds.hi[2],
    ceiling = head.bounds.lo[2];
  const points: FrameVec3[] = [];
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2];
    if (
      x > outside &&
      x < inside &&
      z > bottom &&
      z < ceiling &&
      y > plate.bounds.lo[1] - width / 10
    )
      points.push([x, y, z]);
  }
  if (!points.length) return seats;
  const low = points.reduce((a, b) => (a[0] < b[0] ? a : b));
  const top = points
    .filter(
      (v) => Math.abs(v[1] - low[1]) < width / 100 && v[0] - low[0] < width / 4,
    )
    .reduce((a, b) => (a[2] > b[2] ? a : b), low);
  const height = Math.hypot(top[0] - low[0], top[2] - low[2]);
  if (height < width / 2 || height > width || top[2] <= low[2]) return seats;
  const sin = (top[0] - low[0]) / height,
    cos = (top[2] - low[2]) / height;
  const x = (low[0] + top[0] + cos * width) / 2;
  const z = (low[2] + top[2] - sin * width) / 2;
  if (x >= inside || low[2] - sin * width <= bottom || top[2] >= ceiling)
    return seats;
  const hit = frontFace(mesh, undefined, x, z, 1);
  if (
    hit.triangle === undefined ||
    mesh.protectedFaces.has(hit.triangle) ||
    Math.abs(hit.depth - low[1]) > width / 10
  )
    return seats;
  const at: FrameVec3 = [x, hit.depth, z];
  const forward: FrameVec3 = [0, 1, 0],
    measured: FrameVec3 = [sin, 0, cos];
  const id = guns[0].id + '-' + (guns.length + 1);
  const prior = reference?.find((s) => s.id === id);
  if (
    reference &&
    (!prior?.emptyCover?.retainDoor ||
      distance(at, seatContact(prior)) > width / 40 ||
      distance(measured, prior.anchor.rest.up) > 0.01)
  )
    return seats;
  // After both rims agree, preserve one aim through a detail switch.
  const up = prior?.anchor.rest.up ?? measured;

  // Measure the full projected footprint, not just the shallow recess
  // under the center. Leave space in front of its rim for the tube floors.
  const w = width / 2,
    h = height / 2;
  const lip = lipHeight(
    {
      frame: { origin: at, forward, up, scale: 1 },
      width,
      height,
      outline: [
        [-w, -h],
        [w, -h],
        [w, h],
        [-w, h],
      ],
      wells: [{ x: 0, z: 0, radius: h }],
    },
    surfaces,
  );
  if (!lip || lip.peak <= 0 || lip.peak > height / 2) return seats;
  const seat = makeSeat(
    {
      sample: {
        location: L.LEFT_TORSO,
        section: S.LEFT_TORSO,
        group: G.Upper,
        at,
        pixel: 0,
        incidence: 1,
      },
      forward,
      up,
      scale: width / 4,
      score: 0,
    },
    id,
  );
  const panel = fitBlankPanel(seat, width, height, lip.peak + height / 3);
  return [
    ...seats,
    { ...panel, emptyCover: { ...panel.emptyCover!, retainDoor: true } },
  ];
}
