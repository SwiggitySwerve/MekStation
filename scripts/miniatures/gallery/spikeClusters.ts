/**
 * Register the rigid Celerity front shoulder plate in the two artist poses.
 * Keep every face of each three-pronged spike, including its painted backing.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  invertFrame,
  type FrameVec3,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { traceLoops } from '@/components/gameplay/miniatureHierarchy/planarClip';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { contactPoints, crosses, meshTree } from '../mounts/checks';
import { panelTopology } from './chestWells';
import { shellSkin } from './shellSkin';
import { StripEdits, stripMesh, type IStripMesh } from './stripMesh';
import { shellTree, shellWitness, span } from './stripShellGeometry';
import { wellGraph } from './stripWells';

type Mesh = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];

export const CELERITY_REFERENCE = 'celerity-clr-02-x-d';
export const CELERITY_OC = 'celerity-clr-03-oc';

export interface ICelerityShoulder {
  readonly mesh: IStripMesh;
  readonly plate: Shell;
  readonly points: readonly FrameVec3[];
  readonly half: number;
  readonly front: FrameVec3;
  readonly angle: number;
}

interface ISpikeClusters {
  readonly registration: IFrame;
  readonly lateral: number;
  readonly raise: number;
  readonly pieces: readonly {
    readonly surfaces: Mesh;
    readonly tree: ReturnType<typeof meshTree>;
    readonly proof: {
      readonly frame: IFrame;
      readonly shell: ReturnType<typeof shellWitness>;
      readonly originalHash: string;
      readonly surfaceHash: string;
    };
  }[];
}

function vertices(mesh: IStripMesh, part: Shell): FrameVec3[] {
  const ids = new Set<number>();
  for (const t of part.triangles)
    for (let i = 0; i < 3; i++) ids.add(mesh.indices[3 * t + i]);
  return Array.from(ids, (i) =>
    new Vector3().fromArray(mesh.positions, 3 * i).toArray(),
  );
}

export function celerityShoulder(raw: Mesh): ICelerityShoulder | undefined {
  if (raw.some((s) => s.group !== G.Lower)) return;
  const mesh = stripMesh(raw, G.Lower);
  const plates = mesh.shells.filter(
    (s) =>
      s.lo[1] > 0 &&
      s.lo[0] < 0 &&
      Math.abs(s.lo[0] + s.hi[0]) < 0.0001 &&
      span(s, 0) > 1.8 * Math.max(span(s, 1), span(s, 2)),
  );
  if (plates.length !== 1) return;
  const [plate] = plates;
  const points = vertices(mesh, plate);
  const half = span(plate, 0) / 2;
  const outer = points.filter((p) => Math.abs(p[0]) >= half - 0.001);
  const ys = outer.map((p) => p[1]);
  const back = outer
    .filter((p) => p[1] < Math.min(...ys) + 0.01)
    .sort((a, b) => a[2] - b[2])[0];
  const front = outer
    .filter((p) => p[1] > Math.max(...ys) - 0.01)
    .sort((a, b) => b[2] - a[2])[0];
  if (!back || !front || front[1] <= back[1]) return;
  const angle = Math.atan2(front[2] - back[2], front[1] - back[1]);
  return { mesh, plate, points, half, front, angle };
}

/** Board decimation shifts a few interior vertices. Bound every point in
 * both directions and require the rest to land on the actual triangles. */
function coincident(
  a: ICelerityShoulder,
  b: ICelerityShoulder,
  frame: IFrame,
  level: MountLevel,
) {
  const near = shellSkin(b.mesh, b.plate);
  let offset = 0;
  for (const p of a.points) {
    const q = new Vector3(...applyFrame(frame, p));
    if (near(q, 0.0002)) continue;
    if (level === MountLevel.Studio || !near(q, 0.21)) return false;
    offset++;
  }
  return offset <= 0.03 * a.points.length;
}

function register(
  a: ICelerityShoulder,
  b: ICelerityShoulder,
  level: MountLevel,
) {
  const pitch = b.angle - a.angle;
  const turn: IFrame = {
    origin: [0, 0, 0],
    scale: b.half / a.half,
    forward: [0, Math.cos(pitch), Math.sin(pitch)],
    up: [0, -Math.sin(pitch), Math.cos(pitch)],
  };
  const from = applyFrame(turn, a.front);
  const frame: IFrame = {
    ...turn,
    origin: [0, b.front[1] - from[1], b.front[2] - from[2]],
  };
  if (
    coincident(a, b, frame, level) &&
    coincident(b, a, invertFrame(frame), level)
  )
    return frame;
}

/** Six paint seams have a split edge opposite an unsplit one. Each must
 * trace a complete triangle with its middle point on the longest edge. */
