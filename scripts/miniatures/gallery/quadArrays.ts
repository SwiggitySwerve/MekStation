/**
 * Rigid quadrupeds can carry a pair of lenses outside a vertical bank of
 * linked guns. A four-tube sleeve is one receiver, not four removals.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */

import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import type {
  ISeatHardpoint,
  ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  invertFrame,
  rotateDirection,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  legChainsForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ISeatScene, ISeatView } from './seatProjection';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { axialProfile } from './axialShell';
import { barrelAxis, type IBarrelAxis } from './barrelAxis';
import { pairedBarrel } from './barrels';
import { coversCircle, type ISection } from './barrelSections';
import { galleryCutPlan } from './cuts';
import { protectQuadGuards } from './quadGuard';
import { rosterStatus, type IGalleryRoster } from './rosters';
import { distance, makeSeat, patches, type IChoice } from './seats';
import { frontFace, removalShortfall, supported } from './stripCandidates';
import {
  galleryBounds,
  galleryEyes,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';
import { shellWitness, span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];
const sides = [
  [L.LEFT_TORSO, S.LEFT_TORSO, -1],
  [L.RIGHT_TORSO, S.RIGHT_TORSO, 1],
] as const;

function stockMatches(roster: IGalleryRoster) {
  const { weapons, issues } = rosterStatus(roster, false);
  if (
    issues ||
    weapons.length !== 12 ||
    weapons.some((w) => w.isRearMounted !== false)
  )
    return false;
  const expected = [
    'laser.er.s2',
    'pulse.s2',
    'machine-gun.s1',
    'machine-gun.s1',
    'machine-gun.s1',
    'machine-gun.array.s2',
  ];
  return sides.every(([location]) => {
    const rows = weapons.filter((w) => w.location === location);
    return (
      rows.length === expected.length &&
      rows.every((w, i) => w.style === expected[i])
    );
  });
}

function lenses(mesh: IStripMesh, parts: readonly Shell[], height: number) {
  const matches = parts
    .flatMap((s) => {
      if (span(s, 0) < height * 0.04 || span(s, 1) < 2 * span(s, 0)) return [];
      const c = supported(
        mesh,
        { kind: 'shell', shell: s.id, lo: s.lo, hi: s.hi },
        1,
        height,
      );
      if (!c || c.support === undefined) return [];
      const axis = barrelAxis(mesh, c, 1);
      if (!axis) return [];
      return [{ part: s, support: c.support, axis }];
    })
    .sort((a, b) => b.part.hi[2] - a.part.hi[2]);
  if (matches.length !== 2) return;
  const [upper, lower] = matches;
  const a = upper.axis,
    b = lower.axis;
  const size = a.width;
  if (
    upper.support !== lower.support ||
    a.reach < size ||
    Math.hypot(a.width - b.width, a.height - b.height, a.reach - b.reach) >
      size * 0.1 ||
    Math.abs(a.frame.origin[0] - b.frame.origin[0]) > size * 0.05 ||
    a.frame.origin[2] - b.frame.origin[2] < size ||
    Math.hypot(...a.frame.forward.map((v, i) => v - b.frame.forward[i])) > 0.01
  )
    return;
  return matches;
}

interface IArraySleeve {
  readonly parts: Shell[];
  readonly rim: ISection;
  readonly tip: number;
  readonly start: number;
}

export function arraySleeve(
  mesh: IStripMesh,
  links: ShellContacts,
  shell: Shell,
  parts: readonly Shell[],
  lens: Pick<IBarrelAxis, 'frame' | 'width'>,
  support: number,
): IArraySleeve | undefined {
  const { frame, width: size } = lens;
  if (!links.neighbors(shell.id).includes(support)) return;
  const casing = axialProfile(mesh, shell, frame);
  const rim = casing?.at(0.98);
  if (
    !casing ||
    !rim ||
    Math.abs(rim.width - rim.height) > size * 0.07 ||
    rim.width < size * 0.45 ||
    rim.width > size * 0.65
  )
    return;
  const tubes = parts.flatMap((t) => {
    if (!links.neighbors(shell.id).includes(t.id) || span(t, 0) > size * 0.25)
      return [];
    const tube = axialProfile(mesh, t, frame);
    const front = tube?.at(0.9),
      back = tube?.at(0.1);
    if (
      !tube ||
      !front ||
      !back ||
      tube.end - tube.start < size ||
      Math.hypot(front.x - back.x, front.z - back.z) > size * 0.06
    )
      return [];
    const dx = front.x - rim.x,
      dz = front.z - rim.z;
    const d = Math.hypot(dx, dz);
    if (d < rim.width * 0.18 || d > rim.width * 0.37) return [];
    return [{ ...tube, angle: Math.atan2(dz, dx) }];
  });
  if (
    tubes.length !== 4 ||
    !coversCircle(
      tubes.map((t) => t.angle),
      Math.PI * 0.64,
    ) ||
    tubes.some(
      (t) =>
        t.end <= casing.end ||
        t.end - casing.end > size * 0.18 ||
        Math.abs(t.end - tubes[0].end) > size * 0.04 ||
        Math.abs(t.start - tubes[0].start) > size * 0.04,
    )
  )
    return;
  return {
    parts: [shell, ...tubes.map((t) => t.s)],
    rim,
    tip: Math.max(...tubes.map((t) => t.end)),
    start: casing.start,
  };
}

export function arrayRemoval(
  location: L,
  parts: readonly Shell[],
  axis: IBarrelAxis,
): IRemoval {
  return {
    kind: 'shell',
    location,
    rear: false,
    center: applyFrame(axis.frame, [0, -axis.reach, 0]),
    width: axis.width,
    height: axis.height,
    reach: axis.reach,
    axis,
    removedTriangles: parts.reduce((n, s) => n + s.triangles.length, 0),
    capTriangles: 0,
  };
}

/** Adjacent castings overlap behind the bores. Leave one percent of the
 * pitch on each side of the mid-plane, trimming only the rear casing. */
export function arrayReceiver(
  location: L,
  group: readonly Shell[],
  axis: IBarrelAxis,
  neighbors: readonly { dx: number; dz: number }[],
): IRemoval {
  const casingCuts = neighbors.map(({ dx, dz }) => {
    const d = Math.hypot(dx, dz);
    return {
      point: applyFrame(axis.frame, [dx * 0.49, 0, dz * 0.49]),
      normal: rotateDirection(axis.frame, [dx / d, 0, dz / d]),
    };
  });
  return {
    ...arrayRemoval(location, group, axis),
    sleeveWells: 4,
    stockPiece: {
      style: 'machine-gun.s1',
      shells: group.map(shellWitness),
      ...(casingCuts.length ? { casingCuts } : {}),
    },
  };
}

function strip(source: IStripResult['surfaces']): IStripResult | undefined {
  const { eye } = galleryEyes(source, G.Lower);
  if (!eye.has || eye.lo[0] >= 0 || eye.hi[0] <= 0) return;
  const mesh = stripMesh(source, G.Lower),
    links = new ShellContacts(mesh);
  const { height } = galleryBounds(source);
  const edits = new StripEdits(mesh);
  const removals: IRemoval[] = [],
    warnings: string[] = [];
  for (const [location, , sign] of sides) {
    const parts = mesh.shells.filter(
      (s) =>
        s.lo[1] > 0 &&
        s.hi[2] > eye.hi[2] &&
        (sign < 0 ? s.hi[0] < eye.lo[0] : s.lo[0] > eye.hi[0]),
    );
    const pair = lenses(mesh, parts, height);
    if (!pair) return;
    const { axis: lens, support } = pair[0];
    const stack = parts.filter(
      (s) =>
        s.lo[2] > eye.hi[2] &&
        span(s, 1) > 3 * lens.width &&
        Math.abs(span(s, 0) - lens.width) < lens.width * 0.1 &&
        Math.max(Math.abs(s.lo[0]), Math.abs(s.hi[0])) <
          Math.abs(lens.frame.origin[0]) - lens.width,
    );
    if (stack.length !== 3) return;
    const bank = stack
      .flatMap((s) => arraySleeve(mesh, links, s, parts, lens, support) ?? [])
      .sort((a, b) => b.rim.z - a.rim.z);
    if (bank.length !== 3) return;
    const signatures = bank.flatMap((g) => g.parts);
    const pitch = (bank[0].rim.z - bank[2].rim.z) / 2;
    if (
      pitch < lens.width * 0.5 ||
      pitch > lens.width ||
      new Set(signatures).size !== 15 ||
      bank.some(
        (g, i) =>
          Math.hypot(
            g.rim.x - bank[0].rim.x,
            g.rim.z + i * pitch - bank[0].rim.z,
            g.tip - bank[0].tip,
          ) >
            lens.width * 0.08 ||
          g.parts.some((s) =>
            links
              .neighbors(s.id)
              .some(
                (id) => id !== support && !signatures.includes(mesh.shells[id]),
              ),
          ),
      )
    )
      return;
    const assemblies = [...pair.map((g) => g.part), ...signatures];
    if (!edits.remove(assemblies.flatMap((s) => s.triangles))) return;
    const frame: IFrame = { ...lens.frame, origin: [0, 0, 0] };
    const bare = stripMesh(
      transformByFrame(edits.apply(source), invertFrame(frame)),
      G.Lower,
    );
    for (const { part, axis } of pair)
      removals.push(arrayRemoval(location, [part], axis));
    for (const { parts: group, rim, tip, start } of bank) {
      const base = frontFace(bare, undefined, rim.x, rim.z, 1);
      if (!(base.depth > start && tip - base.depth > rim.width)) return;
      const axis = {
        width: rim.width,
        height: rim.height,
        reach: tip - base.depth,
        frame: { ...frame, origin: applyFrame(frame, [rim.x, tip, rim.z]) },
      };
      const adjacent = links.neighbors(group[0].id);
      const neighbors = bank
        .filter((other) => adjacent.includes(other.parts[0].id))
        .map((other) => ({ dx: 0, dz: other.rim.z - rim.z }));
      removals.push(arrayReceiver(location, group, axis, neighbors));
    }
    warnings.push(removalShortfall({ location, rear: false }, 5, 6));
  }
  return { surfaces: edits.apply(source), removals, warnings };
}

function arrayCuts(
  { surfaces, removals }: IStripResult,
  geometry: IGalleryGeometry,
) {
  const { seed, refined } = galleryCutPlan(surfaces, geometry);
  const head = refined.find((c) => c.section === S.HEAD);
  if (!head?.bounds) return;
  const check = createSectionGeometryCheck(surfaces);
  for (const [location, id, sign] of sides) {
    const i = refined.findIndex((c) => c.section === id);
    const old = refined[i];
    if (!old?.clipBounds || old.plane.normal[0] !== sign) return;
    const edge = sign < 0 ? head.bounds.lo[0] : head.bounds.hi[0];
    const candidate: ISectionCut = {
      ...old,
      plane: { point: [edge, 0, 0], normal: [sign, 0, 0] },
    };
    if (
      check(candidate).length ||
      removals.some(
        (r) =>
          r.location === location && sign * (r.center[0] - edge) <= r.width / 2,
      )
    )
      return;
    refined[i] = candidate;
  }
  const legs = legChainsForConfiguration(geometry.configuration);
  const guarded = protectQuadGuards(
    surfaces,
    refined,
    legs.map((l) => l.thigh),
  );
  return { seed, refined: guarded.slice() };
}

export function pairedQuadArrays(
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
    legChainsForConfiguration(geometry.configuration).length !== 4 ||
    !stockMatches(roster)
  )
    return;
  const high = strip(studio),
    low = strip(board);
  if (
    !high ||
    !low ||
    !high.removals.every((r, i) => pairedBarrel(low.removals[i], r))
  )
    return;
  const a = arrayCuts(high, geometry),
    b = arrayCuts(low, geometry);
  if (a && b) return { high, low, studio: a, board: b };
}

