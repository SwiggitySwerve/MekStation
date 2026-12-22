/**
 * A flat pair of blank shoulder doors can locate a launcher even when
 * there are no printed bores to remove. Never count a door as a weapon.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import {
  HardpointFacing,
  HEEL_INSET,
  SectionCutMode,
  type ISectionCut,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { ISlicePiece } from './stripCandidates';
import type { IWellGraph } from './stripWellsPatch';
import type { IRemoval } from './types';

import { fitBlankPanel } from './blankPanel';
import { launcherTargets, towers } from './raisedRacks';
import { seatContact } from './seats';
import { uprightSlices } from './shoulderContacts';
import { galleryBounds, galleryEyes, stripMesh } from './stripMesh';
import { LIP_TOLERANCE, plates, wellGraph } from './stripWells';
import { diskRim } from './stripWellsPatch';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

const sides = [
  [-1, L.LEFT_TORSO, S.LEFT_TORSO, S.LEFT_UPPER_ARM, S.LEFT_FOREARM],
  [1, L.RIGHT_TORSO, S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM],
] as const;

interface IPanel {
  readonly location: L;
  readonly section: S;
  readonly face: Box3;
}

/** A complete triangulated square must occupy each tower's front, with
 * a closed perimeter and no gaps, raised tips or holes inside the rim. */
function readDoor(
  graph: IWellGraph,
  plane: ReturnType<typeof plates>[number],
  tower: ISlicePiece,
  sign: number,
  tolerance: number,
) {
  const { mesh, points } = graph;
  const faces = new Set(
    plane.faces.filter((f) => sign * points[mesh.indices[3 * f]].x > 0),
  );
  const rim = diskRim(graph, plane, faces, tolerance);
  if (!rim) return;
  const box = new Box3().setFromPoints(rim.map((v) => points[v]));
  const { min, max } = box;
  const width = max.x - min.x,
    height = max.z - min.z;
  if (
    Math.abs(min.x - tower.lo[0]) > tolerance ||
    Math.abs(max.x - tower.hi[0]) > tolerance ||
    Math.abs(max.z - tower.hi[1]) > tolerance ||
    Math.abs(max.y + tower.lo[2]) > tolerance ||
    max.y - min.y > tolerance ||
    Math.abs(height - width) > width / 20
  )
    return;
  for (const x of [min.x, max.x])
    for (const z of [min.z, max.z])
      if (
        !rim.some(
          (v) =>
            Math.abs(points[v].x - x) <= tolerance &&
            Math.abs(points[v].z - z) <= tolerance,
        )
      )
        return;
  for (const v of rim) {
    const { x, z } = points[v];
    if (Math.min(x - min.x, max.x - x, z - min.z, max.z - z) > tolerance)
      return;
  }
  for (const p of points) {
    if (p.x < min.x || p.x > max.x || p.z < min.z || p.z > max.z) continue;
    if (p.y > max.y + tolerance) return;
  }
  return box;
}

function doors(
  seats: readonly ISeatHardpoint[],
  panels: readonly IPanel[],
): readonly ISeatHardpoint[] {
  const result = seats.slice();
  for (const {
    location,
    section,
    face: { min, max },
  } of panels) {
    const flank = seats.filter(
      (s) => s.location === location && s.facing === HardpointFacing.FRONT,
    );
    const [gun] = flank;
    if (
      flank.length !== 1 ||
      gun.group !== G.Upper ||
      gun.section !== section ||
      gun.barrelFit ||
      gun.podFace ||
      gun.saddle ||
      gun.emptyCover ||
      gun.weaponLayouts ||
      seatContact(gun)[2] >= min.z
    )
      return seats;
    const id = gun.id + '-2';
    const { scale } = gun.anchor.rest;
    result.push(
      fitBlankPanel(
        {
          ...gun,
          id,
          anchor: {
            ...gun.anchor,
            seatId: id,
            rest: {
              origin: [
                (min.x + max.x) / 2,
                (min.y + max.y) / 2 - HEEL_INSET * scale,
                (min.z + max.z) / 2,
              ],
              forward: [0, 1, 0],
              up: [0, 0, 1],
              scale,
            },
          },
        },
        max.x - min.x,
        max.z - min.z,
      ),
    );
  }
  return result;
}

