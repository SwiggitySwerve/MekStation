/**
 * A welded forearm can cross back inside both the shoulder and torso walls.
 * A clean vertical cap alone can leave the disconnected hand in midair.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { SectionCutMode as Mode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { retainsStump } from './cutsNested';
import { sliceHardware } from './stripCandidates';
import { stripMesh, type IStripMesh } from './stripMesh';
import { createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];

export function weldedReach(
  body: Body,
  torso: ISectionCut,
  arm: ISectionCut,
  forearm: ISectionCut,
  hand: ISectionCut,
  damage: (
    body: Body,
    cuts: readonly ISectionCut[],
    root: ISectionCut,
  ) => IStripMesh | undefined,
): ISectionCut[] | undefined {
  const sign = arm.plane.normal[0];
  const wall = sign * torso.plane.point[0],
    shoulder = sign * arm.plane.point[0];
  const elbow = forearm.plane.point[1],
    wrist = hand.plane.point[1];
  const box = forearm.bounds;
  const original = [torso, arm, forearm, hand];
  if (
    original.some((c) => c.group !== G.Upper || c.mode !== Mode.CLIP_AND_CAP) ||
    Math.abs(sign) !== 1 ||
    torso.plane.normal[0] !== sign ||
    arm.bounds ||
    wall <= 0 ||
    shoulder <= wall ||
    !box ||
    elbow <= 0 ||
    wrist <= elbow ||
    [forearm, hand].some(
      (c) => !c.bounds || !c.clipBounds || c.plane.normal[1] !== 1,
    )
  )
    return;

  const mesh = stripMesh(body, G.Upper);
  if (mesh.shells.length !== 1) return;
  const [hull] = mesh.shells;
  if (
    torso.bounds &&
    (!inBounds(...hull.lo, torso.bounds) || !inBounds(...hull.hi, torso.bounds))
  )
    return;
  const inner = sign < 0 ? 'hi' : 'lo',
    outer = sign < 0 ? 'lo' : 'hi';
  if (box[inner][0] !== arm.plane.point[0] || hull.hi[1] <= wrist) return;
  // Only follow an actual isolated end of this arm, never the opposite
  // hand or a well-supported torso detail behind the wrist.
  const broken = damage(body, original, forearm);
  if (
    !broken ||
    broken.shells.length < 2 ||
    !broken.shells.some(
      (s) =>
        s.hi[1] === hull.hi[1] &&
        s.lo[1] >= elbow &&
        sign * s[inner][0] > 0 &&
        sign * s[inner][0] < wall &&
        sign * s[outer][0] <= shoulder &&
        !s.triangles.some((t) => broken.protectedFaces.has(t)),
    )
  )
    return;

  // Between the pivot and elbow, demand a single free reach beyond
  // the shoulder. The gap to every other protrusion defines the bounds.
  const depth = elbow * 0.6;
  const layer = sliceHardware(mesh, depth, 1, new Uint8Array([1]));
  const limb = layer.find((p) => p.hi[1] === hull.hi[1]);
  if (
    !limb ||
    limb.protected ||
    limb.crossings < 3 ||
    sign * limb[outer][0] <= shoulder ||
    limb.lo[2] <= hull.lo[2]
  )
    return;
  const edge = sign * limb[inner][0];
  const neighbor = Math.max(
    0,
    ...layer.filter((p) => p !== limb).map((p) => sign * p[outer][0]),
  );
  if (neighbor >= edge || edge >= wall) return;
  const limit: [number, number, number] = [...box[inner]];
  limit[0] = (sign * (edge + neighbor)) / 2;
  const bounds = { ...box, [inner]: limit };
  const proposed: ISectionCut[] = [
    torso,
    {
      ...arm,
      plane: { point: [0, depth, 0], normal: [0, 1, 0] },
      bounds,
      clipBounds: true,
    },
    { ...forearm, bounds },
    { ...hand, bounds },
  ];
  const check = createSectionGeometryCheck(body);
  if (
    proposed.some(
      (c) => check(c).length || damage(body, proposed, c)?.shells.length !== 1,
    ) ||
    !retainsStump(body, proposed[1], proposed.slice(2)) ||
    !retainsStump(body, proposed[2], proposed.slice(3))
  )
    return;
  return proposed;
}
