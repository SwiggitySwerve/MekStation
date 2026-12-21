/**
 * Pair two deep launchers and the rows of three staggered guns below
 * them on the same casting. The missing visual item stays in the roster.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { galleryCutPlan } from './cuts';
import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { barrelFaces, section, type IBarrelAxis } from './barrelAxis';
import { barrelAxesAgree } from './barrels';
import { printedShell } from './printedInsert';
import { pairedRemovals } from './registration';
import { distance } from './seats';
import { frontFace, removalShortfall } from './stripCandidates';
import { turnedBayCuts, turnedSides } from './turnedBayCuts';
import { stripTurnedBays, type ITurnedPrint } from './turnedBayShells';

type Status = ReturnType<typeof rosterStatus>;

export function matchesTurnedRoster({
  weapons,
  requested,
  issues,
}: Status): boolean {
  if (
    weapons.length !== 9 ||
    requested !== 10 ||
    issues !== 1 ||
    weapons.some((w) => w.isRearMounted !== false)
  )
    return false;
  if (
    !weapons.some((w) => w.location === L.LEFT_ARM && w.style === 'flamer.s1')
  )
    return false;
  return turnedSides.every(([location]) => {
    const side = weapons.filter((w) => w.location === location);
    return (
      side.length === 4 &&
      side.some((w) => w.style === 'missile.srm.s1.r6') &&
      side.filter((w) => w.style === 'flamer.s1').length === 3
    );
  });
}

function expectedStrip({ warnings }: IStripResult) {
  const expected = turnedSides.flatMap(([location]) => {
    const base = { location, rear: false };
    return [
      removalShortfall({ ...base, openings: 6 }, 0, 1),
      removalShortfall(base, location === L.LEFT_TORSO ? 0 : 1, 3),
    ];
  });
  return (
    warnings.length === expected.length &&
    expected.every((w) => warnings.includes(w))
  );
}

/** Simplification can move the fitted center of a well. Verify both its
 * nearest unique counterpart and the actual blind hole at the studio ray. */
function sameTray(
  print: ITurnedPrint,
  id: number,
  board: IRemoval,
  studio: IRemoval,
) {
  const lip = studio.face,
    other = board.face;
  if (
    !lip?.wells ||
    !other?.wells ||
    !studio.reach ||
    !board.reach ||
    Math.abs(board.reach - studio.reach) > studio.reach * 0.01 ||
    distance(lip.frame.forward, other.frame.forward) > 0.001 ||
    distance(lip.frame.origin, other.frame.origin) > lip.width * 0.03 ||
    Math.abs(lip.width - other.width) > lip.width * 0.03 ||
    Math.abs(lip.height - other.height) > lip.height * 0.01
  )
    return false;
  const probe = printedShell(print.mesh, id, lip);
  const available = new Set(other.wells);
  const inverse = invertFrame(print.frame);
  for (const w of lip.wells) {
    const target = applyFrame(lip.frame, [w.x, 0, w.z]);
    const matches = [...available].filter(
      (q) =>
        distance(target, applyFrame(other.frame, [q.x, 0, q.z])) <
        w.radius * 0.6,
    );
    if (matches.length !== 1 || !probe.open(w)) return false;
    available.delete(matches[0]);
    const [x, y, z] = applyFrame(inverse, target);
    const { lo, hi } = print.view.shells[id];
    const backing = frontFace(
      print.view,
      { kind: 'shell', shell: id, lo, hi },
      x,
      z,
      1,
    );
    const mouth = frontFace(print.view, undefined, x, z, 1);
    if (
      mouth.shell !== id ||
      mouth.depth <= backing.depth ||
      Math.abs(y - backing.depth - studio.reach) > w.radius * 0.01
    )
      return false;
  }
  return !available.size;
}

/** A decimated gun can end in a flat polygon. Check the actual shaft at
 * three stations, plus the front and exposed backing, before transferring
 * the studio axis. An intact board bore must agree independently. */
function sameShaft(
  print: ITurnedPrint,
  id: number,
  root: IRemoval,
  axis: IBarrelAxis,
) {
  const { view, frame } = print;
  if (root.axis && !barrelAxesAgree(axis, root.axis)) return false;
  const size = Math.min(axis.width, axis.height);
  const [x, y, z] = applyFrame(invertFrame(frame), axis.frame.origin);
  const { lo, hi } = view.shells[id];
  const part = { kind: 'shell' as const, shell: id, lo, hi };
  const tip = frontFace(view, undefined, x, z, 1);
  const backing = frontFace(view, part, x, z, 1);
  if (
    distance(frame.forward, axis.frame.forward) > 0.001 ||
    tip.shell !== id ||
    Math.abs(hi[1] - y) > 0.1 * size ||
    Math.abs(y - tip.depth) > 0.16 * size ||
    Math.abs(y - axis.reach - backing.depth) > 0.06 * size
  )
    return false;
  const faces = barrelFaces(view, part, 1);
  return [0.15, 0.5, 0.85].every((f) => {
    const cut = section(
      faces,
      new Vector3(0, 1, 0),
      y - (1 - f) * axis.reach,
      new Vector3(1, 0, 0),
      new Vector3(0, 0, 1),
    );
    return (
      cut &&
      Math.hypot(cut.x - x, cut.z - z) < 0.05 * size &&
      Math.abs(cut.width - axis.width) < 0.12 * size &&
      Math.abs(cut.height - axis.height) < 0.08 * size
    );
  });
}

export function pairedTurnedBays(
  studio: IStripResult['surfaces'],
  board: IStripResult['surfaces'],
  originalHigh: IStripResult,
  originalLow: IStripResult,
  geometry: IGalleryGeometry,
  status: Status,
):
  | {
      high: IStripResult;
      low: IStripResult;
      studio: ReturnType<typeof galleryCutPlan>;
      board: ReturnType<typeof galleryCutPlan>;
      axes: Map<IRemoval, IBarrelAxis>;
      faces: Set<IRemoval>;
    }
  | undefined {
  if (
    geometry.rigid ||
    !matchesTurnedRoster(status) ||
    !expectedStrip(originalHigh) ||
    !expectedStrip(originalLow)
  )
    return;
  const a = stripTurnedBays(studio, originalHigh),
    b = stripTurnedBays(board, originalLow);
  if (!a || !b) return;
  const high = a.strip,
    low = b.strip;
  const pairs = pairedRemovals(high.removals, low.removals);
  if (pairs.size !== status.weapons.length) return;
  const axes = new Map<IRemoval, IBarrelAxis>();
  const faces = new Set<IRemoval>();
  const shared: IRemoval[] = [];
  for (const [root, ref] of pairs) {
    if (root.location === L.LEFT_ARM) continue;
    const id = b.parts.get(root);
    if (id === undefined) return;
    if (ref.face) {
      if (!sameTray(b, id, root, ref)) return;
      faces.add(root);
    } else {
      if (!ref.axis || !sameShaft(b, id, root, ref.axis)) return;
      axes.set(root, ref.axis);
    }
    shared.push({ ...root, axis: ref.axis, face: ref.face });
  }
  if (faces.size !== 2 || axes.size !== 6) return;
  const top = turnedBayCuts(high, high.removals, a.frame, geometry);
  const bottom = turnedBayCuts(low, shared, b.frame, geometry);
  if (top && bottom)
    return { high, low, studio: top, board: bottom, axes, faces };
}