/** A measured sleeve needs only a visible bearing for its own rim.
 * A wide default patch search would collapse tightly spaced neighbors. */
export function arraySeat(
  scene: ISeatScene,
  view: ISeatView,
  root: IRemoval,
  id: string,
): ISeatHardpoint | undefined {
  let best: IChoice | undefined;
  for (const sample of view.visible.get(root.location) ?? []) {
    const shift = distance(sample.at, root.center);
    if (
      shift > Math.min(root.width, root.height) * 0.2 ||
      (best && -shift <= best.score)
    )
      continue;
    best = {
      sample,
      score: -shift,
      forward: view.forward,
      up: view.up,
      scale: Math.min(scene.height / 50, root.width * 0.4),
    };
  }
  if (best) return makeSeat(best, id);
}

/** Keep the same order as the physical stock row. The final array entry
 * has no separate printed receiver: use a clear armor patch, leaving the
 * removal shortfall visible. Never stack the array on a measured gun. */
export function seatQuadArrays(
  scene: ISeatScene,
  roots: readonly IRemoval[],
  seat: ISeatHardpoint,
  result: ISeatHardpoint[],
  reference: readonly ISeatHardpoint[],
): boolean {
  if (
    !scene.geometry.rigid ||
    roots.length !== 5 ||
    roots.filter((r) => r.sleeveWells === 4).length !== 3 ||
    roots.some((r) => !r.axis || r.rear)
  )
    return false;
  const ordered = [...roots].sort(
    (a, b) =>
      Number(!!a.sleeveWells) - Number(!!b.sleeveWells) ||
      b.center[2] - a.center[2],
  );
  const frame = ordered[0].axis!.frame;
  const view = scene.along(frame, true);
  const local: ISeatHardpoint[] = [];
  for (const [i, root] of ordered.entries()) {
    const mounted = arraySeat(
      scene,
      view,
      root,
      i ? seat.id + '-' + (i + 1) : seat.id,
    );
    if (!mounted) return false;
    local.push(mounted);
  }
  const spare = seat.id + '-6';
  // The unpaired optic above one shoulder can also present a large flat
  // front. Stay on the bridge between the lenses and the linked guns.
  const x = (ordered[0].center[0] + ordered[2].center[0]) / 2;
  const z = (ordered[0].center[2] + ordered[1].center[2]) / 2;
  let best: IChoice | undefined;
  for (const p of patches(
    view,
    scene,
    seat.location,
    [],
    [...result.filter((s) => s !== seat), ...local],
    reference.find((s) => s.id === spare),
  )) {
    const [px, , pz] = p.sample.at;
    const gap = Math.hypot(px - x, pz - z);
    if (gap > ordered[0].width / 2) continue;
    const score = p.score - (6 * gap) / ordered[0].width;
    if (!best || score > best.score) best = { ...p, score };
  }
  if (!best) return false;
  result[result.indexOf(seat)] = local[0];
  result.push(...local.slice(1), makeSeat(best, spare));
  return true;
}
