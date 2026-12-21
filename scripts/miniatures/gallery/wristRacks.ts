/**
 * A wrist-mounted launcher can have the same holes in both a detachable
 * insert and the forearm casting. Keep the fist and its housing intact.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { pairedCarrierRacks } from './carrierRacks';
import type { ILauncherOutline } from './launcherOutline';
import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { duplicateWells } from './duplicateWells';
import { launcherOutline } from './launcherOutline';
import { pairedRemovals } from './registration';
import { distance } from './seats';
import { frontFace, supported } from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { wellGraph } from './stripWells';

type Body = readonly IMiniatureSurface[];
const sides = [L.LEFT_TORSO, L.RIGHT_TORSO];

/** A matching bore pattern on two different parts is not sufficient.
 * The insert and surrounding rim must see one another on their center
 * rays, and only the smaller of the two can come off. */
function wristPlate(raw: IStripResult, location: L, openings: number) {
  const { surfaces, removals } = raw;
  const { height } = galleryBounds(surfaces);
  const mesh = stripMesh(surfaces, G.Upper);
  const sign = location === L.RIGHT_ARM ? 1 : -1;
  const side = removals.find((r) => sign * r.center[0] > 0);
  if (!side) return;
  const plates = mesh.shells.flatMap(({ id, lo, hi }) => {
    if (
      sign * (sign > 0 ? lo : hi)[0] <=
        sign * side.center[0] + side.width / 2 ||
      lo[1] <= side.center[1] ||
      hi[2] >= side.center[2]
    )
      return [];
    const face = launcherOutline(mesh, id, 1, openings);
    if (face?.wells?.length !== openings) return [];
    const candidate = supported(
      mesh,
      { kind: 'shell', lo, hi, shell: id },
      1,
      height,
      true,
    );
    return candidate ? [{ ...candidate, face }] : [];
  });
  if (plates.length !== 2) return;
  const [inner, outer] = plates.sort((a, b) => a.width - b.width);
  if (
    inner.support !== outer.shell ||
    outer.support !== inner.shell ||
    inner.lo[0] <= outer.lo[0] ||
    inner.hi[0] >= outer.hi[0] ||
    inner.lo[2] <= outer.lo[2] ||
    inner.hi[2] >= outer.hi[2] ||
    inner.lo[1] <= outer.lo[1] ||
    inner.hi[1] <= outer.hi[1] ||
    distance(inner.face.frame.forward, outer.face.frame.forward) > 0.001
  )
    return;
  const edits = new StripEdits(mesh);
  const triangles = mesh.shells[inner.shell].triangles;
  if (!edits.remove(triangles)) return;
  const { center, width, height: h, reach, face } = inner;
  const root: IRemoval = {
    location,
    rear: false,
    kind: 'shell',
    openings,
    center,
    width,
    height: h,
    reach,
    face,
    removedTriangles: triangles.length,
    capTriangles: 0,
  };
  return {
    surfaces: edits.apply(surfaces),
    roots: [...removals, root],
    height,
  };
}

function close(
  raw: IStripResult,
  original: Body,
  arm: L,
  openings: number,
  reference?: readonly ILauncherOutline[],
) {
  const wrist = wristPlate(raw, arm, openings);
  if (!wrist) return;
  const source = stripMesh(original, G.Upper);
  const mesh = stripMesh(wrist.surfaces, G.Upper);
  const graph = wellGraph(mesh),
    edits = new StripEdits(mesh);
  const roots: IRemoval[] = [],
    faces: ILauncherOutline[] = [];
  for (const [i, root] of wrist.roots.entries()) {
    const face = reference?.[i] ?? root.face;
    if (!face) return;
    const result = duplicateWells(source, graph, wrist.height, root, face);
    if (!result) return;
    const { patch, rise } = result;
    if (!edits.closeWells(patch.removed, patch.patch, patch.support)) return;
    // Use the printed crest for the removable plate. Its seat stays on
    // the original web plane, whose pocket floors have now been closed.
    const { frame } = face;
    const origin = applyFrame(frame, [0, rise, 0]);
    faces.push(face);
    roots.push({
      ...root,
      center: frame.origin,
      width: face.width,
      height: face.height,
      reach: rise,
      face: { ...face, frame: { ...frame, origin } },
      removedTriangles: root.removedTriangles + patch.removed.length,
      capTriangles: patch.patch.indices.length / 3,
    });
  }
  const surfaces = edits.apply(wrist.surfaces);
  const restored = stripMesh(surfaces, G.Upper);
  for (const {
    center: [x, y, z],
  } of roots)
    if (
      Math.abs(frontFace(restored, undefined, x, z, 1).depth - y) >
      wrist.height * 0.000002
    )
      return;
  return { faces, strip: { surfaces, removals: roots, warnings: [] } };
}

/** Only three identical launchers with two already-identified torso
 * plates can resolve this ambiguity. Leave unsupported melee gear alone. */
export function pairedWristRacks(
  studio: IStripResult,
  board: IStripResult,
  highSource: Body,
  lowSource: Body,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): ReturnType<typeof pairedCarrierRacks> {
  const { weapons } = status;
  if (
    geometry.configuration !== C.BIPED ||
    geometry.rigid ||
    weapons.length !== 3 ||
    weapons.some(
      (w) => w.isRearMounted !== false || w.style !== weapons[0].style,
    ) ||
    !isLauncherStyle(weapons[0].style) ||
    !sides.every((side) => weapons.some((w) => w.location === side))
  )
    return;
  const openings = launcherOpenings(weapons[0].style);
  const arm = weapons.find(
    (w) => w.location === L.LEFT_ARM || w.location === L.RIGHT_ARM,
  )?.location;
  if (!arm || openings !== 5) return;
  for (const raw of [studio, board]) {
    if (
      raw.warnings.length !== 1 ||
      raw.warnings[0] !== 'strip-ambiguous:' + arm + ':front:2/1' ||
      raw.removals.length !== 2 ||
      !sides.every((side) =>
        raw.removals.some(
          (r) =>
            r.location === side &&
            !r.rear &&
            r.kind === 'shell' &&
            !r.capTriangles &&
            r.openings === openings,
        ),
      )
    )
      return;
  }
  if (studio.removals.some((r, i) => r.location !== board.removals[i].location))
    return;
  const a = close(studio, highSource, arm, openings);
  const b = a && close(board, lowSource, arm, openings, a.faces);
  if (!a || !b) return;
  const high = a.strip,
    low = b.strip,
    pairs = pairedRemovals(high.removals, low.removals);
  if (pairs.size !== 3) return;
  for (const [coarse, fine] of pairs)
    if (
      distance(coarse.face!.frame.origin, fine.face!.frame.origin) >
      fine.height * 0.001
    )
      return;
  return { high, low, pairs };
}
