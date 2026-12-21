/**
 * Match elevated weapons to the torso sections that support them.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  parseStyle,
  type ModuleStyle,
} from '@/components/gameplay/miniatureAssets/weapons';
import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from './types';

import { lowerForearmGuns } from './podBounds';
import { protectRoofCannon } from './roofCannon';
import { uprightSlices } from './shoulderContacts';
import { registerSingleRack } from './singleRackDamage';
import { backs, type ISlicePiece } from './stripCandidates';
import { galleryEyes, stripMesh } from './stripMesh';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

export function launcherTargets(
  stock: readonly IMiniatureMount[],
): { mount: IMiniatureMount; style: ModuleStyle }[] {
  return stock.flatMap((m) => {
    const style = weaponModuleStyle(m);
    return isLauncherStyle(style) ? [{ mount: m, style }] : [];
  });
}

// Ignore a central spine only if it fits between the two measured banks.
// A third projection or a protected surface makes the assignment ambiguous.
export function towers(
  parts: ISlicePiece[],
  clearance: number,
): [ISlicePiece, ISlicePiece] | undefined {
  const outside = parts.filter(
    (p) => p.lo[0] < -clearance || p.hi[0] > clearance,
  );
  if (outside.length !== 2) return;
  const [left, right] = outside.sort((a, b) => a.lo[0] - b.lo[0]);
  const span = left.hi[0] - left.lo[0];
  const tolerance = span / 20;
  if (
    left.shell !== right.shell ||
    left.hi[0] >= -clearance ||
    right.lo[0] <= clearance ||
    Math.abs(left.lo[0] + right.hi[0]) > tolerance ||
    Math.abs(left.hi[0] + right.lo[0]) > tolerance ||
    Math.abs(left.hi[1] - right.hi[1]) > tolerance ||
    Math.abs(left.hi[2] - right.hi[2]) > tolerance ||
    Math.abs(left.lo[2] - right.lo[2]) > tolerance ||
    outside.some(
      (p) =>
        p.protected || p.crossings < 3 || p.hi[2] - p.lo[2] < p.hi[0] - p.lo[0],
    )
  )
    return;
  return [left, right];
}

export function registerRaisedRacks(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  configuration: MechConfiguration,
  stock: readonly IMiniatureMount[],
): readonly ISectionCut[] {
  const head = cuts.find((c) => c.section === S.HEAD);
  if (!head?.clipBounds || head.group !== G.Upper) return cuts;
  const racks = launcherTargets(stock);
  if (!racks.length && paired.length === 1 && paired[0].axis)
    return protectRoofCannon(body, cuts, paired[0], configuration, stock, head);
  if (
    !racks.length ||
    racks.length > 2 ||
    parseStyle(racks[0].style).variant !== 'lrm' ||
    racks.some(
      ({ mount, style }) =>
        style !== racks[0].style ||
        mount.isRearMounted !== false ||
        (mount.location !== L.LEFT_TORSO && mount.location !== L.RIGHT_TORSO),
    )
  )
    return cuts;
  const count = launcherOpenings(racks[0].style);
  const { location } = racks[0].mount;
  if (!location) return cuts;
  if (racks.length === 1)
    return registerSingleRack(
      body,
      cuts,
      paired,
      configuration,
      head,
      location,
      count,
    );
  const arms = lowerForearmGuns(paired);
  const plates = paired.filter((r) => !arms.includes(r));
  if (
    head.plane.normal[1] !== 1 ||
    racks[1].mount.location === location ||
    (plates.length !== 0 && plates.length !== 2) ||
    plates.some(
      (p) =>
        p.kind !== 'wells' ||
        p.rear ||
        p.openings !== count ||
        p.face?.wells?.length !== count ||
        p.face.projected,
    )
  )
    return cuts;
  const { eye, headGroup } = galleryEyes(body, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return cuts;
  const box = groupBounds(body, G.Upper);
  const roof = box.hi[2],
    height = roof - eye.hi[2];
  if (height <= 0) return cuts;
  const mesh = stripMesh(body, G.Upper);
  const slice = uprightSlices(mesh);
  const clearance = Math.max(-eye.lo[0], eye.hi[0]);
  const pair = towers(slice(roof - 0.4 * height), clearance);
  const high = towers(slice(roof - height / 3), clearance);
  if (!pair || !high) return cuts;
  const hull = mesh.shells[pair[0].shell];
  if (hull.lo[2] >= eye.lo[2] || hull.lo[0] >= 0 || hull.hi[0] <= 0)
    return cuts;
  const floor = eye.hi[2] + height / 5;
  // A slightly off-center pair can have symmetric feet below its raised
  // housings. Use the nearer measured edge for both sides of the spine.
  const inner = Math.min(-pair[0].hi[0], pair[1].lo[0]);
  const result = cuts.slice();
  const check = createSectionGeometryCheck(body);
  for (const [i, sign, id, arm, location] of [
    [0, -1, S.LEFT_TORSO, S.LEFT_UPPER_ARM, L.LEFT_TORSO],
    [1, 1, S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, L.RIGHT_TORSO],
  ] as const) {
    const sides = cuts.filter((c) => c.section === id || c.section === arm);
    const side = sides.find((c) => c.section === id),
      shoulder = sides.find((c) => c.section === arm);
    if (
      sides.length !== 2 ||
      !side ||
      !shoulder ||
      sides.some(
        (c) =>
          c.group !== G.Upper ||
          c.bounds ||
          c.mode !== Mode.CLIP_AND_CAP ||
          c.plane.normal[0] !== sign,
      )
    )
      return cuts;
    const p = pair[i],
      wall = side.plane.point[0],
      width = p.hi[0] - p.lo[0];
    const outer = sign < 0 ? -p.lo[0] : p.hi[0];
    const rear = -p.hi[2] - width / 8,
      front = -p.lo[2] + width / 8;
    if (
      front >= head.plane.point[1] ||
      inner - width / 80 <= clearance ||
      [p, high[i]].some(
        (layer) =>
          layer.shell !== hull.id ||
          layer.ring.lo[0] >= wall ||
          layer.ring.hi[0] <= wall,
      )
    )
      return cuts;
    // If a paired strip exists, both measured roots must sit on the actual
    // shell at the corresponding tower. Never infer a removal from shape.
    const root = plates.find((r) => r.location === location);
    if (
      plates.length &&
      (!root ||
        !backs(mesh, hull, root) ||
        root.center[0] < p.lo[0] ||
        root.center[0] > p.hi[0] ||
        root.center[1] < rear ||
        root.center[1] > front ||
        root.center[2] - root.height / 2 <= floor)
    )
      return cuts;
    // Overlap the old wall slightly. Keep the lower wall and everything
    // ahead of the measured housing (especially the nose) unchanged.
    const edge = wall + (sign * width) / 40;
    const extra: ISectionCut = {
      ...side,
      plane: {
        point: [sign * (inner - width / 80), 0, 0],
        normal: side.plane.normal,
      },
      clipBounds: true,
      bounds: {
        lo: [sign < 0 ? edge : 0, rear, floor],
        hi: [sign < 0 ? 0 : edge, front, roof],
      },
    };
    if (check(extra).length) return cuts;
    result.push(extra);
    // If the arm grazes the casing, stop it below the rack. Decline if
    // this would also spare any outboard geometry unrelated to the tower.
    const armEdge = sign * shoulder.plane.point[0];
    if (
      arms.some(
        (r) =>
          r.location === (sign < 0 ? L.LEFT_ARM : L.RIGHT_ARM) &&
          (sign * r.center[0] - r.width / 2 <= armEdge ||
            r.center[2] + r.height / 2 >= floor),
      )
    )
      return cuts;
    if (armEdge <= outer) {
      if (armEdge < outer - width / 8) return cuts;
      const v = mesh.positions;
      for (let j = 0; j < v.length; j += 3) {
        if (
          v[j + 2] > floor &&
          sign * v[j] > armEdge &&
          (sign * v[j] > outer + width / 40 ||
            v[j + 1] < rear ||
            v[j + 1] > front)
        )
          return cuts;
      }
      const bounded: ISectionCut = {
        ...shoulder,
        clipBounds: true,
        bounds: { lo: box.lo, hi: [box.hi[0], box.hi[1], floor] },
      };
      result[cuts.indexOf(shoulder)] = bounded;
      if (
        check(bounded).length ||
        !closedCascade(body, result, bounded, configuration)
      )
        return cuts;
    }
    if (!closedCascade(body, result, side, configuration)) return cuts;
  }
  return result;
}
