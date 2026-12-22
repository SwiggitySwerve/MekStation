/**
 * A rigid quadruped may stack paired side lasers under two distinct roof guns.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  legChainsForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IBarrelAxis } from './barrelAxis';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { pairedBarrel } from './barrels';
import { galleryCutPlan } from './cuts';
import { selectsExactly } from './cutsShell';
import { envelope } from './repairArm';
import { rosterStatus, type IGalleryRoster } from './rosters';
import { removeCandidate } from './strip';
import { backs, barrelShells, frontFace, supported } from './stripCandidates';
import { galleryBounds, galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { rotaryCluster } from './stripRotary';
import { ShellContacts } from './stripSupports';
import { createSectionGeometryCheck } from './verifySections';

const sides = [
  [L.LEFT_TORSO, S.LEFT_TORSO, -1],
  [L.RIGHT_TORSO, S.RIGHT_TORSO, 1],
] as const;

interface IBore {
  readonly support: number;
  readonly root: IRemoval & { readonly axis: IBarrelAxis };
}

/** Require the same two laser styles in both side stacks. The primary
 * gun comes first in the stock order used by the runtime seat allocator. */
function rotarySide(roster: IGalleryRoster) {
  const { weapons, issues } = rosterStatus(roster, false);
  if (
    issues ||
    weapons.length !== 6 ||
    weapons.some((w) => w.isRearMounted !== false)
  )
    return;
  const groups = sides.map(([side]) =>
    weapons.filter((w) => w.location === side).map((w) => w.style),
  );
  const laser = groups[0][1];
  if (
    !laser ||
    parseStyle(laser).family !== 'pulse' ||
    groups.some((g) => g.length !== 3 || g[1] !== laser || g[2] !== laser)
  )
    return;
  const primary = groups.map((g) => parseStyle(g[0]).family);
  if (primary.includes('rotary') && primary.includes('ppc'))
    return sides[primary.indexOf('rotary')][0];
}

/** Remove the real sleeves below the recipe waist. The flanges to either
 * side of a long cannon do not have independent bores or backing surfaces. */
function strip(
  source: IStripResult['surfaces'],
  rotary: L,
): IStripResult | undefined {
  const { eye } = galleryEyes(source, G.Lower);
  if (!eye.has || eye.lo[0] >= 0 || eye.hi[0] <= 0) return;
  const mesh = stripMesh(source, G.Lower);
  const links = new ShellContacts(mesh);
  const rotor = rotaryCluster(mesh, rotary, eye.hi[2]);
  const edits = new StripEdits(mesh);
  if (!rotor || !edits.remove(rotor.triangles)) return;
  const { height } = galleryBounds(source);
  const parts = mesh.shells
    .filter(
      (s) =>
        !rotor.parts.includes(s) &&
        !s.triangles.some((t) => mesh.protectedFaces.has(t)),
    )
    .map(({ id, lo, hi }) => ({ kind: 'shell' as const, shell: id, lo, hi }));
  const barrels = barrelShells(mesh, parts, 1, height);
  const removals: IRemoval[] = [];
  for (const [location, , sign] of sides) {
    const guns: IBore[] = [];
    for (const part of barrels) {
      if (
        part.hi[1] <= 0 ||
        (sign < 0 ? part.hi[0] >= eye.lo[0] : part.lo[0] <= eye.hi[0])
      )
        continue;
      const c = supported(mesh, part, 1, height);
      if (!c) continue;
      if (
        c.support === undefined ||
        !links.neighbors(c.shell).includes(c.support)
      )
        return;
      const r = removeCandidate(
        mesh,
        edits,
        { location, rear: false, mortar: false, openings: 0, count: 3 },
        c,
        height,
      );
      if (!r?.axis || r.axis.reach < r.axis.width) return;
      const center = applyFrame(r.axis.frame, [0, -r.axis.reach, 0]);
      const hit = frontFace(mesh, c, center[0], center[2], 1);
      if (
        hit.shell !== c.support ||
        Math.abs(hit.depth - center[1]) > r.axis.width * 0.001
      )
        return;
      guns.push({ support: c.support, root: { ...r, center, axis: r.axis } });
    }
    guns.sort((a, b) => b.root.center[2] - a.root.center[2]);
    if (guns.length !== (location === rotary ? 2 : 3)) return;
    const main = location === rotary ? rotor.root : guns.shift()!.root;
    const [top, bottom] = guns;
    const a = top.root.axis,
      b = bottom.root.axis;
    const tolerance = a.width * 0.1;
    if (
      main.center[2] <= eye.hi[2] ||
      top.root.center[2] > eye.hi[2] ||
      bottom.root.center[2] >= eye.lo[2] ||
      top.support !== bottom.support ||
      top.root.center[2] - bottom.root.center[2] <=
        Math.max(a.height, b.height) ||
      Math.hypot(
        top.root.center[0] - bottom.root.center[0],
        top.root.center[1] - bottom.root.center[1],
      ) > tolerance ||
      Math.hypot(a.width - b.width, a.height - b.height, a.reach - b.reach) >
        tolerance ||
      Math.hypot(...a.frame.forward.map((n, i) => n - b.frame.forward[i])) >
        0.04
    )
      return;
    removals.push({ ...main, stockSocketOrder: 1 }, top.root, bottom.root);
  }
  return { surfaces: edits.apply(source), removals, warnings: [] };
}

