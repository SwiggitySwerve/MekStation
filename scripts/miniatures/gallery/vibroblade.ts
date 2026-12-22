/**
 * A Rokurokubi RK-4X holds a short powered blade across its chest. Only
 * the four fittings and the blade travel to the RK-4T's paired right fist.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  composeFrames,
  frameErrors,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IHeldTool, IHeldToolInput } from './heldTool';
import type { IStripMesh } from './stripMesh';

import { contactPoints, meshTree } from '../mounts/checks';
import { barrelFaces } from './barrelAxis';
import { section } from './barrelSections';
import { movedShells, touchingShells } from './repairArm';
import { joinRightFingers, sideSwordArm } from './sideSword';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { fragmentTree, span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { continuousToolClearance } from './toolClearance';
import { clearsLegs, inToolHand, pairedGrip } from './toolGrip';

type Shell = IStripMesh['shells'][number];
type Pair<T> = Readonly<Record<MountLevel, T>>;
type RightBlade = IHeldTool & {
  readonly owner: S.RIGHT_HAND;
  readonly location: L.RIGHT_ARM;
  readonly equipmentId: 'smallvibroblade';
};
type INativeBlade = RightBlade & {
  readonly shells: readonly number[];
};

export type IVibroblade = RightBlade & {
  readonly originalTool: IHeldTool['tool'];
  readonly sourceToFit: IFrame;
  readonly donor: Pick<
    INativeBlade,
    'modelId' | 'sourceHash' | 'inputHash' | 'grip' | 'shells'
  > & { readonly stockId: string };
};

const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1);

/** Sample two cuts along the plain handle. The tip is almost collinear
 * with the handle, so use the separate cutting edge to resolve roll. */
function measureGrip(
  mesh: IStripMesh,
  blade: Shell,
  edge: Shell,
  height: number,
  hits: Vector3[],
): IFrame | undefined {
  if (!hits.length) return;
  const faces = barrelFaces(mesh, { kind: 'shell', shell: blade.id }, 1);
  const point = (x: number, part = faces) => {
    const s = section(part, X, x, Y, Z);
    return s && new Vector3(x, s.x, s.z);
  };
  const low = point(blade.lo[0] + 0.027 * height),
    high = point(blade.lo[0] + 0.075 * height);
  const x = (edge.lo[0] + edge.hi[0]) / 2;
  const spine = point(x),
    rim = point(x, barrelFaces(mesh, { kind: 'shell', shell: edge.id }, 1));
  if (!low || !high || !rim || !spine) return;
  const up = high.sub(low).normalize();
  if (up.x < 0.95) return;
  const center = new Box3().setFromPoints(hits).getCenter(new Vector3());
  const origin = low.addScaledVector(up, (center.x - low.x) / up.x);
  const forward = rim.sub(spine);
  forward.addScaledVector(up, -forward.dot(up)).normalize();
  const right = forward.clone().cross(up);
  const grip = {
    origin: origin.toArray(),
    up: up.toArray(),
    forward: forward.toArray(),
    scale: 1,
  };
  if (frameErrors(grip).length) return;
  // A centered, round shaft has a flatter blade beyond the guard.
  for (const d of [-0.02, 0, 0.02]) {
    const cut = section(faces, up, up.dot(origin) + d * height, right, forward);
    if (
      !cut ||
      Math.abs(cut.width - cut.height) > 0.15 * cut.width ||
      Math.hypot(cut.x - right.dot(origin), cut.z - forward.dot(origin)) >
        0.1 * cut.width
    )
      return;
  }
  const flat = section(faces, up, up.dot(spine), right, forward);
  if (flat && flat.height > flat.width * 2) return grip;
}

