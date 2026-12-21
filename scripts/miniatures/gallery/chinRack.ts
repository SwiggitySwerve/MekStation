/**
 * Trim a narrow center rack below the visor, retaining the painted brow.
 * Its two matching flank launchers remain on their original torso seats.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { podOffset } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { ILauncherOutline } from './launcherOutline';
import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { trimProtrusion } from '../mounts/trim';
import { isTrimError, TrimMode } from '../mounts/trimTypes';
import { chinRackLip, unfoldChin } from './chinRackLip';
import { registerTorsoCollars } from './collarBounds';
import { galleryCutPlan } from './cuts';
import { frontFace, removalShortfall } from './stripCandidates';
import { underVisor } from './stripChin';
import {
  galleryBounds,
  galleryEyes,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { createSectionGeometryCheck } from './verifySections';

type Plan = ReturnType<typeof galleryCutPlan>;

function painted(mesh: IStripMesh) {
  return mesh.shells.filter((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
}

/** The stock plate shares a shell with the brow. Trim below the lowest
 * painted point, retain its cap and check the brow still touches the hull. */
function separate(input: IStripResult, openings: number) {
  const { surfaces } = input;
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const { height } = galleryBounds(surfaces);
  const mesh = stripMesh(surfaces, G.Upper);
  const glass = painted(mesh);
  const rows = glass.filter(
    (s) =>
      s.lo[1] > 0 &&
      span(s, 2) > 4 * span(s, 0) &&
      underVisor(eye, height, s.lo[0], s.hi[0], (s.hi[2] + s.lo[2]) / 2),
  );
  if (glass.length !== 2 || rows.length !== 1) return;
  const [row] = rows;
  const [neighbor, extra] = new ShellContacts(mesh).neighbors(row.id);
  if (extra !== undefined || !glass.some((s) => s.id === neighbor)) return;
  const z = eye.lo[2] - span(row, 0) * 0.02;
  try {
    const trim = trimProtrusion(mesh, {
      shell: row.id,
      box: row,
      mode: TrimMode.Split,
      plane: { normal: [0, 0, -1], point: [0, 0, z] },
    });
    const edits = new StripEdits(mesh);
    if (
      trim.pieces.length !== 1 ||
      trim.caps.length !== 1 ||
      trim.caps[0].loops !== 1 ||
      !trim.removed.length ||
      !edits.trim(trim)
    )
      return;
    const item = StripEdits.splitPiece(mesh, surfaces, trim);
    if (!item) return;
    const unfolded = unfoldChin(stripMesh(item, G.Upper), height, openings);
    if (!unfolded) return;
    const body = edits.apply(surfaces);
    const bare = stripMesh(body, G.Upper);
    const retained = painted(bare);
    const brow = retained.find((s) => s.lo[2] >= z - trim.tolerance);
    const hull = retained.find((s) => s !== brow);
    if (
      retained.length !== 2 ||
      !brow ||
      !hull ||
      !new ShellContacts(bare).neighbors(brow.id).includes(hull.id)
    )
      return;
    return { input, body, mesh, row, bare, hull, eye, trim, unfolded };
  } catch (error) {
    if (!isTrimError(error)) throw error;
    return;
  }
}

type Split = NonNullable<ReturnType<typeof separate>>;

