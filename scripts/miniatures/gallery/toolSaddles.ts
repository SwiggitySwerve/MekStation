/**
 * Keep custom guns off a welded drill and cutter. The tools remain part
 * of the print. These contacts do not establish any stock removals.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  HardpointFacing,
  SectionCutMode,
  type ISeatHardpoint,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryGeometry, IRemoval } from './types';

import { section, type Face } from './barrelSections';
import { joinedFlank } from './cutsGunHousing';
import { seatScene, type ISeatScene } from './seatProjection';
import {
  distance,
  makeSeat,
  patches,
  seatContact,
  type IChoice,
} from './seats';
import { galleryBounds, stripMesh, type IStripMesh } from './stripMesh';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Cuts = readonly ISectionCut[];
type Seats = readonly ISeatHardpoint[];
const arms = [
  [
    -1,
    L.LEFT_ARM,
    S.LEFT_FOREARM,
    S.LEFT_UPPER_ARM,
    S.LEFT_TORSO,
    'mining-drill',
  ],
  [
    1,
    L.RIGHT_ARM,
    S.RIGHT_FOREARM,
    S.RIGHT_UPPER_ARM,
    S.RIGHT_TORSO,
    'rock-cutter',
  ],
] as const;
const splay = Math.PI / 6;

/** Look for one narrow, nearly round shaft in front of each shoulder,
 * followed by a wider disk on the left and a long blade on the right. */
function toolOnShaft(
  mesh: IStripMesh,
  sign: number,
  normal: Vector3,
  depth: number,
) {
  const tip = new Box3(),
    faces: Face[] = [];
  const vertex = (i: number) =>
    new Vector3().fromArray(mesh.positions, mesh.indices[i] * 3);
  const shell = mesh.shells[0];
  if (!shell?.triangles.some((t) => mesh.protectedFaces.has(t))) return false;
  for (const t of shell.triangles) {
    const i = 3 * t;
    const face: Face = [vertex(i), vertex(i + 1), vertex(i + 2)];
    if (!face.some((p) => sign * p.x > 0 && p.dot(normal) > depth)) continue;
    if (mesh.protectedFaces.has(t)) return false;
    faces.push(face);
    for (const p of face)
      if (p.dot(normal) > depth * 1.25) tip.expandByPoint(p);
  }
  const shaft = section(
    faces,
    normal,
    depth,
    new Vector3(normal.y, -normal.x, 0),
    new Vector3(0, 0, 1),
  );
  if (
    !shaft ||
    Math.min(shaft.width, shaft.height) < depth * 0.3 ||
    Math.max(shaft.width, shaft.height) > depth * 0.55
  )
    return false;
  const size = tip.getSize(new Vector3());
  return sign < 0
    ? size.x > shaft.width * 1.6 &&
        size.z > shaft.height * 1.6 &&
        Math.max(size.x, size.z) < depth
    : size.x > shaft.width * 3 && size.z > shaft.height * 3;
}

function place(
  seats: Seats,
  scene: ISeatScene,
  shoulder: number,
  reference?: Seats,
): Seats {
  const next = seats.slice();
  for (const [sign, location, , arm] of arms) {
    const matches = next.filter((s) => s.location === location);
    const [seat] = matches;
    if (
      matches.length !== 1 ||
      seat.group !== G.Upper ||
      seat.facing !== HardpointFacing.FRONT ||
      seat.barrelFit ||
      seat.podFace ||
      seat.emptyCover ||
      seat.saddle ||
      seat.weaponLayouts
    )
      return seats;
    const prior = reference?.find((s) => s.id === seat.id);
    if (reference && prior?.section !== arm) return seats;
    // Look out over the moving tool, with a slight upward pitch to clear
    // its working end. Fit the heel to the exposed upper-arm armor.
    const view = scene.view(false, sign * splay, Math.PI / 18);
    const neighbors = next.filter((s) => s !== seat);
    let best: IChoice | undefined;
    for (const choice of patches(view, scene, location, [], neighbors, prior)) {
      const { sample, scale } = choice;
      if (
        sample.section !== arm ||
        sample.incidence < 0.55 ||
        sign * sample.at[0] < shoulder + scale ||
        sample.at[2] < scene.bottom + 0.67 * scene.height ||
        (prior && distance(sample.at, seatContact(prior)) > scale / 2)
      )
        continue;
      if (!best || choice.score > best.score) best = choice;
    }
    if (!best) return seats;
    next[next.indexOf(seat)] = makeSeat(best, seat.id);
  }
  return next;
}

