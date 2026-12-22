/**
 * Match a row of three raised guns and two independently posed gun arms.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionCutMode as Mode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import {
  barrelAxis,
  barrelFaces,
  section,
  type IBarrelAxis,
} from './barrelAxis';
import { galleryCutPlan } from './cuts';
import { clearArmShards } from './cutsShard';
import { distance } from './seats';
import {
  barrelShape,
  frontFace,
  removalShortfall,
  supported,
} from './stripCandidates';
import {
  galleryBounds,
  galleryEyes,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];
type Status = ReturnType<typeof rosterStatus>;
type Plan = ReturnType<typeof galleryCutPlan>;

interface IRoofBattery {
  readonly high: IStripResult;
  readonly low: IStripResult;
  readonly studio: Plan;
  readonly board: Plan;
  readonly axes: ReadonlyMap<IRemoval, IBarrelAxis>;
}

const roof = [L.LEFT_TORSO, L.CENTER_TORSO, L.RIGHT_TORSO];
const arms = [L.LEFT_ARM, L.RIGHT_ARM];
const expected = [
  ...roof.map((location) => removalShortfall({ location, rear: false }, 0, 1)),
  ...arms.map((location) => 'strip-ambiguous:' + location + ':front:2/1'),
];

function matches(status: Status, places: readonly L[], family: string) {
  const group = status.weapons.filter(
    (w) => w.location && places.includes(w.location),
  );
  return (
    group.length === places.length &&
    new Set(group.map((w) => w.location)).size === places.length &&
    group.every(
      (w) => w.isRearMounted === false && w.style === group[0].style,
    ) &&
    parseStyle(group[0].style).family === family
  );
}

/** Each roof sleeve has a long, narrow liner and a thin rear disc.
 * Each arm has a short brace touching the receiver only at its nose.
 * Remove these with the barrel only if the assembly has one parent. */
function fixtures(
  tree: ShellContacts,
  gun: Shell,
  base: Shell,
  parts: Shell[],
  raised: boolean,
) {
  if (
    parts.some((p) =>
      tree.neighbors(p.id).some((i) => i !== gun.id && i !== base.id),
    )
  )
    return;
  const length = span(gun, 1);
  if (!raised) {
    const [brace] = parts;
    if (
      parts.length !== 1 ||
      brace.lo[1] >= gun.lo[1] ||
      brace.hi[1] > base.hi[1] ||
      brace.hi[1] <= gun.lo[1] ||
      span(brace, 1) > length ||
      [0, 2].some((i) => span(brace, i) > 2 * span(gun, i))
    )
      return;
    return brace;
  }
  if (parts.length !== 2) return;
  const [disc, liner] = parts.sort((a, b) => span(a, 1) - span(b, 1));
  if (
    span(disc, 1) > 0.05 * length ||
    disc.hi[1] > base.hi[1] ||
    tree.neighbors(disc.id).length !== 1 ||
    !tree.neighbors(liner.id).includes(base.id) ||
    span(liner, 1) < length * 0.6 ||
    liner.lo[1] < gun.lo[1] ||
    liner.hi[1] > gun.hi[1] - 0.1 * length ||
    [0, 2].some(
      (i) =>
        span(liner, i) > span(gun, i) * 0.7 ||
        liner.lo[i] < gun.lo[i] - 0.03 * span(gun, i) ||
        liner.hi[i] > gun.hi[i] + 0.03 * span(gun, i) ||
        span(disc, i) > 1.4 * span(gun, i),
    )
  )
    return;
  return liner;
}