/** A tall rear leg fin can extend above the turret. Limit the cut to
 * independent side shells carried wholly above the hip, and prove the
 * actual runtime selector removes exactly those shells and no leg faces. */
function batteryCuts(
  { surfaces, removals }: IStripResult,
  geometry: IGalleryGeometry,
) {
  const { seed, refined } = galleryCutPlan(surfaces, geometry);
  const mesh = stripMesh(surfaces, G.Lower);
  const check = createSectionGeometryCheck(surfaces);
  const legs = legChainsForConfiguration(geometry.configuration);
  const hips = refined.filter((c) => legs.some((l) => c.section === l.thigh));
  if (hips.length !== 4 || hips.some((c) => c.plane.normal[2] !== -1)) return;
  const hip = Math.max(...hips.map((c) => c.plane.point[2]));
  const { eye } = galleryEyes(surfaces, G.Lower);
  for (const [location, section, sign] of sides) {
    const index = refined.findIndex((c) => c.section === section);
    if (index < 0) return;
    const parts = mesh.shells.filter(
      (s) =>
        s.lo[2] > hip &&
        s.hi[1] < eye.lo[1] &&
        (sign < 0 ? s.hi[0] < 0 : s.lo[0] > 0),
    );
    const roots = removals.filter((r) => r.location === location);
    if (
      !roots.every((r) => parts.some((s) => backs(mesh, s, r))) ||
      parts.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t)))
    )
      return;
    const bounds = envelope(parts);
    const wall = sign < 0 ? bounds.hi[0] : bounds.lo[0];
    const cut: ISectionCut = {
      section,
      group: G.Lower,
      mode: Mode.REMOVE_SHELLS,
      bounds,
      plane: { point: [wall, 0, 0], normal: [sign, 0, 0] },
    };
    if (check(cut).length || !selectsExactly(surfaces, mesh, cut, parts))
      return;
    refined[index] = cut;
  }
  return { seed, refined };
}

export function pairedQuadBattery(
  studio: IStripResult['surfaces'],
  board: IStripResult['surfaces'],
  geometry: IGalleryGeometry,
  roster: IGalleryRoster,
):
  | {
      high: IStripResult;
      low: IStripResult;
      studio: ReturnType<typeof galleryCutPlan>;
      board: ReturnType<typeof galleryCutPlan>;
    }
  | undefined {
  if (
    !geometry.rigid ||
    legChainsForConfiguration(geometry.configuration).length !== 4
  )
    return;
  const rotary = rotarySide(roster);
  if (!rotary) return;
  const high = strip(studio, rotary),
    low = strip(board, rotary);
  if (
    !high ||
    !low ||
    !high.removals.every((r, i) => pairedBarrel(low.removals[i], r))
  )
    return;
  const a = batteryCuts(high, geometry),
    b = batteryCuts(low, geometry);
  if (a && b) return { high, low, studio: a, board: b };
}
