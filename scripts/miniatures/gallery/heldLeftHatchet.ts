/**
 * A left axe can have a detached pommel and a shoulder cast
 * together with the upper arm. Follow the print's rings and joints.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  loopArea,
  traceLoops,
} from '@/components/gameplay/miniatureHierarchy/planarClip';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IHeldTool, IHeldToolInput } from './heldTool';
import type { IStripMesh } from './stripMesh';
import type { IGalleryGeometry, IStripResult } from './types';

import { crosses, meshTree } from '../mounts/checks';
import { roundRing } from './barrelSections';
import { panelTopology } from './chestWells';
import { galleryCutPlan } from './cuts';
import { selectsExactly } from './cutsShell';
import { fitLeftHatchet } from './hatchetFit';
import { forearmBounds, heldArmPlan } from './heldArm';
import { envelope, supportedHand } from './repairArm';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { shellTree, span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { wellGraph } from './stripWells';
import { hatchetGrip, inToolHand, pairedGrip } from './toolGrip';
import { createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];

/** The two open rings have different vertex counts even within one
 * resolution. Fit each independently in the grip frame and require the
 * same axis, radius and end plane with opposite boundary winding. */
function pommel(
  mesh: IStripMesh,
  blade: Shell,
  grip: IFrame,
  links: ShellContacts,
) {
  const data = wellGraph(mesh),
    topology = panelTopology(data);
  const origin = new Vector3(...grip.origin),
    up = new Vector3(...grip.up),
    forward = new Vector3(...grip.forward);
  const right = forward.clone().cross(up);
  const local = (i: number) => {
    const v = data.points[i].clone().sub(origin);
    return new Vector3(right.dot(v), up.dot(v), forward.dot(v));
  };
  const uv = (i: number) => [local(i).x, local(i).z] as const;
  function rim(s: Shell) {
    const edges = topology.border(new Set(s.triangles));
    const loops = traceLoops(edges, uv).filter((loop) =>
      loop.every((i) => local(i).y < 0),
    );
    const [loop] = loops;
    if (
      loops.length !== 1 ||
      (s !== blade && edges.length !== loop.length) ||
      loopArea(loop, uv) * (s === blade ? 1 : -1) <= 0
    )
      return;
    const points = loop.map(local),
      circle = roundRing(points, Math.PI * 0.75);
    if (!circle || Math.hypot(circle.x, circle.z) > circle.radius / 3) return;
    const end = points.reduce((a, p) => a + p.y, 0) / points.length;
    if (points.some((p) => Math.abs(p.y - end) > circle.radius * 0.05)) return;
    return { ...circle, end };
  }
  const ring = rim(blade);
  if (!ring) return;
  const candidates = mesh.shells.filter((s) => {
    if (
      s === blade ||
      s.hi[0] >= 0 ||
      s.lo[2] >= blade.lo[2] ||
      [0, 1, 2].some((i) => span(s, i) > 3 * ring.radius) ||
      links.neighbors(s.id).length
    )
      return false;
    const cap = rim(s);
    return (
      cap &&
      Math.hypot(
        cap.x - ring.x,
        cap.z - ring.z,
        cap.radius - ring.radius,
        cap.end - ring.end,
      ) <
        ring.radius * 0.02
    );
  });
  if (candidates.length === 1) return candidates[0];
}

function extract(
  input: IHeldToolInput,
  level: MountLevel,
  instanceId: string,
): IHeldTool | undefined {
  const raw = input[level],
    { asset } = input;
  const mesh = stripMesh(raw, G.Upper),
    { height, floor } = galleryBounds(raw);
  const blades = mesh.shells.filter(
    (s) =>
      s.hi[0] < 0 &&
      s.lo[2] > floor &&
      Math.hypot(span(s, 1), span(s, 2)) > height / 2,
  );
  if (blades.length !== 1) return;
  const [blade] = blades;
  const links = new ShellContacts(mesh),
    neighbors = links.neighbors(blade.id);
  if (neighbors.length < 2) return;
  const grip =
    hatchetGrip(mesh, blade.id, neighbors) ??
    hatchetGrip(mesh, blade.id, neighbors, 'y');
  if (!grip) return;
  const cap = pommel(mesh, blade, grip, links);
  const edits = new StripEdits(mesh);
  if (!cap || !edits.remove([...blade.triangles, ...cap.triangles])) return;
  const body = edits.apply(raw),
    tool = edits.removed(raw);
  return {
    owner: S.LEFT_HAND,
    location: L.LEFT_ARM,
    equipmentId: 'hatchet',
    instanceId,
    level,
    modelId: asset.id,
    sourceHash: asset.sourceHash,
    inputHash: asset[level].sha256,
    shell: blade.id,
    fastener: cap.id,
    grip,
    body,
    tool,
  };
}

