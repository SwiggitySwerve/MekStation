/**
 * The unlabelled predecessor has two short hexagonal housings with
 * circular blind bores below a raised launcher. Their positions and size
 * are measurable. Neither the weapon classes nor the stock variant are.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import {
  HardpointFacing,
  HEEL_INSET,
  SectionCutMode,
  type ISeatHardpoint,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IPairedPrint, pairPrint } from './pairedPrint';
import type { fitShoulderBrackets } from './shoulderBrackets';
import type { IRemoval } from './types';

import { trimProtrusion } from '../mounts/trim';
import { isTrimError } from '../mounts/trimTypes';
import { barrelFaces, roundRing } from './barrelAxis';
import { fitBarrels, pairedEnvelope } from './barrels';
import { fitChestCenterSeat } from './chestCenterSeat';
import { galleryCutPlan } from './cuts';
import { seatScene, type ISeatScene } from './seatProjection';
import { distance, makeSeat, patches, seatContact } from './seats';
import {
  frontFace,
  removalShortfall,
  sliceHardware,
  supported,
  type ISlicePiece,
} from './stripCandidates';
import {
  galleryBounds,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';

type Input = Parameters<typeof pairPrint>[0];
type Level = IPairedPrint['studio'];
type Brackets = Parameters<typeof fitShoulderBrackets>[0];
const sides = [L.LEFT_TORSO, L.RIGHT_TORSO] as const;
const forward: FrameVec3 = [0, 1, 0];
const up: FrameVec3 = [0, 0, 1];

export interface IChestCollars {
  readonly innerShoulder?: FrameVec3;
  readonly roots: readonly IRemoval[];
  readonly cuts: readonly ISectionCut[];
}

function matchingBank({ identified, geometry, status }: Input, level: Level) {
  const { weapons, issues } = status;
  const { strip, paired } = level;
  if (
    identified ||
    issues ||
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    level.cutPlan ||
    level.socketSource ||
    weapons.length !== 9 ||
    paired.length !== 3 ||
    strip.removals.length !== 3 ||
    strip.warnings.length !== 2 ||
    !paired.some(
      (r) =>
        r.location === L.RIGHT_TORSO &&
        r.kind === 'trim' &&
        !r.rear &&
        r.openings === 6 &&
        r.height > r.width,
    ) ||
    ![L.LEFT_ARM, L.RIGHT_ARM].every(
      (l) =>
        paired.some((r) => r.location === l && !r.rear && r.axis) &&
        weapons.some(
          (w) =>
            w.location === l &&
            w.isRearMounted === false &&
            w.style === 'ppc.s2',
        ),
    )
  )
    return false;
  return sides.every((location) => {
    if (
      !strip.warnings.includes(
        removalShortfall({ location, rear: false }, 0, 3),
      )
    )
      return false;
    const guns = weapons.filter(
      (w) => w.location === location && w.isRearMounted === false,
    );
    return (
      ['laser.s2', 'laser.s1', 'machine-gun.s1'].every((style) =>
        guns.some((g) => g.style === style),
      ) &&
      (location === L.LEFT_TORSO ||
        guns.some((g) => g.style === 'missile.srm.s1.r6'))
    );
  });
}

/** Use the floor and rim independently. The housing's box center is above
 * the bore, and the surface normal on adjacent sloped armor points away. */
