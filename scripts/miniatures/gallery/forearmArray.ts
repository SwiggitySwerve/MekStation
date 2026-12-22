/**
 * A deep launcher may be the end of the arm itself. Locate the last
 * divider by its geometry and retain the full casting behind it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ILauncherOutline } from './launcherOutline';
import type { IWellGraph } from './stripWellsPatch';
import type { IRemoval } from './types';

import { components } from './bayComponents';
import { hangingGun } from './cutsHangingGun';
import { selectsExactly } from './cutsShell';
import { printedShell } from './printedInsert';
import { backs, frontFace } from './stripCandidates';
import { stripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { countOpenSeams } from './verifySeams';
import { createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];

/** A dozen cast tube walls can have free edges on the inside. A slice
 * through them would leave open seams. Require a common rear plane. */
function endOfDividers(graph: IWellGraph, id: number, lip: ILauncherOutline) {
  const local = invertFrame(lip.frame);
  const radius = Math.min(...lip.wells!.map((w) => w.radius));
  const depths: number[] = [];
  for (const p of components(graph)) {
    if (graph.mesh.shellByTriangle[p.triangles[0]] !== id) continue;
    const points = [...p.vertices].map((v) =>
      applyFrame(local, graph.points[v].toArray()),
    );
    const y = points.map((p) => p[1]);
    const depth = -Math.min(...y);
    if (
      depth < radius * 3 ||
      Math.max(...y) < -radius / 4 ||
      depth > lip.height
    )
      continue;
    if (
      points.some(
        ([x, y, z]) =>
          Math.abs(x) > lip.width / 2 + radius ||
          Math.abs(z) > lip.height / 2 + radius ||
          y > radius / 4,
      )
    )
      return;
    depths.push(depth);
  }
  if (
    depths.length < lip.wells!.length / 2 ||
    Math.max(...depths) - Math.min(...depths) > radius / 8
  )
    return;
  return Math.max(...depths) + radius / 4;
}

export function forearmArray(
  body: Body,
  graph: IWellGraph,
  id: number,
  face: ILauncherOutline,
  location: L,
): { surfaces: Body; bank: IRemoval } | undefined {
  const mesh = graph.mesh,
    shell = mesh.shells[id];
  const reach = endOfDividers(graph, id, face);
  if (!reach || reach > face.height || reach > (shell.hi[1] - shell.lo[1]) / 3)
    return;
  const center = applyFrame(face.frame, [0, -reach, 0]);
  const pad = face.width * 0.01;
  const rear =
    Math.min(
      ...face.outline.map(
        ([x, z]) => applyFrame(face.frame, [x, -reach, z])[1],
      ),
    ) - pad;
  const { lo, hi } = shell;
  // Restrict the cap to a single physical shell. A neighboring guard
  // inside the same box must not be shortened with the launcher.
  if (
    mesh.shells.some(
      (s) =>
        s.id !== id &&
        s.hi[1] >= rear &&
        s.lo[0] <= hi[0] + pad &&
        s.hi[0] >= lo[0] - pad &&
        s.lo[2] <= hi[2] + pad &&
        s.hi[2] >= lo[2] - pad,
    )
  )
    return;
  const contacts = new ShellContacts(mesh).neighbors(id);
  if (!contacts.length || contacts.some((i) => mesh.shells[i].hi[1] >= rear))
    return;
  const cut: ISectionCut = {
    section: location === L.LEFT_ARM ? S.LEFT_FOREARM : S.RIGHT_FOREARM,
    mode: Mode.CLIP_AND_CAP,
    group: G.Upper,
    clipBounds: true,
    plane: { point: center, normal: face.frame.forward },
    bounds: {
      lo: [lo[0] - pad, rear, lo[2] - pad],
      hi: [hi[0] + pad, hi[1] + pad, hi[2] + pad],
    },
  };
  const result = segmentBodySurfaces(body, [cut.section], [cut]);
  if (
    !result.capTriangles ||
    !result.removedTriangles ||
    countOpenSeams(body, result.surfaces, [cut])
  )
    return;
  const bare = stripMesh(result.surfaces, G.Upper);
  const hit = frontFace(bare, undefined, center[0], center[2], 1);
  if (
    bare.shells.length !== mesh.shells.length ||
    hit.shell === undefined ||
    Math.abs(hit.depth - center[1]) > pad * 0.01
  )
    return;
  const probe = printedShell(bare, hit.shell, face);
  if (
    face.wells!.some(
      (w) => Math.abs(probe.depth(w.x, w.z) - reach) > pad * 0.01,
    )
  )
    return;
  const { surfaces, capTriangles, removedTriangles } = result;
  return {
    surfaces,
    bank: {
      kind: 'trim' as const,
      location,
      rear: false,
      center,
      reach,
      width: face.width,
      height: face.height,
      openings: face.wells!.length,
      capTriangles,
      removedTriangles,
    },
  };
}

/** Prefer the connected gun and elbow when the joint can be traced to
 * its shoulder. Otherwise separate just the measured carrier. */
export function registerForearmArray(
  body: Body,
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
): readonly ISectionCut[] {
  const rows = paired.filter(
    (r) =>
      r.kind === 'trim' &&
      r.openings &&
      r.face?.wells?.length === r.openings &&
      r.reach &&
      r.reach > r.height / 2 &&
      (r.location === L.LEFT_ARM || r.location === L.RIGHT_ARM),
  );
  if (rows.length !== 1) return cuts;
  const [root] = rows,
    left = root.location === L.LEFT_ARM;
  const arm = cuts.find(
    (c) => c.section === (left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM),
  );
  const forearm = cuts.filter(
    (c) => c.section === (left ? S.LEFT_FOREARM : S.RIGHT_FOREARM),
  );
  if (
    arm?.mode !== Mode.REMOVE_SHELLS ||
    forearm.length !== 1 ||
    forearm[0].mode !== Mode.CLIP_AND_CAP ||
    cuts.some((c) => c.section === (left ? S.LEFT_HAND : S.RIGHT_HAND))
  )
    return cuts;
  const mesh = stripMesh(body, G.Upper);
  const carrier = mesh.shells.find((s) => backs(mesh, s, root));
  if (!carrier || carrier.triangles.some((t) => mesh.protectedFaces.has(t)))
    return cuts;
  const { lo, hi } = carrier;
  const [x, y, z] = root.center;
  if (y <= 0 || Math.abs(x) < root.width || y - lo[1] < root.height)
    return cuts;
  const torso = cuts.find(
    (c) => c.section === (left ? S.LEFT_TORSO : S.RIGHT_TORSO),
  );
  if (torso && forearm[0].plane.normal[2] === -1) {
    const joint = hangingGun(body, cuts, torso, arm, forearm[0], {
      mesh,
      carrier,
    });
    if (joint !== cuts) return joint;
  }
  const proposed: ISectionCut = {
    section: forearm[0].section,
    mode: Mode.REMOVE_SHELLS,
    group: G.Upper,
    plane: { point: [0, 0, z], normal: [0, (root.height * 0.6) / y, -1] },
    bounds: { lo, hi },
  };
  if (
    !selectsExactly(body, mesh, proposed, [carrier]) ||
    createSectionGeometryCheck(body)(proposed).length
  )
    return cuts;
  return cuts.map((c) => (c === forearm[0] ? proposed : c));
}
