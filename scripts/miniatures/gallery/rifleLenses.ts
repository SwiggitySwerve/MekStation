/**
 * A fist can hide the center of the box around an inboard wrist laser.
 * Follow the outboard rifle back to the forearm and check the actual
 * shaft and exposed lens there before removing anything from either arm.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  invertFrame,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { rosterStatus } from './rosters';
import type { IStripResult } from './types';

import { axialProfile } from './axialShell';
import { barrelAxis } from './barrelAxis';
import { fitInboardPair, type InboardLevel } from './inboardLenses';
import { distance } from './seats';
import { frontFace, barrelShape } from './stripCandidates';
import { visibleLens } from './stripChin';
import { stripMesh, type IStripMesh } from './stripMesh';
import { matchesLensShaft } from './stripPairedLenses';
import { matchingShell, span } from './stripShellGeometry';
import { sameShaft, type IPairedBattery } from './torsoBattery';

function forearm({ strip, mesh, contacts }: InboardLevel, arm: L) {
  const root = strip.removals.find((r) => r.location === arm);
  if (!root?.axis) return;
  const [x, y, z] = root.center;
  const hit = frontFace(mesh, undefined, x, z, 1);
  if (hit.shell === undefined || Math.abs(hit.depth - y) > 1e-4) return;
  const bridges = contacts.neighbors(hit.shell);
  if (bridges.length !== 1) return;
  const parents = contacts
    .neighbors(bridges[0])
    .filter((id) => id !== hit.shell);
  if (parents.length !== 1) return;
  const housing = mesh.shells[parents[0]];
  if (!(x < housing.lo[0] || x > housing.hi[0])) return;
  return { housing, root };
}

function observe(level: InboardLevel, arm: L, frame: IFrame) {
  const found = forearm(level, arm);
  if (!found) return;
  const { mesh, contacts, height } = level,
    { housing, root } = found;
  const matches = contacts.neighbors(housing.id).flatMap((id) => {
    const lens = mesh.shells[id],
      { lo, hi } = lens;
    const part = { kind: 'shell' as const, shell: id, lo, hi };
    if (
      !barrelShape(part, height) ||
      contacts.neighbors(id).length !== 1 ||
      lens.triangles.some((t) => mesh.protectedFaces.has(t)) ||
      !lo.every((v, i) => v > housing.lo[i] && hi[i] < housing.hi[i])
    )
      return [];
    const p = axialProfile(mesh, lens, frame),
      end = p?.at(0.9);
    if (!p || !end) return [];
    const [x, , z] = applyFrame(frame, [end.x, p.end, end.z]);
    const back = frontFace(mesh, part, x, z, 1);
    if (back.shell !== housing.id || back.depth >= hi[1]) return [];
    const candidate = {
      ...part,
      center: [x, back.depth, z] as const,
      width: span(lens, 0),
      height: span(lens, 2),
      reach: hi[1] - back.depth,
      support: housing.id,
    };
    const axis = barrelAxis(mesh, candidate, 1);
    if (
      !axis ||
      axis.reach > axis.width / 4 ||
      axis.reach < axis.width / 10 ||
      Math.abs(axis.width - root.axis!.width) > axis.width * 0.15 ||
      distance(axis.frame.forward, root.axis!.frame.forward) > 0.02 ||
      Math.abs(z - root.center[2]) > axis.width
    )
      return [];
    const middle =
      ((lo[1] + hi[1]) / 2 - axis.frame.origin[1]) / axis.frame.forward[1];
    if (
      !matchesLensShaft(
        mesh,
        { ...part, center: applyFrame(axis.frame, [0, middle, 0]) },
        axis,
      )
    )
      return [];
    // Looking straight along world Y tests the knuckles above the muzzle.
    // Confirm the full visibility sample along the measured firing axis.
    const inverse = invertFrame({ ...axis.frame, origin: [0, 0, 0] });
    const aimed = stripMesh(
      transformByFrame(level.strip.surfaces, inverse),
      G.Upper,
    );
    const own = matchingShell(aimed, lens);
    if (
      !own ||
      !visibleLens(aimed, {
        ...candidate,
        shell: own.id,
        lo: own.lo,
        hi: own.hi,
        center: applyFrame(inverse, axis.frame.origin),
        width: axis.width,
        height: axis.height,
      })
    )
      return [];
    return [{ lens, axis }];
  });
  if (matches.length === 1) return matches[0];
}

export function rifleLenses(
  high: IStripResult,
  low: IStripResult,
  studio: IStripMesh,
  board: IStripMesh,
  frame: IFrame,
  status: ReturnType<typeof rosterStatus>,
  prior: IPairedBattery['fitted'],
): IPairedBattery | undefined {
  const fitted = new Map(prior);
  for (const arm of [L.LEFT_ARM, L.RIGHT_ARM]) {
    const weapons = status.weapons.filter((w) => w.location === arm);
    const a = high.removals.filter((r) => r.location === arm),
      b = low.removals.filter((r) => r.location === arm);
    // The narrow elliptical nose loses corners during reduction. Require
    // every low-detail vertex on the long rifle to be an original point.
    if (
      weapons.length !== 2 ||
      weapons[0].style !== 'ppc.plasma.s2' ||
      weapons[1].style !== 'laser.s2' ||
      weapons.some((w) => w.isRearMounted !== false) ||
      a.length !== 1 ||
      b.length !== 1 ||
      !sameShaft(a[0], b[0], studio, board, 0.025)
    )
      return;
    // Both sockets accept energy weapons. Match the roster's first gun
    // to its long outboard shaft before assigning the recessed wrist lens.
    fitted.set(b[0], {
      studio: { ...a[0], stockSocketOrder: 1 },
      board: { ...b[0], axis: a[0].axis, stockSocketOrder: 1 },
    });
  }
  const recovered = fitInboardPair(
    high,
    low,
    2,
    (level, arm) => observe(level, arm, frame),
    (level, arm) => forearm(level, arm)?.housing,
  );
  if (recovered) return { ...recovered, fitted };
}