function intactCluster(raw: Mesh) {
  const mesh = stripMesh(raw, G.Lower);
  if (mesh.shells.length !== 1) return false;
  const graph = wellGraph(mesh),
    { points } = graph;
  const border = panelTopology(graph).border(new Set(mesh.shells[0].triangles));
  const loops = traceLoops(border, (v) => [points[v].x, points[v].z]);
  return (
    border.length === 18 &&
    loops.length === 6 &&
    loops.every((loop) => {
      if (loop.length !== 3) return false;
      const [a, b, c] = loop.map((v) => points[v]);
      const length = Math.max(
        a.distanceTo(b),
        b.distanceTo(c),
        c.distanceTo(a),
      );
      return (
        length > 0 &&
        b.clone().sub(a).cross(c.clone().sub(a)).length() <= length * 0.00001
      );
    })
  );
}

function forwardClusters({ mesh, plate }: ICelerityShoulder) {
  return mesh.shells
    .filter(
      (s) =>
        s.lo[0] * s.hi[0] > 0 &&
        s.lo[0] > plate.lo[0] &&
        s.hi[0] < plate.hi[0] &&
        s.lo[1] > plate.lo[1] &&
        s.hi[1] > plate.hi[1] + 0.8 * span(plate, 1) &&
        s.hi[2] > plate.lo[2] &&
        s.lo[2] < plate.hi[2] &&
        span(s, 1) > 3 * span(s, 0),
    )
    .sort((a, b) => a.lo[0] - b.lo[0]);
}

function prongs(mesh: IStripMesh, shell: Shell, frame: IFrame) {
  const width = span(shell, 0) * frame.scale;
  const points = vertices(mesh, shell).map((p) => applyFrame(frame, p));
  const front = Math.max(...points.map((p) => p[1]));
  const tips = points
    .filter((p) => p[1] >= front - 0.3 * width)
    .sort((a, b) => a[2] - b[2]);
  if (tips.length !== 3) return false;
  const [low, mid, high] = tips;
  return (
    mid[1] === front &&
    high[2] - low[2] > 0.9 * width &&
    Math.abs(low[1] - high[1]) < 0.01 * width &&
    tips.every((p) => Math.abs(p[0] - mid[0]) < 0.01 * width)
  );
}

export function spikeClusters(
  donor: Mesh,
  carrier: Mesh,
  cuts: readonly ISectionCut[],
  level: MountLevel,
): ISpikeClusters | undefined {
  const source = celerityShoulder(donor),
    target = celerityShoulder(carrier);
  if (!source || !target || forwardClusters(target).length) return;
  const registration = register(source, target, level);
  if (!registration) return;
  const pair = forwardClusters(source);
  if (pair.length !== 2 || pair[0].hi[0] >= 0 || pair[1].lo[0] <= 0) return;
  const support = shellTree(source.mesh, source.plate.id);
  const originals = [];
  for (const part of pair) {
    const edits = new StripEdits(source.mesh);
    if (
      !crosses(support, shellTree(source.mesh, part.id)) ||
      !prongs(source.mesh, part, registration) ||
      !edits.remove(part.triangles)
    )
      return;
    const original = edits.removed(donor);
    if (!intactCluster(original)) return;
    originals.push(original);
  }

  // A direct registration catches the jaw and both moving front sockets.
  // Keep the donor's pitch and depth. Clear the torso cut by 1/40 of the
  // mounting width and use three eighths of the spare lateral plate.
  const b = groupBounds(transformByFrame(originals[1], registration), G.Lower);
  const width = b.hi[0] - b.lo[0];
  const floors = [S.LEFT_TORSO, S.RIGHT_TORSO].flatMap((section) =>
    cuts
      .filter((c) => c.section === section && c.group === G.Lower && c.bounds)
      .map((c) => c.bounds!.lo[2]),
  );
  if (floors.length !== 2) return;
  const lateral = ((target.plate.hi[0] - b.hi[0]) * 3) / 8;
  const raise = Math.max(...floors) - b.lo[2] + width / 40;
  if (!(lateral > 0 && lateral < width / 4 && raise > 0 && raise < width))
    return;
  const pieces = [];
  for (const [i, original] of originals.entries()) {
    const [, y, z] = registration.origin;
    const frame: IFrame = {
      ...registration,
      origin: [i ? lateral : -lateral, y, z + raise],
    };
    const surfaces = transformByFrame(original, frame);
    const tree = meshTree(surfaces);
    const contacts = contactPoints(
      tree,
      shellTree(target.mesh, target.plate.id),
    );
    const xs = contacts.map((p) => p.x);
    if (
      Math.max(...xs) - Math.min(...xs) < width / 2 ||
      target.mesh.shells.some(
        (s) =>
          s !== target.plate && crosses(tree, shellTree(target.mesh, s.id)),
      )
    )
      return;
    pieces.push({
      surfaces,
      tree,
      proof: {
        frame,
        shell: shellWitness(pair[i]),
        originalHash: surfaceDigest(original),
        surfaceHash: surfaceDigest(surfaces),
      },
    });
  }
  return { registration, lateral, raise, pieces };
}