function observe(input: IStripResult) {
  const { surfaces } = input;
  const { height } = galleryBounds(surfaces);
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper || eye.lo[0] >= 0 || eye.hi[0] <= 0)
    return;
  const mesh = stripMesh(surfaces, G.Upper);
  const tree = new ShellContacts(mesh),
    edits = new StripEdits(mesh);
  const removals: (IRemoval & { axis: IBarrelAxis })[] = [];
  const mounts = new Set<number>();
  for (const gun of mesh.shells) {
    const { lo, hi, id } = gun;
    const piece = { kind: 'shell' as const, shell: id, lo, hi };
    const raised = lo[2] > eye.hi[2];
    if (
      lo[1] <= 0 ||
      hi[1] <= eye.hi[1] ||
      (!raised && hi[2] >= eye.lo[2]) ||
      !barrelShape(piece, height) ||
      span(gun, 1) < 3 * Math.max(span(gun, 0), span(gun, 2))
    )
      continue;
    const side = hi[0] < eye.lo[0] ? -1 : lo[0] > eye.hi[0] ? 1 : 0;
    if (!side && (!raised || lo[0] >= 0 || hi[0] <= 0)) continue;
    const location = raised ? roof[side + 1] : arms[side < 0 ? 0 : 1];
    const neighbors = tree.neighbors(gun.id).map((i) => mesh.shells[i]);
    const bases = neighbors.filter(
      (s) =>
        span(s, 1) > 2 * span(gun, 1) &&
        s.hi[1] > lo[1] &&
        s.hi[1] < hi[1] &&
        [0, 2].every((k) => span(s, k) > 2 * span(gun, k)),
    );
    if (bases.length !== 1) continue;
    const [base] = bases;
    const extras = neighbors.filter((s) => s !== base);
    const insert = fixtures(tree, gun, base, extras, raised);
    if (!insert) continue;
    const ring = section(
      barrelFaces(mesh, piece, 1),
      new Vector3(0, 1, 0),
      base.hi[1],
      new Vector3(1, 0, 0),
      new Vector3(0, 0, 1),
    );
    if (!ring) continue;
    const { x, z, width, height: h } = ring;
    const c = supported(
      mesh,
      {
        ...piece,
        insert: insert.id,
        ring: {
          lo: [x - width / 2, lo[1], z - h / 2],
          hi: [x + width / 2, hi[1], z + h / 2],
        },
      },
      1,
      height,
    );
    if (!c || c.support !== base.id || c.reach < 3 * Math.max(width, h))
      continue;
    const axis = barrelAxis(
      mesh,
      { ...c, fittings: extras.map((s) => s.id) },
      1,
    );
    if (!axis || axis.frame.forward[1] < 0.97) continue;
    const center = applyFrame(axis.frame, [0, -axis.reach, 0]);
    const faces = [gun, ...extras].flatMap((s) => s.triangles);
    if (!edits.remove(faces)) return;
    mounts.add(base.id);
    removals.push({
      kind: 'shell',
      location,
      center,
      width,
      height: h,
      axis,
      rear: false,
      reach: hi[1] - center[1],
      removedTriangles: faces.length,
      capTriangles: 0,
    });
  }
  if (
    removals.length !== 5 ||
    mounts.size !== 5 ||
    new Set(removals.map((r) => r.location)).size !== 5
  )
    return;
  const body = edits.apply(surfaces);
  const bare = stripMesh(body, G.Upper);
  for (const {
    center: [x, y, z],
  } of removals)
    if (Math.abs(frontFace(bare, undefined, x, z, 1).depth - y) > height * 1e-5)
      return;
  return {
    surfaces: body,
    removals,
    warnings: input.warnings.filter((w) => !expected.includes(w)),
  };
}

type Observation = NonNullable<ReturnType<typeof observe>>;

/** A decimated sleeve can lose both horizontal flutes. Require the same
 * complete bank, an independently observed bore at each end and physical
 * support for the studio axis on the board receiver. */
function compare(high: Observation, low: Observation) {
  const axes = new Map<IRemoval, IBarrelAxis>();
  const bare = stripMesh(low.surfaces, G.Upper);
  for (const b of low.removals) {
    const a = high.removals.find((r) => r.location === b.location);
    if (!a) return;
    const first = a.axis,
      second = b.axis;
    const size = Math.min(
      first.width,
      first.height,
      second.width,
      second.height,
    );
    const [x, y, z] = a.center;
    if (
      distance(a.center, b.center) > 0.2 * size ||
      distance(first.frame.origin, second.frame.origin) > 0.09 * size ||
      distance(first.frame.forward, second.frame.forward) > 0.035 ||
      Math.abs(first.reach - second.reach) > 0.03 * size ||
      Math.abs(first.height - second.height) > 0.08 * size ||
      Math.abs(first.width - second.width) > 0.28 * size ||
      Math.abs(frontFace(bare, undefined, x, z, 1).depth - y) > 0.04 * size
    )
      return;
    axes.set(b, first);
  }
  return axes;
}

/** The forward tips distinguish each arm from the shoulder above it.
 * Identify whole-shell damage on the original print and recheck its cuts
 * on the stripped receivers at this resolution. */
function plan(
  input: IStripResult,
  output: IStripResult,
  geometry: IGalleryGeometry,
) {
  const { seed, refined } = galleryCutPlan(input.surfaces, geometry);
  const cuts = clearArmShards(input.surfaces, refined, geometry.configuration);
  const check = createSectionGeometryCheck(output.surfaces);
  for (const id of [
    S.LEFT_TORSO,
    S.RIGHT_TORSO,
    S.LEFT_UPPER_ARM,
    S.RIGHT_UPPER_ARM,
    S.LEFT_FOREARM,
    S.RIGHT_FOREARM,
  ]) {
    const selected = cuts.filter((c) => c.section === id);
    if (
      !selected.length ||
      selected.some((c) => c.mode !== Mode.REMOVE_SHELLS || check(c).length) ||
      !closedCascade(output.surfaces, cuts, selected[0], geometry.configuration)
    )
      return;
  }
  return { seed, refined: [...cuts] };
}

export function pairedRoofBattery(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: Status,
): IRoofBattery | undefined {
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    status.issues ||
    status.weapons.length !== 5 ||
    !matches(status, roof, 'gauss') ||
    !matches(status, arms, 'autocannon') ||
    [high, low].some(
      (s) =>
        s.removals.length || !expected.every((w) => s.warnings.includes(w)),
    )
  )
    return;
  const a = observe(high),
    b = a && observe(low);
  if (!a || !b) return;
  const axes = compare(a, b);
  if (!axes) return;
  const studio = plan(high, a, geometry);
  const board = studio && plan(low, b, geometry);
  if (!studio || !board) return;
  return { high: a, low: b, studio, board, axes };
}