function recover(
  input: IHeldToolInput,
  level: MountLevel,
  instanceId: string,
): INativeBlade | undefined {
  const raw = input[level],
    { asset } = input;
  if (
    raw.reduce((n, s) => n + s.indices.length / 3, 0) !== asset[level].triangles
  )
    return;
  const { height } = galleryBounds(raw);
  const mesh = stripMesh(raw, G.Upper),
    links = new ShellContacts(mesh);
  const blades = mesh.shells.filter(
    (s) => span(s, 0) > height * 0.3 && s.lo[1] > height * 0.25,
  );
  if (blades.length !== 1) return;
  const [blade] = blades;
  // Only hardware outboard of the fist may go with this blade. Reject
  // a fitting supported by anything else, including a finger or cuff.
  const fittings = mesh.shells.filter(
    (s) =>
      s.lo[0] > height * 0.12 &&
      s.lo[1] > height * 0.27 &&
      links.neighbors(blade.id).includes(s.id),
  );
  const edges = fittings.filter((s) => span(s, 0) > 0.12 * height);
  const pieces = [blade, ...fittings],
    shells = pieces.map((s) => s.id);
  if (
    fittings.length !== 4 ||
    edges.length !== 1 ||
    fittings.some((s) =>
      links.neighbors(s.id).some((id) => !shells.includes(id)),
    )
  )
    return;
  const edits = new StripEdits(mesh);
  if (!edits.remove(pieces.flatMap((s) => s.triangles))) return;
  const tool = edits.removed(raw);
  const joined = joinRightFingers(edits.apply(raw), 0);
  if (!joined) return;
  const body = joined.surfaces,
    upper = stripMesh(body, G.Upper);
  const hand = upper.shells.filter(
    (s) => s.lo[0] > 0 && s.lo[1] > 0.2 * height,
  );
  if (
    hand.length !== 25 ||
    hand.some((s) => s.triangles.some((t) => upper.protectedFaces.has(t))) ||
    !movedShells(upper, joined.triangles).every((s) => hand.includes(s))
  )
    return;
  const palm = hand.reduce((a, b) => (span(a, 0) > span(b, 0) ? a : b));
  if (touchingShells(upper, hand, palm).size !== hand.length) return;
  const hits = contactPoints(meshTree(tool), fragmentTree(upper, hand));
  const grip = measureGrip(mesh, blade, edges[0], height, hits);
  if (
    !grip ||
    !inToolHand(upper, { palm, hand }, tool, grip) ||
    !clearsLegs(body, tool) ||
    continuousToolClearance(body, tool) <= 0
  )
    return;
  return {
    level,
    shell: blade.id,
    shells,
    body,
    tool,
    grip,
    instanceId,
    modelId: asset.id,
    sourceHash: asset.sourceHash,
    inputHash: asset[level].sha256,
    owner: S.RIGHT_HAND,
    location: L.RIGHT_ARM,
    equipmentId: 'smallvibroblade',
  };
}

function attach(
  native: INativeBlade,
  carrier: IHeldTool,
  stockId: string,
): IVibroblade | undefined {
  const { body, level, grip, owner, location, modelId, sourceHash, inputHash } =
    carrier;
  if (
    modelId !== 'rokurokubi-rk-4t' ||
    native.level !== level ||
    carrier.equipmentId !== 'sword' ||
    owner !== S.RIGHT_HAND ||
    location !== L.RIGHT_ARM ||
    grip.scale !== 1 ||
    frameErrors(grip).length
  )
    return;
  const mesh = stripMesh(body, G.Upper),
    arm = sideSwordArm(mesh, galleryBounds(body).height);
  if (!arm || !inToolHand(mesh, arm, carrier.tool, grip)) return;
  const sourceToFit = composeFrames(grip, invertFrame(native.grip));
  const tool = transformByFrame(native.tool, sourceToFit);
  if (
    !inToolHand(mesh, arm, tool, grip) ||
    !clearsLegs(body, tool) ||
    continuousToolClearance(body, tool) <= 0
  )
    return;
  return {
    body,
    level,
    grip,
    owner,
    location,
    modelId,
    sourceHash,
    inputHash,
    tool,
    sourceToFit,
    originalTool: native.tool,
    instanceId: native.instanceId,
    equipmentId: native.equipmentId,
    shell: native.shell,
    donor: {
      stockId,
      modelId: native.modelId,
      sourceHash: native.sourceHash,
      inputHash: native.inputHash,
      grip: native.grip,
      shells: native.shells,
    },
  };
}

/** The one-slot blade has a different source and stock identity from
 * the three-slot sword. Both detail levels must agree before transfer. */
export function pairedVibroblade(
  input: IHeldToolInput,
  carrier: Pair<IHeldTool>,
): Pair<IVibroblade> | undefined {
  const { asset, geometry, roster } = input;
  const stockId = asset.designId;
  if (
    asset.id !== 'rokurokubi-rk-4x' ||
    stockId !== asset.id ||
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    !geometry.sections.includes(S.RIGHT_HAND)
  )
    return;
  const blades = roster.loadout.filter(
    (m) => m.equipmentId === 'smallvibroblade',
  );
  const [item] = blades;
  if (
    blades.length !== 1 ||
    item.location !== L.RIGHT_ARM ||
    item.isRearMounted !== false ||
    !item.instanceId ||
    item.instanceId === carrier.studio.instanceId ||
    !roster.warnings.includes('missing-style:' + item.instanceId) ||
    roster.unresolved.includes(item.instanceId)
  )
    return;
  if (
    !pairedGrip(
      carrier.studio,
      carrier.board,
      galleryBounds(carrier.studio.body).height,
    )
  )
    return;
  const high = recover(input, MountLevel.Studio, item.instanceId);
  const low = high && recover(input, MountLevel.Board, item.instanceId);
  if (
    !high ||
    !low ||
    !pairedGrip(high, low, galleryBounds(input.studio).height)
  )
    return;
  const studio = attach(high, carrier.studio, stockId),
    board = studio && attach(low, carrier.board, stockId);
  if (studio && board) return { studio, board };
}