export function fitToolSaddles(
  body: Body,
  cuts: Cuts,
  paired: readonly IRemoval[],
  geometry: IGalleryGeometry,
  stock: readonly IMiniatureMount[],
  reference?: Seats,
): { cuts: Cuts; place(seats: Seats): Seats } | undefined {
  if (
    paired.length ||
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    geometry.sections.includes(S.LEFT_HAND) ||
    geometry.sections.includes(S.RIGHT_HAND) ||
    !arms.every(([, location, , , , id]) => {
      const tools = stock.filter((m) => m.location === location);
      return (
        tools.length === 1 &&
        tools[0].equipmentId === id &&
        tools[0].isRearMounted === false &&
        !weaponModuleStyle(tools[0])
      );
    })
  )
    return;
  const { upper, height } = galleryBounds(body);
  // Cut across the sleeve past the fasteners at its inboard end.
  const depth = height * 0.34,
    shoulder = height * 0.31;
  const mesh = stripMesh(body, G.Upper);
  const result = cuts.slice(),
    check = createSectionGeometryCheck(body);
  const single = (id: S) => {
    const matches = cuts.filter((c) => c.section === id);
    if (
      matches.length === 1 &&
      matches[0].group === G.Upper &&
      matches[0].mode === SectionCutMode.CLIP_AND_CAP
    )
      return matches[0];
  };
  for (const [sign, , forearm, arm, torso] of arms) {
    const wrist = single(forearm),
      root = single(arm),
      flank = single(torso);
    if (
      !wrist?.clipBounds ||
      wrist.plane.normal[1] !== 1 ||
      !root ||
      root.bounds ||
      root.plane.normal[0] !== sign ||
      !flank ||
      flank.plane.normal[0] !== sign ||
      sign * flank.plane.point[0] >= shoulder ||
      sign * root.plane.point[0] <= shoulder
    )
      return;
    const normal = new Vector3(sign * Math.sin(splay), Math.cos(splay), 0);
    if (!toolOnShaft(mesh, sign, normal, depth)) return;
    const proximal: ISectionCut = {
      ...root,
      plane: { normal: root.plane.normal, point: [sign * shoulder, 0, 0] },
    };
    // An unbounded oblique plane also clips the far end of the opposite
    // blade where it passes in front of the torso.
    const distal: ISectionCut = {
      ...wrist,
      plane: {
        normal: normal.toArray(),
        point: normal.multiplyScalar(depth).toArray(),
      },
      bounds: {
        lo: sign < 0 ? upper.lo : [0, upper.lo[1], upper.lo[2]],
        hi: sign < 0 ? [0, upper.hi[1], upper.hi[2]] : upper.hi,
      },
    };
    // The chain runs across the right ribs. At the old wall, cutting
    // through its elbow leaves two closed but detached shards.
    const wall: ISectionCut =
      sign < 0
        ? flank
        : {
            ...flank,
            plane: {
              normal: flank.plane.normal,
              point: [height * 0.225, 0, 0],
            },
          };
    result[cuts.indexOf(flank)] = wall;
    result[cuts.indexOf(root)] = proximal;
    result[cuts.indexOf(wrist)] = distal;
    if (
      check(proximal).length ||
      check(distal).length ||
      !closedCascade(body, result, proximal, C.BIPED) ||
      check(wall).length ||
      !closedCascade(body, result, wall, C.BIPED) ||
      !joinedFlank(body, [wall, proximal, distal], sign)
    )
      return;
  }
  const scene = seatScene(body, geometry, result);
  if (scene)
    return {
      cuts: result,
      place: (seats) => place(seats, scene, shoulder, reference),
    };
}
