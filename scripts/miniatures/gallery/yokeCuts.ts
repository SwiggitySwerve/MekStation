/**
 * Separate the outer plates of an open shoulder casting only after its
 * winding and both independent arm assemblies have been established.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  liveEdges,
  planeFrame,
} from '@/components/gameplay/miniatureHierarchy/planarClip';
import { sectionSubtree } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { selectedShells } from './cutsShell';
import { touchingShells } from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { shellWitness, span, witnessedShell } from './stripShellGeometry';
import { countOpenSeams } from './verifySeams';
import { createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];
type Body = readonly IMiniatureSurface[];
type Cuts = readonly ISectionCut[];

interface IShoulder {
  readonly sign: number;
  readonly socket: Shell;
  readonly flank: ISectionCut;
}

/** The socket and the armor above it must leave. Preserve every other
 * shell and all center hull vertices inboard of the gun housing. A plane
 * crossing a pre-existing boundary cannot form a closed rim. */
function plateCut(
  body: Body,
  mesh: IStripMesh,
  yoke: Shell,
  side: IShoulder,
): ISectionCut | undefined {
  const { sign, flank } = side;
  const socket = witnessedShell(mesh, shellWitness(side.socket));
  const parts = selectedShells(body, mesh, flank);
  if (
    !socket ||
    parts.length !== 3 ||
    !parts.includes(socket) ||
    parts.includes(yoke)
  )
    return;
  const wall = sign * flank.plane.point[0];
  const inner = sign < 0 ? -socket.hi[0] : socket.lo[0];
  if (wall <= 0 || inner <= wall) return;
  const { indices, positions } = mesh;
  const keep = new Set<number>(),
    remove = new Set<number>();
  const directed: [number, number][] = [];
  for (const shell of mesh.shells) {
    const fixed = shell !== yoke && !parts.includes(shell);
    for (const t of shell.triangles)
      for (let j = 0; j < 3; j++) {
        const v = indices[3 * t + j];
        const x = sign * positions[3 * v];
        if (fixed || (shell === yoke && x <= wall)) keep.add(v);
        if (shell === socket || (shell === yoke && x >= inner)) remove.add(v);
        if (!fixed) directed.push([v, indices[3 * t + ((j + 1) % 3)]]);
      }
  }
  const { edges } = liveEdges(directed, { preserveMultiplicity: true });
  const height = socket.lo[2];
  let widest = span(yoke, 0) * 1e-4;
  let best: ISectionCut | undefined;
  // Only shallow slopes. At most half a unit sideways per unit of depth
  // and a quarter per unit of height, leaning out as the helmet widens.
  for (let yaw = -8; yaw <= 8; yaw++)
    for (let rise = 0; rise <= 8; rise++) {
      const { normal } = planeFrame(
        [0, 0, height],
        [sign, yaw / 16, -rise / 32],
      );
      const project = (v: number) =>
        normal[0] * positions[3 * v] +
        normal[1] * positions[3 * v + 1] +
        normal[2] * (positions[3 * v + 2] - height);
      let low = -Infinity,
        high = Infinity;
      for (const v of keep) low = Math.max(low, project(v));
      for (const v of remove) high = Math.min(high, project(v));
      if (high - low <= widest) continue;
      // Each open edge forbids an interval of offsets. Use the midpoint
      // of the widest remaining interval for maximum clearance on both sides.
      const intervals = edges
        .map(([a, b]) => {
          const x = project(a),
            y = project(b);
          return [Math.min(x, y), Math.max(x, y)];
        })
        .sort((a, b) => a[0] - b[0]);
      intervals.push([high, high]);
      for (const [start, end] of intervals) {
        const stop = Math.min(start, high);
        if (stop - low > widest) {
          widest = stop - low;
          best = {
            group: G.Upper,
            section: flank.section,
            mode: SectionCutMode.CLIP_AND_CAP,
            plane: {
              normal,
              point: [(low + stop) / (2 * normal[0]), 0, height],
            },
          };
        }
        low = Math.max(low, end);
        if (low >= high) break;
      }
    }
  return best;
}

/** Check both additions with the existing housing, bearing and arm
 * removals. Return only the two damage planes, after both have passed. */
export function fitYokeCuts(
  body: Body,
  cuts: Cuts,
  yokeId: number,
  sides: readonly [IShoulder, IShoulder],
): Cuts | undefined {
  const mesh = stripMesh(body, G.Upper),
    yoke = mesh.shells[yokeId];
  const check = createSectionGeometryCheck(body);
  const plates: ISectionCut[] = [];
  for (const side of sides) {
    const plane = plateCut(body, mesh, yoke, side);
    if (!plane || check(plane).length) return;
    plates.push(plane);
  }
  const next = [...cuts, ...plates];
  for (const loss of [[sides[0]], [sides[1]], sides]) {
    const omitted = loss.flatMap((s) =>
      sectionSubtree(s.flank.section, C.BIPED),
    );
    const chosen = next.filter((c) => omitted.includes(c.section));
    const result = segmentBodySurfaces(body, omitted, chosen);
    if (!result.capTriangles || countOpenSeams(body, result.surfaces, chosen))
      return;
    const after = stripMesh(result.surfaces, G.Upper);
    if (
      after.shells.length !== mesh.shells.length - 3 * loss.length ||
      touchingShells(after, after.shells, after.shells[0]).size !==
        after.shells.length
    )
      return;
    for (const { sign, socket } of loss) {
      const axis = (sign * (socket.lo[0] + socket.hi[0])) / 2;
      if (after.shells.some((s) => (sign < 0 ? -s.lo[0] : s.hi[0]) >= axis))
        return;
    }
  }
  return plates;
}
