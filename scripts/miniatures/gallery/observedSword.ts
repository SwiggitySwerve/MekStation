/**
 * A sword on an unlabelled print may be shown in its original pose, but
 * cannot resolve a missing style or certify an assignment to a stock unit.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { frameErrors } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IHeldTool, IHeldToolInput } from './heldTool';
import type { IPairedPrint, pairPrint } from './pairedPrint';
import type { IStripMesh } from './stripMesh';

import { contactPoints, crosses, meshTree } from '../mounts/checks';
import { barrelFaces, section } from './barrelAxis';
import { selectsExactly } from './cutsShell';
import { heldArmPlan } from './heldArm';
import { envelope } from './repairArm';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import {
  fragmentTree,
  shellTree,
  shellWitness,
  span,
  witnessedShell,
} from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { clearsLegs, inToolHand, pairedGrip } from './toolGrip';
import { matchesTurnedRoster } from './turnedBays';
import { createSectionGeometryCheck } from './verifySections';

export const OBSERVED_SWORD_WARNING = 'source-preview:unlabelled-sword';

const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1);
type Shell = IStripMesh['shells'][number];

/** Measure the straight portion of the blade away from the pommel, guard
 * and tapered tip. The grip must be centred inside a narrow, round shaft
 * and perpendicular sections farther out must widen and then taper. */
function gripFrame(
  mesh: IStripMesh,
  blade: Shell,
  hits: Vector3[],
  height: number,
): IFrame | undefined {
  if (!hits.length) return;
  const faces = barrelFaces(mesh, { kind: 'shell', shell: blade.id }, 1);
  const sample = (fraction: number) => {
    const z = blade.lo[2] + fraction * span(blade, 2);
    const slice = section(faces, Z, z, X, Y);
    return slice && new Vector3(slice.x, slice.z, z);
  };
  const low = sample(0.61),
    high = sample(0.79);
  if (!low || !high) return;
  const up = high.sub(low).normalize();
  if (up.z < 0.6 || up.y > -0.5) return;
  const forward = X.clone().cross(up).normalize(),
    right = forward.clone().cross(up);
  const center = new Box3().setFromPoints(hits).getCenter(new Vector3());
  const pivot = up.dot(center);
  const at = (d: number) => section(faces, up, pivot + d, right, forward);
  const shaft = at(0);
  if (!shaft || shaft.width < height * 0.02 || shaft.width > height * 0.05)
    return;
  for (const d of [-0.025, 0, 0.025]) {
    const s = at(d * height);
    if (
      !s ||
      Math.abs(s.width - s.height) > s.width * 0.15 ||
      Math.abs(s.width - shaft.width) > shaft.width * 0.15 ||
      Math.hypot(s.x - shaft.x, s.z - shaft.z) > shaft.width * 0.1
    )
      return;
  }
  const reach = faces
    .flat()
    .reduce((d, p) => Math.max(d, p.dot(up) - pivot), 0);
  const flat = at(reach * 0.65),
    tip = at(reach * 0.97);
  if (
    reach < height * 0.45 ||
    !flat ||
    !tip ||
    flat.height < shaft.width * 2 ||
    flat.height < flat.width * 2 ||
    tip.width >= flat.width * 0.6 ||
    tip.height >= flat.height * 0.8
  )
    return;
  const origin = up
    .clone()
    .multiplyScalar(pivot)
    .addScaledVector(right, shaft.x)
    .addScaledVector(forward, shaft.z);
  const grip = {
    origin: origin.toArray(),
    forward: forward.toArray(),
    up: up.toArray(),
    scale: 1,
  };
  if (!frameErrors(grip).length) return grip;
}

