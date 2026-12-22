/**
 * Read a sloped web with raised missile tips or recessed wells. The
 * feature may be oblique to its web, so measure the mouth at the rim.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  loopArea,
  traceLoops,
  type Uv2,
} from '@/components/gameplay/miniatureHierarchy/planarClip';

import type { ILauncherOutline } from './launcherOutline';
import type {
  IWell,
  IWellGraph,
  IWellPatch,
  IWellPlane,
} from './stripWellsPatch';

import { weldedOutline } from './launcherOutline';
import { uprightSlices } from './shoulderContacts';
import { basin } from './stripWells';
import {
  along,
  closePlate,
  patchSurface,
  wellDepthFits,
} from './stripWellsPatch';
import { oneBank } from './wellPattern';

type Web = IWellPlane & { readonly faces: readonly number[] };

interface ISlopedPanel {
  readonly patch: IWellPatch;
  readonly reach: number;
  readonly face: ILauncherOutline & Required<Pick<ILauncherOutline, 'wells'>>;
}

const front = (points: readonly Vector3[], i: number): Uv2 => [
  points[i].x,
  -points[i].z,
];

/** Some prints have unwelded edges on a blind floor or a fused edge
 * within a tip. Inspect the entire interface with retained material.
 * Every shared edge needs two opposed faces in a single closed loop. */
function border(
  data: IWellGraph,
  plane: IWellPlane,
  faces: ReadonlySet<number>,
  onWeb: (id: number) => boolean,
): number[] | undefined {
  const { mesh, points } = data;
  const { indices } = mesh;
  const edges: [number, number][] = [];
  const starts = new Set<number>();
  for (const f of faces) {
    if (mesh.protectedFaces.has(f) || mesh.shellByTriangle[f] !== plane.shell)
      return;
    for (let j = 0; j < 3; j++) {
      const a = indices[3 * f + j],
        b = indices[3 * f + ((j + 1) % 3)];
      const pair = along(data, a, b);
      const other = pair.find((g) => !faces.has(g));
      if (other === undefined) continue;
      if (
        pair.length !== 2 ||
        starts.has(a) ||
        !onWeb(a) ||
        !onWeb(b) ||
        mesh.protectedFaces.has(other) ||
        mesh.shellByTriangle[other] !== plane.shell
      )
        return;
      const opposite = [0, 1, 2].some(
        (k) =>
          indices[3 * other + k] === b &&
          indices[3 * other + ((k + 1) % 3)] === a,
      );
      if (!opposite) return;
      starts.add(a);
      edges.push([a, b]);
    }
  }
  const loops = traceLoops(edges, (i) => front(points, i));
  if (loops.length === 1 && loops[0].length === edges.length) return loops[0];
}

export { border as webBorder };

/** Flip the plane for raised tips. Only the sign of the walk changes.
 * Reject extra small pockets instead of choosing a subset by stock count. */
function features(
  data: IWellGraph,
  plane: Web,
  raised: boolean,
  height: number,
  tolerance: number,
  onWeb: (id: number) => boolean,
) {
  const { mesh, points, incident } = data;
  const inward = raised
    ? { ...plane, normal: plane.normal.clone().negate(), d: -plane.d }
    : plane;
  const lip = new Set<number>();
  for (const f of plane.faces)
    for (let i = 3 * f; i < 3 * f + 3; i++)
      if (onWeb(mesh.indices[i])) lip.add(mesh.indices[i]);
  const seen = new Set<number>();
  const wells: IWell[] = [];
  for (const v of lip)
    for (const f of incident[v])
      for (let i = 3 * f; i < 3 * f + 3; i++) {
        const u = mesh.indices[i];
        if (seen.has(u) || inward.normal.dot(points[u]) >= inward.d - tolerance)
          continue;
        const part = basin(data, inward, u, seen, height, tolerance);
        if (!part) continue;
        const rim = border(data, plane, part.faces, onWeb);
        if (!rim) return;
        const bounds = new Box3().setFromPoints(rim.map((j) => points[j]));
        const mouth = bounds.getCenter(new Vector3());
        mouth.addScaledVector(plane.normal, plane.d - plane.normal.dot(mouth));
        const area = loopArea(rim, (j) => front(points, j)) / plane.normal.y;
        if (!wellDepthFits(part.depth, Math.sqrt(area / Math.PI))) return;
        wells.push({ ...part, mouth, rim, area });
      }
  return wells;
}

/** The launcher face is narrower than its carrier. A wall through the
 * mouth grid leaves an upright sliver after torso loss. Require the same
 * isolated tower at two heights between the shoulder and the roof. */
