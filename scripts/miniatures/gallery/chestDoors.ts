/**
 * A pair of closed, sloping doors flanks the center armor. Fit the
 * removable racks over those doors and retain the original castings.
 * Blank covers provide no evidence of an original tube count or removal.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  HardpointFacing,
  SectionCutMode,
  type ISeatHardpoint,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { fitBlankShoulders } from './blankShoulders';
import type { fitShoulderBrackets } from './shoulderBrackets';
import type { IWellGraph } from './stripWellsPatch';

import { fitBlankPanel } from './blankPanel';
import { panelTopology } from './chestWells';
import { launcherTargets } from './raisedRacks';
import { distance, makeSeat, seatContact } from './seats';
import { frontFace } from './stripCandidates';
import { galleryBounds, stripMesh } from './stripMesh';
import { LIP_TOLERANCE, plates, wellGraph } from './stripWells';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Input = Omit<Parameters<typeof fitShoulderBrackets>[0], 'seats'>;
const flanks = [
  [-1, L.LEFT_TORSO, S.LEFT_TORSO, L.LEFT_ARM],
  [1, L.RIGHT_TORSO, S.RIGHT_TORSO, L.RIGHT_ARM],
] as const;

interface IDoor {
  readonly at: FrameVec3;
  readonly forward: FrameVec3;
  readonly up: FrameVec3;
  readonly width: number;
  readonly height: number;
  readonly backing: number;
  readonly rear: number;
  readonly latch: readonly Vector3[];
}

/** Use the latch plane to measure the slope. The four door corners
 * must span the same width and stand equally far behind the latch. */
function measureDoor(
  graph: IWellGraph,
  planes: ReturnType<typeof plates>,
  front: number,
  sign: number,
): IDoor | undefined {
  const { mesh, points } = graph;
  const { corners } = panelTopology(graph);
  const matches = planes.flatMap(({ normal, faces }) => {
    if (Math.abs(normal.x) > 0.001 || normal.y < 0.95 || normal.z < 0.1)
      return [];
    const group = faces
      .flatMap(corners)
      .map((i) => points[i])
      .filter((v) => v.x * sign > 0);
    const bounds = new Box3().setFromPoints(group);
    if (front - bounds.max.y > 0.001) return [];
    return [{ bounds, normal }];
  });
  if (matches.length !== 1) return;
  const [{ bounds, normal }] = matches;
  const span = bounds.max.x - bounds.min.x;
  const center = bounds.getCenter(new Vector3());
  if (span <= 0 || bounds.max.z - bounds.min.z > span * 0.5) return;
  center.y = frontFace(mesh, undefined, center.x, center.z, 1).depth;
  if (!Number.isFinite(center.y) || center.y < bounds.min.y || center.y > front)
    return;
  const up = new Vector3(0, -normal.z, normal.y).normalize();
  const forward = new Vector3(0, up.z, -up.y);
  const near = points.filter(
    (p) =>
      Math.abs(p.x - center.x) < span * 1.25 &&
      forward.dot(center) - forward.dot(p) < span * 0.45,
  );
  if (!near.length) return;
  const depths = near.map((p) => p.dot(up));
  const low = Math.min(...depths),
    high = Math.max(...depths);
  const rows = [low, high].map((z) =>
    new Box3().setFromPoints(
      near.filter((p) => Math.abs(p.dot(up) - z) < span * 0.001),
    ),
  );
  const [bottom, top] = rows;
  const width = bottom.max.x - bottom.min.x;
  const height = high - low;
  const backing = forward.dot(center) - forward.dot(top.max);
  if (
    width < span * 1.5 ||
    width > span * 1.8 ||
    height < width * 2 ||
    height > width * 2.7 ||
    Math.abs(top.min.x - bottom.min.x) > width * 0.01 ||
    Math.abs(top.max.x - bottom.max.x) > width * 0.01 ||
    rows.some((b) => b.max.y - b.min.y > width * 0.005) ||
    Math.abs(forward.dot(bottom.min) - forward.dot(top.max)) > width * 0.01 ||
    Math.abs(center.x - (bottom.max.x + bottom.min.x) / 2) > width * 0.01 ||
    Math.abs(center.dot(up) - (high + low) / 2) > width * 0.01 ||
    backing < width * 0.2 ||
    backing > width * 0.35
  )
    return;
  return {
    at: center.toArray(),
    forward: forward.toArray(),
    up: up.toArray(),
    width,
    height,
    backing,
    rear: top.min.y - width / 2,
    latch: near.filter((p) => p.x >= bounds.min.x && p.x <= bounds.max.x),
  };
}

