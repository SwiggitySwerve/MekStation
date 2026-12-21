/**
 * A protected helmet can carry a recessed six-cell launcher across the
 * glass mask. Register a shallow insert on the existing holes. Never edit
 * the helmet or promote that observation to a successful weapon removal.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { IPodWell } from '@/components/gameplay/miniatureHierarchy/podProfile';

import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  HardpointFacing,
  HEEL_INSET,
  type ISeatHardpoint,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IGalleryPrint } from './selection';
import type { IStripResult } from './types';

import { roundRing } from './barrelSections';
import { fitBlankPanel } from './blankPanel';
import { distance, makeSeat } from './seats';
import { frontFace, removalShortfall } from './stripCandidates';
import { galleryEyes, stripMesh } from './stripMesh';
import { span } from './stripShellGeometry';

export interface IRetainedRack {
  readonly center: FrameVec3;
  readonly brow: number;
  readonly pitch: number;
  readonly depth: number;
  readonly wells: readonly IPodWell[];
}

const missing = removalShortfall(
  { location: L.HEAD, rear: false, openings: 6 },
  0,
  1,
);

function inspect(
  strip: IStripResult,
  reference?: IRetainedRack,
): IRetainedRack | undefined {
  if (
    !strip.warnings.includes(missing) ||
    strip.removals.some((r) => r.location === L.HEAD)
  )
    return;
  const { eye, headGroup } = galleryEyes(strip.surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const mesh = stripMesh(strip.surfaces, G.Upper);
  const racks = mesh.shells.filter(
    (s) =>
      s.hi[1] === eye.hi[1] &&
      s.lo[0] < 0 &&
      s.hi[0] > 0 &&
      Math.abs(span(s, 0) / span(s, 2) - 1.5) < 0.01 &&
      s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  if (racks.length !== 1) return;
  const [rack] = racks;
  const pitch = span(rack, 0) / 3;
  const x = (rack.lo[0] + rack.hi[0]) / 2,
    y = rack.hi[1],
    z = (rack.lo[2] + rack.hi[2]) / 2;
  const center: FrameVec3 = [x, y, z];
  if (
    reference &&
    (distance(center, reference.center) > pitch * 0.05 ||
      Math.abs(reference.pitch - pitch) > 0.01 * pitch)
  )
    return;
  const web = frontFace(mesh, undefined, x, z, 1);
  if (web.shell !== rack.id || y - web.depth > 0.08 * pitch) return;
  const ids = new Set(
    rack.triangles.flatMap((t) =>
      [0, 1, 2].map((i) => mesh.indices[3 * t + i]),
    ),
  );
  const points = Array.from(ids, (i) =>
    new Vector3().fromArray(mesh.positions, 3 * i),
  );
  const face = points.filter((p) => y - p.y < pitch * 1e-4);
  const wells: IPodWell[] = [];
  const depths: number[] = [];
  for (const col of [-1, 0, 1])
    for (const row of [-0.5, 0.5]) {
      const cx = x + pitch * col,
        cz = z + pitch * row;
      const hit = frontFace(mesh, undefined, cx, cz, 1);
      const depth = y - hit.depth;
      if (hit.shell !== rack.id || depth < 0.3 * pitch || depth > 0.5 * pitch)
        return;
      depths.push(depth);
      // Exclude corners and new points on material boundaries. The studio
      // rims must each fit a complete circle. The coarser plate must retain
      // a corresponding rim and multiple floor samples at every opening.
      const radial = (p: Vector3) => Math.hypot(p.x - cx, p.z - cz);
      const floor = reference?.depth ?? depth;
      const samples = points.filter(
        (p) =>
          Math.abs(y - p.y - floor) < 0.005 * pitch &&
          radial(p) > 0.16 * pitch &&
          radial(p) < 0.2 * pitch,
      );
      if (samples.length < 2) return;
      const measured = reference?.wells[wells.length];
      const rim = face.filter(
        (p) =>
          Math.abs(radial(p) - (measured?.radius ?? 0.375 * pitch)) <
          0.003 * pitch,
      );
      if (measured) {
        if (!rim.length) return;
        wells.push(measured);
      } else {
        const ring = roundRing(rim, 0.85 * Math.PI);
        if (
          !ring ||
          rim.length < 6 ||
          Math.hypot(ring.x - cx, ring.z - cz) > 0.005 * pitch
        )
          return;
        wells.push({ x: ring.x - x, z: ring.z - z, radius: ring.radius });
      }
    }
  if (!reference && Math.max(...depths) - Math.min(...depths) > 0.01 * pitch)
    return;
  // The centerlines all miss the brow. Probe the top of the middle
  // opening, then use the full projecting edge of that helmet shell.
  // A sloping board triangle can be closer at the edge than at the probe.
  const top = frontFace(mesh, undefined, x, z + pitch / 2 + wells[3].radius, 1);
  if (
    top.shell === undefined ||
    top.shell === rack.id ||
    top.triangle === undefined ||
    mesh.materialByTriangle[top.triangle] !== M.Helmet ||
    top.depth <= y
  )
    return;
  const brow = mesh.shells[top.shell].hi[1];
  const depth = Math.max(...depths);
  if (
    brow - y > depth ||
    (reference && Math.abs(brow - reference.brow) > 0.01 * pitch)
  )
    return;
  return { center, brow, pitch, depth, wells };
}

export function pairedRetainedRack({
  stockId,
  stock,
  score,
  studio,
  board,
}: IGalleryPrint): IRetainedRack | undefined {
  if (!score.identified || score.paired + 1 !== score.requested) return;
  const status = stock.find((r) => r.id === stockId)?.status;
  if (!status || status.issues) return;
  const guns = status.weapons.filter((w) => w.location === L.HEAD);
  if (
    guns.length !== 1 ||
    guns[0].style !== 'streak.srm.s1.r6' ||
    guns[0].isRearMounted !== false
  )
    return;
  const rack = inspect(studio.strip);
  if (!rack) return;
  const low = inspect(board.strip, rack);
  if (low) return { ...rack, brow: Math.max(rack.brow, low.brow) };
}

export function fitRetainedRack(
  seats: readonly ISeatHardpoint[],
  cuts: readonly ISectionCut[],
  rack?: IRetainedRack,
): readonly ISeatHardpoint[] {
  if (!rack) return seats;
  const head = cuts.find((c) => c.section === S.HEAD && c.group === G.Upper);
  if (!head?.bounds || head.plane.normal[2] !== 1) return seats;
  const {
    center: [x, y, z],
    brow,
    pitch,
    depth,
    wells,
  } = rack;
  // The four chamfers leave the rounded helmet corners visible.
  // Leave half the web between the original rim and each housing edge.
  // Matching the outside dimensions exactly would make the walls coplanar.
  const inset = (0.5 - Math.max(...wells.map((w) => w.radius)) / pitch) / 2;
  const outline = [
    [-1.25, -1],
    [1.25, -1],
    [1.5, -0.75],
    [1.5, 0.75],
    [1.25, 1],
    [-1.25, 1],
    [-1.5, 0.75],
    [-1.5, -0.75],
  ].map((row) => row.map((v) => v - Math.sign(v) * inset));
  if (
    outline.some(
      ([a, b]) =>
        z + b * pitch <= head.plane.point[2] ||
        !inBounds(x + a * pitch, y, z + b * pitch, head.bounds!) ||
        !inBounds(x + a * pitch, brow, z + b * pitch, head.bounds!),
    )
  )
    return seats;
  return seats.map((seat) => {
    if (
      seat.location !== L.HEAD ||
      seat.group !== G.Upper ||
      seat.section !== S.HEAD ||
      seat.facing !== HardpointFacing.FRONT ||
      seat.podFace ||
      seat.barrelFit ||
      seat.emptyCover
    )
      return seat;
    const scale = seat.anchor.rest.scale;
    // Seat the shallow wells at the brow. Extending just the front would
    // deepen the tubes and leave helmet material inside them. Extend the
    // backing by the same distance to retain the original rear contact.
    const placed = makeSeat(
      {
        score: 0,
        sample: { ...seat, at: [x, brow, z], incidence: 1, pixel: 0 },
        forward: [0, 1, 0],
        up: [0, 0, 1],
        scale,
      },
      seat.id,
    );
    const face = fitBlankPanel(
      placed,
      pitch * (3 - 2 * inset),
      pitch * (2 - 2 * inset),
      depth / 4,
      HEEL_INSET * scale + (brow - y),
    );
    const profile = {
      outline: outline.map(
        ([a, b]) => [(a * pitch) / scale, (b * pitch) / scale] as const,
      ),
      wells: wells.map((w) => ({
        x: w.x / scale,
        z: w.z / scale,
        radius: w.radius / scale,
      })),
    };
    return { ...face, podFace: { ...face.podFace!, profile } };
  });
}