export function fitBlankShoulders(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  configuration: C,
  stock: readonly IMiniatureMount[],
):
  | {
      cuts: readonly ISectionCut[];
      place(seats: readonly ISeatHardpoint[]): readonly ISeatHardpoint[];
    }
  | undefined {
  if (configuration !== C.BIPED || paired.length) return;
  const head = cuts.find((c) => c.section === S.HEAD);
  if (
    !head?.clipBounds ||
    !head.bounds ||
    head.group !== G.Upper ||
    head.plane.normal[1] !== 1
  )
    return;
  const requests = launcherTargets(stock);
  if (
    requests.length !== 2 ||
    parseStyle(requests[0].style).variant !== 'lrm' ||
    !sides.every(([, location]) =>
      requests.some(
        ({ mount, style }) =>
          mount.location === location &&
          mount.isRearMounted === false &&
          style === requests[0].style,
      ),
    )
  )
    return;
  const { eye, headGroup } = galleryEyes(body, G.Upper);
  const { upper, height } = galleryBounds(body);
  const roof = upper.hi[2];
  if (!eye.has || headGroup !== G.Upper || roof <= eye.hi[2]) return;
  const mesh = stripMesh(body, G.Upper);
  const cap = uprightSlices(mesh)(roof - (roof - eye.hi[2]) / 4);
  const pair = towers(cap, Math.max(-head.bounds.lo[0], head.bounds.hi[0]));
  if (!pair || cap.length !== pair.length) return;
  const graph = wellGraph(mesh);
  const tolerance = height * LIP_TOLERANCE;
  const banks = plates(graph, 1, height).filter(
    (p) =>
      p.shell === pair[0].shell &&
      p.normal.y > 0.99999 &&
      Math.abs(p.d + pair[0].lo[2]) < tolerance &&
      Math.abs(p.d + pair[1].lo[2]) < tolerance,
  );
  if (banks.length !== 1) return;
  const result = cuts.slice();
  const check = createSectionGeometryCheck(body);
  const panels: IPanel[] = [];
  for (const [i, [sign, location, section, arm, forearm]] of sides.entries()) {
    const tower = pair[i];
    const face = readDoor(graph, banks[0], tower, sign, tolerance);
    if (!face || face.min.z <= eye.hi[2] || face.max.y >= head.plane.point[1])
      return;
    const flank = cuts.filter(
      (c) =>
        c.section === section || c.section === arm || c.section === forearm,
    );
    const side = flank.find((c) => c.section === section),
      shoulder = flank.find((c) => c.section === arm),
      distal = flank.find((c) => c.section === forearm);
    if (
      flank.length !== 3 ||
      !side ||
      !shoulder ||
      !distal ||
      flank.some(
        (c) => c.group !== G.Upper || c.mode !== SectionCutMode.CLIP_AND_CAP,
      ) ||
      side.bounds ||
      shoulder.bounds ||
      side.plane.normal[0] !== sign ||
      shoulder.plane.normal[0] !== sign ||
      distal.plane.normal[1] !== 1 ||
      distal.plane.point[1] <= face.max.y
    )
      return;
    const inner = sign < 0 ? -face.max.x : face.min.x;
    const width = face.max.x - face.min.x;
    const wall = sign * side.plane.point[0];
    const armEdge = sign * shoulder.plane.point[0];
    const rear = -tower.hi[2];
    if (
      Math.abs(inner - wall) > width / 100 ||
      armEdge <= inner ||
      armEdge >= inner + width ||
      rear <= upper.lo[1]
    )
      return;
    // Keep the original torso wall at the engine. Angle it only enough
    // to clear the inside edge from the back of the tower to its front.
    const slope = Math.max(
      0,
      (wall - inner + width / 2000) / (rear - upper.lo[1]),
    );
    if (
      wall - slope * (upper.hi[1] - upper.lo[1]) <=
      Math.max(-head.bounds.lo[0], head.bounds.hi[0])
    )
      return;
    const length = Math.hypot(1, slope);
    const torso: ISectionCut = {
      ...side,
      plane: {
        point: [side.plane.point[0], upper.lo[1], 0],
        normal: [sign / length, slope / length, 0],
      },
    };
    const floor = face.min.z - width / 200;
    if (
      graph.points.some(
        (p) =>
          sign * p.x > armEdge &&
          p.z > floor &&
          (sign * p.x > inner + width + tolerance ||
            p.y < rear - tolerance ||
            p.y > face.max.y + tolerance),
      )
    )
      return;
    const bounded: ISectionCut = {
      ...shoulder,
      clipBounds: true,
      bounds: {
        lo: [
          sign === 1 ? wall : upper.lo[0] - tolerance,
          upper.lo[1] - tolerance,
          upper.lo[2] - tolerance,
        ],
        hi: [
          sign === 1 ? upper.hi[0] + tolerance : -wall,
          upper.hi[1] + tolerance,
          floor,
        ],
      },
    };
    result[cuts.indexOf(side)] = torso;
    result[cuts.indexOf(shoulder)] = bounded;
    if (
      [torso, bounded].some(
        (c) =>
          check(c).length || !closedCascade(body, result, c, configuration),
      )
    )
      return;
    panels.push({ location, section, face });
  }
  return { cuts: result, place: (seats) => doors(seats, panels) };
}