function preview(
  input: IHeldToolInput,
  level: MountLevel,
  print: IPairedPrint['studio'],
  instanceId: string,
) {
  const { original, cutPlan, strip, paired } = print;
  const { asset, geometry } = input;
  if (
    !cutPlan ||
    print.heldTool ||
    print.observedTool ||
    original !== input[level] ||
    original.reduce((n, s) => n + s.indices.length / 3, 0) !==
      asset[level].triangles ||
    paired.length !== strip.removals.length ||
    strip.warnings.length
  )
    return;
  const { height } = galleryBounds(original);
  const raw = stripMesh(original, G.Upper);
  const blades = raw.shells.filter(
    (s) =>
      s.lo[0] > 0 &&
      span(s, 0) < height * 0.1 &&
      span(s, 2) > height * 0.4 &&
      span(s, 1) > height * 0.4,
  );
  if (blades.length !== 1) return;
  const [blade] = blades;
  const upper = stripMesh(strip.surfaces, G.Upper);
  const part = witnessedShell(upper, shellWitness(blade));
  const edits = new StripEdits(upper),
    source = new StripEdits(raw);
  if (!part || !edits.remove(part.triangles) || !source.remove(blade.triangles))
    return;
  const tool = source.removed(original);
  if (surfaceDigest(tool) !== surfaceDigest(edits.removed(strip.surfaces)))
    return;
  const body = edits.apply(strip.surfaces);
  const mesh = stripMesh(body, G.Upper);
  const tree = meshTree(tool);
  const hand = mesh.shells.filter((s) => crosses(tree, shellTree(mesh, s.id)));
  if (hand.length < 2 || hand.some((s) => s.lo[0] <= 0)) return;
  // All fingers must stay connected after extraction. Only the palm may
  // lead out of the grip, through a single wrist connection.
  const contacts = new ShellContacts(mesh);
  const joints = hand.flatMap((s) =>
    contacts
      .neighbors(s.id)
      .filter((id) => !hand.includes(mesh.shells[id]))
      .map(() => s),
  );
  if (joints.length !== 1) return;
  const grip = gripFrame(
    raw,
    blade,
    contactPoints(tree, fragmentTree(mesh, hand)),
    height,
  );
  if (
    !grip ||
    !inToolHand(mesh, { hand, palm: joints[0] }, tool, grip) ||
    !clearsLegs(body, tool)
  )
    return;
  const bounds = envelope(hand);
  const wrist: ISectionCut = {
    section: S.RIGHT_HAND,
    group: G.Upper,
    mode: SectionCutMode.REMOVE_SHELLS,
    plane: { point: [bounds.lo[0], 0, 0], normal: [1, 0, 0] },
    bounds,
  };
  if (
    !selectsExactly(body, mesh, wrist, hand) ||
    createSectionGeometryCheck(body)(wrist).length
  )
    return;
  const plan = heldArmPlan(body, geometry, [wrist], cutPlan);
  if (!plan) return;
  const observedTool: IHeldTool = {
    body,
    tool,
    grip,
    owner: S.RIGHT_HAND,
    location: L.RIGHT_ARM,
    equipmentId: 'sword',
    shell: blade.id,
    instanceId,
    level,
    modelId: asset.id,
    sourceHash: asset.sourceHash,
    inputHash: asset[level].sha256,
  };
  return {
    ...print,
    strip: { ...strip, surfaces: body },
    cutPlan: plan,
    observedTool,
  };
}

/** Require an independently recoverable tool on both levels. The original
 * roster, warning and set of matched ranged removals stay unchanged. */
export function pairObservedSword(
  input: IHeldToolInput & Parameters<typeof pairPrint>[0],
  print: IPairedPrint,
): IPairedPrint | undefined {
  const { geometry, roster, status } = input;
  if (
    input.identified ||
    input.asset.designId ||
    print.previewRoster ||
    roster.heldTool ||
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    !geometry.sections.includes(S.RIGHT_HAND) ||
    !matchesTurnedRoster(status) ||
    roster.unresolved.length ||
    print.studio.paired.length !== status.weapons.length ||
    print.board.paired.length !== status.weapons.length
  )
    return;
  const items = roster.loadout.filter((m) => m.equipmentId === 'sword');
  if (items.length !== 1) return;
  const [{ instanceId, location, isRearMounted }] = items;
  if (
    !instanceId ||
    location !== L.RIGHT_ARM ||
    isRearMounted !== false ||
    roster.warnings.length !== 1 ||
    roster.warnings[0] !== 'missing-style:' + instanceId
  )
    return;
  const studio = preview(input, MountLevel.Studio, print.studio, instanceId);
  const board =
    studio && preview(input, MountLevel.Board, print.board, instanceId);
  if (
    studio &&
    board &&
    pairedGrip(
      studio.observedTool,
      board.observedTool,
      galleryBounds(input.studio).height,
    )
  )
    return { studio, board };
}