export function pairedLeftHatchet(
  input: IHeldToolInput,
  instanceId: string,
): Readonly<Record<MountLevel, IHeldTool>> | undefined {
  if (input.asset.designId !== input.asset.id) return;
  const studio = extract(input, MountLevel.Studio, instanceId);
  const board = studio && extract(input, MountLevel.Board, instanceId);
  const height = galleryBounds(input.studio).height;
  const pair = pairedGrip(studio, board, height);
  if (!pair) return;
  const high = fitLeftHatchet(pair.studio);
  const low = high && fitLeftHatchet(pair.board);
  if (!high || !low || high.adjustment !== low.adjustment) return;
  return pairedGrip(high, low, height);
}

/** The shaft touches every finger. After ranged stripping, only the palm
 * may lead out of the hand, through a single cuff to the upper arm. */
export function leftHatchetPlan(
  held: IHeldTool,
  strip: IStripResult,
  geometry: IGalleryGeometry,
): ReturnType<typeof galleryCutPlan> | undefined {
  const { surfaces } = strip;
  const mesh = stripMesh(surfaces, G.Upper),
    links = new ShellContacts(mesh);
  const tool = meshTree(held.originalTool ?? held.tool);
  const hand = mesh.shells.filter((s) => crosses(tool, shellTree(mesh, s.id)));
  const adjacent = (s: Shell) =>
    links.neighbors(s.id).map((id) => mesh.shells[id]);
  const joints = hand.flatMap((s) =>
    adjacent(s)
      .filter((t) => !hand.includes(t))
      .map((t) => [s, t]),
  );
  if (hand.length < 2 || joints.length !== 1) return;
  const [[palm, cuff]] = joints;
  const arms = adjacent(cuff).filter((s) => s !== palm);
  if (
    arms.length !== 1 ||
    !supportedHand(mesh, hand, [cuff], surfaces, 0) ||
    !inToolHand(mesh, { hand, palm }, held.tool, held.grip)
  )
    return;
  const [arm] = arms;
  if (
    [...hand, cuff, arm].some(
      (s) =>
        s.hi[0] >= 0 || s.triangles.some((t) => mesh.protectedFaces.has(t)),
    )
  )
    return;
  const elbow = forearmBounds(hand, cuff, arm);
  if (!elbow) return;
  const groups = [hand, [cuff], arms];
  const sections = [S.LEFT_HAND, S.LEFT_FOREARM, S.LEFT_UPPER_ARM];
  const cuts = groups.map((group, i): ISectionCut => {
    const { lo, hi } = envelope(group);
    return {
      section: sections[i],
      group: G.Upper,
      mode: SectionCutMode.REMOVE_SHELLS,
      // A torso fitting can overhang the upper arm at the shoulder.
      // Keep all three shell centers outboard of the inner cuff edge.
      plane: { point: [cuff.hi[0], 0, 0], normal: [-1, 0, 0] },
      bounds: i === 1 ? elbow : { lo, hi },
    };
  });
  const check = createSectionGeometryCheck(surfaces);
  if (
    cuts.some(
      (cut, i) =>
        !selectsExactly(surfaces, mesh, cut, groups[i]) || check(cut).length,
    )
  )
    return;
  return heldArmPlan(
    surfaces,
    geometry,
    cuts,
    galleryCutPlan(surfaces, geometry),
    S.LEFT_TORSO,
  );
}