export function fitChestDoors({
  surfaces,
  geometry,
  cuts,
  paired,
  stock,
  reference,
}: Input): ReturnType<typeof fitBlankShoulders> {
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    paired.length !== 4 ||
    stock.filter((m) => weaponModuleStyle(m)).length !== 6
  )
    return;
  const requests = launcherTargets(stock);
  for (const [, location, , arm] of flanks) {
    if (
      !requests.some(
        (m) =>
          m.mount.location === location &&
          m.mount.isRearMounted === false &&
          m.style === 'missile.lrm.s2.r10',
      ) ||
      !paired.some(
        (r) => r.location === arm && r.face?.wells?.length === 2 && !r.rear,
      ) ||
      !paired.some((r) => r.location === arm && r.axis && !r.rear)
    )
      return;
  }
  const { upper, height } = galleryBounds(surfaces);
  const graph = wellGraph(stripMesh(surfaces, G.Upper));
  const panels = plates(graph, 1, height);
  const check = createSectionGeometryCheck(surfaces);
  const adjusted = cuts.slice();
  const banks: ISeatHardpoint[] = [];
  for (const [sign, location, section] of flanks) {
    const door = measureDoor(graph, panels, upper.hi[1], sign);
    if (!door) return;
    const { at, width, height: rise, backing, rear } = door;
    const front = (s: ISeatHardpoint) =>
      s.location === location && s.facing === HardpointFacing.FRONT;
    const prior = reference?.find(front);
    if (
      reference &&
      (!prior?.podFace ||
        distance(seatContact(prior), at) > width * 0.04 ||
        distance(prior.anchor.rest.forward, door.forward) > 0.002 ||
        Math.abs(prior.podFace.width * prior.anchor.rest.scale - width) >
          width * 0.01 ||
        Math.abs(prior.podFace.height * prior.anchor.rest.scale - rise) >
          width * 0.01)
    )
      return;
    const { forward, up } = prior?.anchor.rest ?? door;
    const seat = makeSeat({
      sample: { location, section, group: G.Upper, at, pixel: 0, incidence: 1 },
      score: 0,
      scale: width / 4,
      forward,
      up,
    });
    // The board's unbeveled tube walls run deeper than the dark floors.
    // Keep the same relief above the highest latch corner along the shared
    // firing axis. The heel stays buried at the original door contact.
    const axis = new Vector3(...forward);
    const peak = prior
      ? Math.max(...door.latch.map((p) => p.dot(axis))) -
        new Vector3(...at).dot(axis)
      : 0;
    const relief = width / 6 + (peak > width * LIP_TOLERANCE ? peak : 0);
    const bank = fitBlankPanel(seat, width, rise, relief, backing);
    banks.push({
      ...bank,
      emptyCover: { ...bank.emptyCover!, retainDoor: true },
    });
    // Leave the original side wall and visor alone. Remove only the
    // protruding door with that torso, independently of its arm cut.
    const x = at[0];
    const cut: ISectionCut = {
      section,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [0, rear, 0], normal: [0, 1, 0] },
      clipBounds: true,
      bounds: {
        lo: [x - width * 0.75, upper.lo[1], upper.lo[2]],
        hi: [x + width * 0.75, upper.hi[1], upper.hi[2]],
      },
    };
    adjusted.push(cut);
    if (
      check(cut).length ||
      !closedCascade(surfaces, adjusted, cut, geometry.configuration)
    )
      return;
  }
  if (
    Math.abs(seatContact(banks[0])[0] + seatContact(banks[1])[0]) >
    height * 0.001
  )
    return;
  return {
    cuts: adjusted,
    place: (seats) => seats.map((s) => banks.find((b) => b.id === s.id) ?? s),
  };
}
