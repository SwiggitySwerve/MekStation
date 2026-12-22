/**
 * Trimming the Archer's printed sleeves leaves a six-sided lug on each
 * forearm with an open round bore in its face. Every stock weapon covers
 * it, but the ARC-7L and a custom loadout can leave the arm empty. Close
 * the lug with armour that belongs to the forearm (owner ruling for the
 * equivalent UrbanMech socket, 2026-12-21: "Armour plate cap").
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripResult } from './types';

import { galleryBounds, StripEdits, stripMesh } from './stripMesh';
import { basin, LIP_TOLERANCE, wellGraph } from './stripWells';
import { diskRim, patchSurface, type IWellGraph } from './stripWellsPatch';

/** One trimmed sleeve: the cut face and the muzzle axis it was cut from. */
export interface IArcherLug {
  readonly location: L;
  readonly point: FrameVec3;
  readonly normal: FrameVec3;
  /** Width of the old sleeve. */
  readonly width: number;
}

/** The raised plate follows the lug's own outline, shrunk towards the old
 * bore. Stock breeches sit right on the outer face, so the plate stays
 * inside the part of it that stock weapons stand clear of, seen along the
 * bore. The low base lip of some custom guns sits just below its face. */
const PLATE = 0.6,
  PLATE_FACE = 0.53,
  /** Fractions of the old sleeve's width, about two print units. */
  RISE = 0.06,
  BEVEL = 0.035;

type Face = [number, number, number];

/** The flat ring the trim left, without other faces that share its plane,
 * and the blind bore behind its mouth. The lug's own outer sides drop into
 * a second trench, so only a walk started inside the mouth finds the bore. */
function collarAndBore(
  { mesh, points, incident }: IWellGraph,
  { normal, point, width }: IArcherLug,
  size: number,
) {
  const tolerance = size * LIP_TOLERANCE;
  const n = new Vector3(...normal),
    hub = new Vector3(...point),
    d = n.dot(hub);
  const ids = (f: number) => [...mesh.indices.subarray(3 * f, 3 * f + 3)];
  const inMouth = (i: number) =>
    points[i].clone().sub(hub).projectOnPlane(n).length() < width / 3;
  const flat = new Set(
    [...mesh.materialByTriangle.keys()].filter(
      (f) =>
        mesh.materialByTriangle[f] === M.Frame &&
        ids(f).every((i) => Math.abs(n.dot(points[i]) - d) < tolerance),
    ),
  );
  const collar = new Set([...flat].filter((f) => ids(f).some(inMouth)));
  for (const f of collar)
    for (const i of ids(f))
      for (const g of incident[i]) if (flat.has(g)) collar.add(g);
  const start = [...collar]
    .flatMap(ids)
    .flatMap((i) => incident[i].flatMap(ids))
    .find((i) => inMouth(i) && n.dot(points[i]) < d - tolerance);
  if (start === undefined) return;
  const plane = {
    normal: n,
    d,
    shell: mesh.shellByTriangle[incident[start][0]],
  };
  const bore = basin({ mesh, points, incident }, plane, start, new Set(), size);
  return bore && { plane, removed: [...collar, ...bore.faces] };
}

/** Swap the collar and its whole bore for a flat armour face on the same
 * perimeter, carrying a bevelled plate. The forearm stays one closed shell. */
function capLug(
  graph: IWellGraph,
  lug: IArcherLug,
  size: number,
  edits: StripEdits,
): boolean {
  const { points } = graph;
  const n = new Vector3(...lug.normal),
    hub = new Vector3(...lug.point);
  const found = collarAndBore(graph, lug, size);
  if (!found) return false;
  const { plane, removed } = found,
    support = new Set<number>();
  // The old outer edge must be the only boundary of what comes off.
  const rim = diskRim(
    graph,
    plane,
    new Set(removed),
    size * LIP_TOLERANCE,
    support,
  );
  if (!rim) return false;
  const corners = points.slice();
  const ring = (scale: number, lift: number) =>
    rim.map(
      (i) =>
        corners.push(
          points[i]
            .clone()
            .sub(hub)
            .multiplyScalar(scale)
            .add(hub)
            .addScaledVector(n, lift * lug.width),
        ) - 1,
    );
  const rings = [
    rim,
    ring(PLATE, 0),
    ring(PLATE, RISE - BEVEL),
    ring(PLATE_FACE, RISE),
  ];
  const middle =
    corners.push(hub.clone().addScaledVector(n, RISE * lug.width)) - 1;
  const faces: Face[] = [];
  for (let k = 1; k < rings.length; k++) {
    const outer = rings[k - 1],
      inner = rings[k];
    for (let i = 0; i < rim.length; i++) {
      const j = (i + 1) % rim.length;
      faces.push([outer[i], outer[j], inner[j]]);
      faces.push([outer[i], inner[j], inner[i]]);
    }
  }
  const face = rings[rings.length - 1];
  face.forEach((v, i) => faces.push([v, face[(i + 1) % face.length], middle]));
  const patch = patchSurface({ ...graph, points: corners }, M.Armor, faces);
  return edits.closeWells(removed, patch, [...support]);
}

/** Run only after the stripped arms are confirmed: that proof looks down
 * the open bore at the floor on which the replacement weapon seats. */
export function capArcherArms(
  strip: IStripResult,
  lugs: readonly IArcherLug[],
): IStripResult | undefined {
  const { height } = galleryBounds(strip.surfaces);
  const mesh = stripMesh(strip.surfaces, G.Upper),
    graph = wellGraph(mesh);
  const edits = new StripEdits(mesh);
  if (!lugs.every((lug) => capLug(graph, lug, height, edits))) return;
  return { ...strip, surfaces: edits.apply(strip.surfaces) };
}
