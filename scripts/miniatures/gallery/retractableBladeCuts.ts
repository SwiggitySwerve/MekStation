/**
 * The blade and its rail are below the hand. Follow the rail to the cuff,
 * through the elbow and up to the shoulder ball. Whole-shell selectors
 * preserve both the removable fingers and the carrier under the wrist.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  frameErrors,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IHeldTool } from './heldTool';
import type { IStripMesh } from './stripMesh';
import type { IGalleryGeometry, IStripResult } from './types';

import { crosses, meshTree } from '../mounts/checks';
import { galleryCutPlan } from './cuts';
import { selectsExactly } from './cutsShell';
import { heldArmPlan } from './heldArm';
import { envelope, supportedHand } from './repairArm';
import { bladeSupports } from './retractableBlade';
import { stripMesh } from './stripMesh';
import { shellTree, span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];
type Plan = ReturnType<typeof galleryCutPlan>;

export function armParts(
  mesh: IStripMesh,
  rail: Shell,
  links: ShellContacts,
): [Shell[], Shell[], Shell[], Shell[]] | undefined {
  const { shells } = mesh;
  const near = (s: Shell) => links.neighbors(s.id).map((i) => shells[i]);
  const reach = (start: Shell[], blocked: Shell[]) => {
    const found = new Set(start);
    for (const s of found)
      for (const t of near(s)) if (!blocked.includes(t)) found.add(t);
    return [...found];
  };
  const [cuff] = near(rail).sort((a, b) => span(b, 1) - span(a, 1));
  if (!cuff || span(cuff, 1) < span(rail, 1) * 0.6) return;
  const palms = near(cuff).filter(
    (s) => s.lo[1] > cuff.hi[1] - span(cuff, 1) / 4,
  );
  const hand = reach(palms, [cuff, rail]);
  if (hand.length < 5 || hand.some((s) => s.lo[1] < 0)) return;
  const core = shells
    .filter((s) => s.lo[0] < 0 && s.hi[0] > 0)
    .sort((a, b) => span(b, 0) - span(a, 0))[0];
  if (!core) return;
  // The ball meets the core on both meshes. Simplification can clear
  // the upper casting itself of the core and leave only that joint.
  const elbow = near(cuff);
  const upper = [...new Set([...elbow, ...elbow.flatMap(near)])].filter(
    (s) =>
      s.hi[0] < 0 &&
      span(s, 2) > span(cuff, 2) * 0.65 &&
      s.hi[2] > cuff.hi[2] &&
      near(s).some((t) => t !== core && near(core).includes(t)),
  );
  if (upper.length !== 1) return;
  const [arm] = upper;
  const shoulder = near(arm).filter(
    (s) => s !== core && near(core).includes(s),
  );
  if (shoulder.length !== 1) return;
  const forearm = reach([cuff], [arm, ...hand]);
  const upperArm = reach([arm], [core, ...shoulder, ...forearm]);
  if (
    !forearm.includes(rail) ||
    [...hand, ...forearm, ...upperArm, ...shoulder].some((s) => s.hi[0] >= 0)
  )
    return;
  return [hand, forearm, upperArm, shoulder];
}

const sections = [
  S.LEFT_HAND,
  S.LEFT_FOREARM,
  S.LEFT_UPPER_ARM,
  S.LEFT_SHOULDER,
];

/** The long forearm casting overlaps both the hand and the upper arm.
 * Keep the middle half of each component's bounds for the selector.
 * Fingers and the isolated shoulder ball use their full bounds. */
function armBounds(parts: readonly Shell[]) {
  const box = new Box3();
  for (const s of parts) {
    const lo = new Vector3(...s.lo),
      hi = new Vector3(...s.hi);
    box.expandByPoint(lo.clone().lerp(hi, 0.25));
    box.expandByPoint(hi.lerp(lo, 0.25));
  }
  return { lo: box.min.toArray(), hi: box.max.toArray() };
}

/** A pitched slide can project taller than a pivoted bracket. Measure
 * its shape in the donor frame, using only contacts on the fitted body. */
function transferredSeat(
  held: IHeldTool,
  mesh: IStripMesh,
  contacts: Shell[],
  links: ShellContacts,
) {
  const { sourceToFit, originalTool } = held;
  if (
    !sourceToFit ||
    !originalTool ||
    frameErrors(sourceToFit).length ||
    surfaceDigest(transformByFrame(originalTool, sourceToFit)) !==
      surfaceDigest(held.tool)
  )
    return;
  const blades = stripMesh(originalTool, G.Upper).shells;
  if (blades.length !== 1) return;
  const inverse = invertFrame(sourceToFit);
  const projected = contacts.map((s) => {
    const box = new Box3(),
      v = new Vector3();
    for (const t of s.triangles)
      for (let i = 0; i < 3; i++) {
        v.fromArray(mesh.positions, mesh.indices[3 * t + i] * 3);
        box.expandByPoint(v.fromArray(applyFrame(inverse, v.toArray())));
      }
    return { ...s, lo: box.min.toArray(), hi: box.max.toArray() };
  });
  const seat = bladeSupports(projected, blades[0], links);
  if (seat) return { ...seat, rail: mesh.shells[seat.rail.id] };
}

export function retractableBladePlan(
  held: IHeldTool,
  strip: IStripResult,
  geometry: IGalleryGeometry,
  existing?: Plan,
): Plan | undefined {
  const { surfaces } = strip;
  const mesh = stripMesh(surfaces, G.Upper),
    links = new ShellContacts(mesh);
  const blades = stripMesh(held.tool, G.Upper).shells;
  if (blades.length !== 1) return;
  const tree = meshTree(held.tool);
  const contacts = mesh.shells.filter((s) =>
    crosses(tree, shellTree(mesh, s.id)),
  );
  const seat = held.sourceToFit
    ? transferredSeat(held, mesh, contacts, links)
    : bladeSupports(contacts, blades[0], links);
  if (!seat) return;
  const groups = armParts(mesh, seat.rail, links);
  if (!groups) return;
  const [hand, forearm] = groups;
  const all = groups.flat();
  if (
    new Set(all).size !== all.length ||
    all.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t))) ||
    !supportedHand(mesh, hand, forearm, surfaces, 0) ||
    !contacts.every(
      (s) => forearm.includes(s) || (seat.sliding && hand.includes(s)),
    )
  )
    return;
  const check = createSectionGeometryCheck(surfaces);
  const removed: ISectionCut[] = [];
  for (const [i, group] of groups.entries()) {
    const { lo, hi } = i === 1 || i === 2 ? armBounds(group) : envelope(group);
    const cut: ISectionCut = {
      section: sections[i],
      group: G.Upper,
      mode: SectionCutMode.REMOVE_SHELLS,
      plane: { point: [hi[0], 0, 0], normal: [-1, 0, 0] },
      bounds: { lo, hi },
    };
    if (!selectsExactly(surfaces, mesh, cut, group) || check(cut).length)
      return;
    removed.push(cut);
  }
  return heldArmPlan(
    surfaces,
    geometry,
    removed,
    existing ?? galleryCutPlan(surfaces, geometry),
    S.LEFT_TORSO,
  );
}