function inspect(
  mesh: IStripMesh,
  p: ISlicePiece,
  size: number,
  edits: StripEdits,
) {
  if (p.protected || p.crossings < 12) return;
  const c = supported(mesh, { ...p, kind: 'trim' }, 1, size, true);
  if (!c) return;
  const { width, height, center, hi, lo, shell } = c;
  const points = [...new Set(barrelFaces(mesh, c, 1).flat())];
  const tip = hi[1],
    epsilon = width * 0.0001;
  const hit = frontFace(mesh, undefined, center[0], center[2], 1);
  if (
    hit.shell !== shell ||
    tip - hit.depth < width * 0.75 ||
    tip - hit.depth > width
  )
    return;
  const floor = points.filter((v) => Math.abs(v.y - hit.depth) < epsilon);
  const face = points.filter((v) => Math.abs(v.y - tip) < epsilon);
  const base = roundRing(floor, Math.PI * 0.91);
  if (
    floor.length < 6 ||
    !base ||
    base.radius < width * 0.19 ||
    base.radius > width * 0.23
  )
    return;
  const rim = face.filter((v) => base.distance(v) < base.radius * 1.1);
  const lip = roundRing(rim, Math.PI * 0.91);
  const flat = (z: number) =>
    face.filter((v) => Math.abs(v.z - z) < epsilon).length === 2;
  if (
    !lip ||
    rim.length < 6 ||
    face.length - rim.length !== 6 ||
    !flat(lo[2]) ||
    !flat(hi[2]) ||
    Math.hypot(lip.x - base.x, lip.z - base.z, lip.radius - base.radius) >
      0.003 * width
  )
    return;
  // Leave the short solid part as a backing. Only that part goes with
  // the side torso, never the shared breastplate or the cockpit.
  const back = Math.max(...points.filter((v) => v.y < lo[1]).map((v) => v.y));
  const plane = back + 0.015 * width;
  const y = hit.depth - 0.035 * width;
  if (!(y - plane > 0.2 * width && y - plane < 0.25 * width)) return;
  const pad = 0.01 * width;
  const at: FrameVec3 = [lip.x, y, lip.z];
  const lower: FrameVec3 = [lo[0] - pad, plane - pad, lo[2] - pad];
  const upper: FrameVec3 = [hi[0] + pad, tip + pad, hi[2] + pad];
  let cut;
  try {
    cut = trimProtrusion(mesh, {
      shell,
      plane: { point: at, normal: forward },
      box: { lo: lower, hi: upper },
    });
  } catch (error) {
    if (isTrimError(error)) return;
    throw error;
  }
  const [cap] = cut.caps;
  if (
    cut.caps.length !== 1 ||
    cap.loops !== 1 ||
    cut.pieces.filter((q) => q.removed).length !== 1 ||
    Math.abs(cap.area / (width * height) - 0.67) > 0.02 ||
    distance(cap.centre, at) > width * 0.05 ||
    [...cut.removed, ...cut.clipped].some(
      (t) => mesh.materialByTriangle[t] !== M.Armor,
    ) ||
    !edits.trim(cut)
  )
    return;
  const left = lip.x < 0;
  const root: IRemoval = {
    kind: 'trim',
    rear: false,
    location: left ? L.LEFT_TORSO : L.RIGHT_TORSO,
    center: at,
    width,
    height,
    reach: tip - y,
    removedTriangles: cut.removed.length + cut.clipped.length,
    capTriangles: cut.capTriangles,
  };
  const damage: ISectionCut = {
    section: left ? S.LEFT_TORSO : S.RIGHT_TORSO,
    group: G.Upper,
    mode: SectionCutMode.CLIP_AND_CAP,
    clipBounds: true,
    plane: { point: [lip.x, plane, lip.z], normal: forward },
    bounds: { lo: lower, hi: [upper[0], y + pad, upper[2]] },
  };
  return { root, damage };
}

function capture(level: Level) {
  const body = level.strip.surfaces;
  const mesh = stripMesh(body, G.Upper);
  const { height, floor } = galleryBounds(body);
  // A slice through the solid base has two isolated narrow fronts on
  // opposite sides of the cockpit. The trim depth is measured from each.
  const candidates = sliceHardware(
    mesh,
    height * 0.155,
    1,
    new Uint8Array(mesh.shells.length).fill(1),
  )
    .filter(({ lo, hi }) => {
      const w = hi[0] - lo[0],
        h = hi[2] - lo[2];
      return (
        lo[2] > floor + 0.65 * height &&
        hi[2] < floor + 0.73 * height &&
        Math.max(Math.abs(lo[0]), Math.abs(hi[0])) < 0.14 * height &&
        w > 0.035 * height &&
        w < 0.045 * height &&
        h > 0.75 * w &&
        h < 0.85 * w
      );
    })
    .sort((a, b) => a.lo[0] - b.lo[0]);
  const [a, b] = candidates;
  if (
    candidates.length !== 2 ||
    a.hi[0] >= 0 ||
    b.lo[0] <= 0 ||
    a.shell !== b.shell
  )
    return;
  const edits = new StripEdits(mesh);
  const left = inspect(mesh, a, height, edits),
    right = inspect(mesh, b, height, edits);
  if (!left || !right) return;
  const l = left.root,
    r = right.root;
  if (
    Math.abs(l.center[0] + r.center[0]) > l.width * 0.15 ||
    Math.max(
      Math.abs(l.width - r.width),
      Math.abs(l.height - r.height),
      Math.abs(l.center[1] - r.center[1]),
      Math.abs(l.center[2] - r.center[2]),
      Math.abs(l.reach! - r.reach!),
    ) >
      l.width * 0.01
  )
    return;
  return {
    surfaces: edits.apply(body),
    cuts: [left.damage, right.damage],
    roots: [l, r],
  };
}

/** Keep the original removal count and unresolved warnings. No guessed
 * weapon is allowed into paired stock evidence or the artist piece list. */