function carrierWidth(
  slice: ReturnType<typeof uprightSlices>,
  shell: number,
  bounds: Box3,
) {
  const { x } = bounds.getCenter(new Vector3());
  const { x: width, z: height } = bounds.getSize(new Vector3());
  let span = width;
  for (const rise of [0.75, 0.85]) {
    const towers = slice(bounds.min.z + height * rise).filter(
      (p) => p.shell === shell && p.lo[0] < x && p.hi[0] > x,
    );
    if (towers.length !== 1) return;
    const [p] = towers;
    if (
      p.protected ||
      p.crossings < 3 ||
      p.lo[0] * p.hi[0] <= 0 ||
      p.hi[0] - p.lo[0] < width * 0.8
    )
      return;
    span = Math.max(span, 2 * (x - p.lo[0]), 2 * (p.hi[0] - x));
  }
  if (span <= width * 1.6 && span < Math.abs(x)) return span;
}

/** Some of the artist's tube outlines are painted onto the web. Reuse
 * those exact triangles with the cap material to leave a blank panel. */
function blankPanel(
  data: IWellGraph,
  patch: IWellPatch,
  disk: ReadonlySet<number>,
): IWellPatch {
  const { indices, materialByTriangle } = data.mesh;
  const dropped = new Set(patch.removed);
  const { material } = patch.patch;
  const repaint = [...disk].filter(
    (f) => !dropped.has(f) && materialByTriangle[f] !== material,
  );
  if (!repaint.length) return patch;
  const web = patchSurface(
    data,
    material,
    repaint.map(
      (f) => [indices[3 * f], indices[3 * f + 1], indices[3 * f + 2]] as const,
    ),
  );
  return {
    ...patch,
    patch: merge([patch.patch, web])[0],
    removed: [...patch.removed, ...repaint],
  };
}

export function slopedPanels(
  data: IWellGraph,
  plane: Web,
  raised: boolean,
  height: number,
  lowest: number,
  expected: number,
): readonly ISlopedPanel[] | undefined {
  const { mesh, points } = data;
  const { normal, d, shell } = plane;
  // A seam on an oblique bore can sit much closer to the web than a
  // decimated bevel. Keep the seam on the wall that is being removed.
  const tolerance = height * 0.000002;
  const onWeb = (i: number) => Math.abs(normal.dot(points[i]) - d) < tolerance;
  const all = features(data, plane, raised, height, tolerance, onWeb);
  if (!all || all.length < 2 * expected || all.length % 2) return;
  const depths = all.map((w) => w.depth).sort((a, b) => a - b);
  if (depths[0] < depths[depths.length - 1] * (raised ? 0.75 : 0.98)) return;
  const slice = uprightSlices(mesh);
  const panels = [];
  for (const side of [-1, 1]) {
    const wells = all.filter((w) => side * w.mouth.x > 0);
    if (wells.length * 2 !== all.length || !oneBank(wells)) return;
    const disk = new Set(wells.flatMap((w) => [...w.faces]));
    for (const f of mesh.shells[shell].triangles) {
      if (
        [0, 1, 2].every((j) => {
          const i = mesh.indices[3 * f + j];
          return side * points[i].x > 0 && onWeb(i);
        })
      )
        disk.add(f);
    }
    const rim = border(data, plane, disk, onWeb);
    if (!rim || rim.some((i) => points[i].z <= lowest)) return;
    const bounds = new Box3().setFromPoints(rim.map((i) => points[i]));
    const width = carrierWidth(slice, shell, bounds);
    if (!width) return;
    const center = bounds.getCenter(new Vector3());
    center.addScaledVector(normal, d - center.dot(normal));
    const lip = weldedOutline(
      points,
      rim,
      wells.map((w) => w.rim),
      center,
      normal,
      bounds.getSize(new Vector3()).length(),
    );
    if (!lip?.wells) return;
    const patch = closePlate(data, plane, wells, bounds, 1);
    if (!patch) return;
    // A raised bank replaces the measured tips. Recesses only need a
    // shallow cover over the flat repair, proportional to their bore depth.
    const reach = depths[depths.length / 2] * (raised ? 1 : 0.25);
    const origin = new Vector3(...lip.frame.origin)
      .addScaledVector(normal, reach)
      .toArray();
    panels.push({
      patch: blankPanel(data, { ...patch, width }, disk),
      reach,
      face: { ...lip, wells: lip.wells, frame: { ...lip.frame, origin } },
    });
  }
  return panels;
}