function finish(
  split: Split,
  face: ILauncherOutline,
  geometry: IGalleryGeometry,
  warning: string,
) {
  const { input, body, mesh, row, bare, hull, eye, trim } = split;
  const [x, , z] = face.frame.origin;
  const support = frontFace(bare, undefined, x, z, 1);
  if (support.shell !== hull.id) return;
  const center = [x, support.depth, z] as const;
  let reach = 0;
  for (const w of face.wells!) {
    const [u, y, v] = applyFrame(face.frame, [
      w.x,
      podOffset(face.ramp, w.z),
      w.z,
    ]);
    const original = frontFace(mesh, undefined, u, v, 1);
    const back = frontFace(bare, undefined, u, v, 1);
    if (
      original.shell !== row.id ||
      back.shell !== hull.id ||
      back.depth >= original.depth ||
      y - original.depth < w.radius / 2 ||
      y - back.depth > face.width
    )
      return;
    reach = Math.max(reach, y - back.depth);
  }
  const root: IRemoval = {
    kind: 'trim',
    location: L.HEAD,
    rear: false,
    openings: face.wells!.length,
    face,
    center,
    reach,
    width: face.width,
    height: face.height,
    removedTriangles: trim.removed.length + trim.clipped.length,
    capTriangles: trim.capTriangles,
  };
  const strip: IStripResult = {
    surfaces: body,
    removals: [...input.removals, root],
    warnings: input.warnings.filter((w) => w !== warning),
  };
  // Register both side plates before replacing the horizontal head plane.
  // The new oblique plane runs from just behind the lowest supporting
  // point to the back of the glass, preserving the rest of the chest.
  const { seed, refined } = galleryCutPlan(body, geometry);
  const cuts = registerTorsoCollars(
    body,
    refined,
    strip.removals,
    geometry.configuration,
  );
  const head = cuts.find((c) => c.section === S.HEAD);
  if (
    !head?.bounds ||
    head.group !== G.Upper ||
    head.mode !== SectionCutMode.CLIP_AND_CAP ||
    !head.clipBounds ||
    head.plane.normal[2] !== 1
  )
    return;
  const margin = span(row, 0) * 0.06;
  const floor = row.lo[2] - margin;
  const base = frontFace(bare, undefined, x, floor, 1);
  const rear = eye.lo[1] - margin * 1.5;
  if (base.shell !== hull.id || base.depth - margin <= rear) return;
  const normal = new Vector3(
    0,
    1,
    (base.depth - margin - rear) / (eye.lo[2] - floor),
  )
    .normalize()
    .toArray();
  const { lo, hi } = head.bounds;
  const cut: ISectionCut = {
    ...head,
    plane: { normal, point: [x, rear, eye.lo[2]] },
    bounds: { lo: [lo[0], lo[1], floor], hi },
  };
  if (createSectionGeometryCheck(body)(cut).length) return;
  return {
    strip,
    plan: { seed, refined: cuts.map((c) => (c === head ? cut : c)) },
  };
}

export function pairedChinRack(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
):
  | { high: IStripResult; low: IStripResult; studio: Plan; board: Plan }
  | undefined {
  if (geometry.rigid || geometry.configuration !== C.BIPED || status.issues)
    return;
  const head = status.weapons.filter((w) => w.location === L.HEAD);
  if (
    head.length !== 1 ||
    head[0].isRearMounted ||
    !isLauncherStyle(head[0].style) ||
    status.weapons.some((w) => w.location === L.CENTER_TORSO)
  )
    return;
  const openings = launcherOpenings(head[0].style);
  if (openings !== 5) return;
  const warning = removalShortfall(
    { location: L.HEAD, rear: false, openings },
    0,
    1,
  );
  for (const s of [high, low]) {
    if (
      !s.warnings.includes(warning) ||
      s.removals.some((r) => r.location === L.HEAD)
    )
      return;
    for (const location of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
      const flank = s.removals.filter(
        (r) => r.location === location && !r.rear,
      );
      if (
        flank.length !== 1 ||
        flank[0].openings !== openings ||
        flank[0].face?.wells?.length !== openings
      )
        return;
    }
  }
  const a = separate(high, openings),
    b = a && separate(low, openings);
  if (!a || !b) return;
  const face = chinRackLip(a.unfolded, b.unfolded, openings);
  if (!face) return;
  const studio = finish(a, face, geometry, warning),
    board = studio && finish(b, face, geometry, warning);
  if (studio && board)
    return {
      high: studio.strip,
      low: board.strip,
      studio: studio.plan,
      board: board.plan,
    };
}