export function pairedChestCollars(
  input: Input,
  print: IPairedPrint,
): IPairedPrint {
  const { studio, board } = print;
  if (!matchingBank(input, studio) || !matchingBank(input, board)) return print;
  const high = capture(studio),
    low = capture(board);
  if (!high || !low) return print;
  const roots: IRemoval[] = [];
  for (const [i, root] of high.roots.entries()) {
    const envelope = pairedEnvelope(low.roots[i], root);
    if (
      !envelope ||
      distance(low.roots[i].center, root.center) > 0.01 * root.width
    )
      return print;
    roots.push({ ...root, envelope });
  }
  function apply(
    level: Level,
    result: NonNullable<ReturnType<typeof capture>>,
  ): Level {
    const { strip } = level;
    return {
      ...level,
      socketSource: strip.surfaces,
      cutPlan: galleryCutPlan(strip.surfaces, input.geometry),
      strip: {
        ...strip,
        surfaces: result.surfaces,
        warnings: [
          ...strip.warnings,
          'source-chest-housings: Two measured collars. Weapon placement is provisional.',
        ],
      },
      chestCollars: {
        // The 7CS needs the higher patch between the right collar and the
        // bay. Find that same patch even in a review without the 7CS so
        // the measured points apply to the same seats in every roster.
        innerShoulder:
          input.stockId === 'warhammer-whm-6r'
            ? [6.22, 4.98, 40.64]
            : undefined,
        roots: result.roots.map((r, i) => ({
          ...r,
          center: roots[i].center,
          envelope: roots[i].envelope,
        })),
        cuts: result.cuts,
      },
    };
  }
  return { ...print, studio: apply(studio, high), board: apply(board, low) };
}

/** Match existing shoulder contacts against real armor on the other
 * side. Equal roll and scale do not imply equal backing depth. */
function lateral(
  scene: ISeatScene,
  seats: Brackets['seats'],
  added: readonly ISeatHardpoint[],
  innerShoulder?: FrameVec3,
) {
  const view = scene.view(false);
  const left = seats.filter(
    (s) => s.location === L.LEFT_TORSO && s.facing === HardpointFacing.FRONT,
  );
  const right = seats.filter(
    (s) =>
      s.location === L.RIGHT_TORSO &&
      s.facing === HardpointFacing.FRONT &&
      !s.podFace,
  );
  if (left.length !== 3 || right.length !== 3) return seats;
  const replace = right.slice(1);
  const placed = [...seats.filter((s) => !replace.includes(s)), ...added];
  for (const [i, seat] of replace.entries()) {
    const peer = left[i + 1];
    const [x, y, z] = seatContact(peer);
    const target: FrameVec3 =
      i === 0 && innerShoulder ? innerShoulder : [-x, y, z];
    const scale = peer.anchor.rest.scale;
    const [best] = Array.from(patches(view, scene, L.RIGHT_TORSO, [], placed))
      .filter(
        (p) =>
          p.sample.section === seat.section &&
          p.sample.group === seat.group &&
          p.sample.incidence >= 0.8 &&
          p.scale >= scale - 1e-6 &&
          distance(p.sample.at, target) < scale / 4,
      )
      .sort(
        (a, b) => distance(a.sample.at, target) - distance(b.sample.at, target),
      );
    if (!best) return seats;
    placed.push(makeSeat({ ...best, scale }, seat.id));
  }
  return seats.map((s) => placed.find((p) => p.id === s.id)!);
}

export function fitChestCollars(
  input: Brackets,
  collars: IChestCollars | undefined,
): readonly ISeatHardpoint[] {
  const { seats } = input;
  if (!collars) return seats;
  const scene = seatScene(input.surfaces, input.geometry, input.cuts);
  if (!scene) return seats;
  const view = scene.view(false);
  const added: ISeatHardpoint[] = [];
  for (const [i, root] of collars.roots.entries()) {
    const bank = seats.filter(
      (s) => s.location === root.location && s.facing === HardpointFacing.FRONT,
    );
    const template = bank.find((s) => !s.podFace && !s.barrelFit);
    if (!template) return seats;
    const point = view.visible
      .get(root.location)
      ?.find(
        (p) =>
          p.group === template.group &&
          p.section === template.section &&
          p.incidence > 0.99 &&
          distance(p.at, root.center) < 0.15 * root.width &&
          Math.abs(p.at[1] - root.center[1]) < 0.001 * root.width,
      );
    if (!point) return seats;
    const backing = root.center[1] - collars.cuts[i].plane.point[1];
    const scale = Math.min(
      template.anchor.rest.scale,
      (0.9 * backing) / HEEL_INSET,
    );
    const seat = makeSeat(
      { sample: point, scale, forward, up, score: 0 },
      bank[0].id + '-' + (bank.length + 1),
    );
    added.push(...fitBarrels([root], [seat]));
  }
  return [
    ...fitChestCenterSeat(
      input,
      lateral(scene, seats, added, collars.innerShoulder),
    ),
    ...added,
  ];
}
