/**
 * A broad integral brim can overhang both launcher bays without touching
 * either shoulder. Keep that complete glass-bearing casting with the head.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import {
  SectionCutMode as Mode,
  type ISectionCut,
  type ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { sidePair } from './collarBounds';
import { selectsExactly } from './cutsShell';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];

/** An isolated grip supplies three whole, bounded arm selectors on one
 * side of the cuff. Its torso guns can all be in one bay. In that case
 * preserve their registered wall instead of inferring a mirrored pair. */
function singleBank(
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  neck: number,
) {
  // A separate gun low on the opposite forearm has no bearing on the
  // torso wall. Keep the neck and all torso checks for the remaining bank.
  const bank = paired.filter(
    (r) =>
      !(
        r.location === L.RIGHT_ARM &&
        r.axis &&
        !r.rear &&
        r.center[2] + r.height / 2 < neck
      ),
  );
  const [first] = bank;
  if (
    bank.length < 2 ||
    (first.location !== L.CENTER_TORSO &&
      first.location !== L.RIGHT_TORSO &&
      first.location !== L.LEFT_TORSO) ||
    bank.some(
      (r) =>
        r.location !== first.location ||
        r.kind !== 'shell' ||
        r.rear ||
        r.center[2] + r.height / 2 >= neck,
    )
  )
    return false;
  const branch = [S.LEFT_HAND, S.LEFT_FOREARM, S.LEFT_UPPER_ARM].map(
    (section) => cuts.find((c) => c.section === section),
  );
  return branch.every(
    (c) =>
      c?.mode === Mode.REMOVE_SHELLS &&
      c.bounds &&
      c.plane.normal[0] === -1 &&
      c.plane.point[0] === branch[0]?.plane.point[0],
  );
}

/** A bounded plane selects a triangle if any corner enters its box.
 * Require all three corners of each overhanging face to clear the box.
 * A second horizontal clip would unnecessarily split the retained face. */
function clearsBrim(
  mesh: IStripMesh,
  helmet: Shell,
  sign: number,
  edge: number,
  ceiling: number,
) {
  const { indices, positions: p } = mesh;
  for (const t of helmet.triangles) {
    let outside = false,
      low = false;
    for (let i = 0; i < 3; i++) {
      const v = 3 * indices[3 * t + i];
      if (sign * p[v] > edge) outside = true;
      if (p[v + 2] <= ceiling) low = true;
    }
    if (outside && low) return false;
  }
  return true;
}

export function registerHelmetBrim(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  configuration: MechConfiguration,
  mesh: IStripMesh,
  paired: readonly IRemoval[],
  head: ISectionCut,
  eye: ISectionCutBounds,
): readonly ISectionCut[] {
  if (!head.bounds || head.plane.normal[2] !== 1) return cuts;
  const { lo, hi } = head.bounds;
  const pair = sidePair(paired);
  const held = !pair;
  if (pair) {
    if (
      pair.some(
        (r) => !r.face?.wells?.length || r.center[2] >= head.plane.point[2],
      ) ||
      paired.some((r) => r.location === L.HEAD || r.location === L.CENTER_TORSO)
    )
      return cuts;
  } else if (!singleBank(cuts, paired, head.plane.point[2])) return cuts;
  const painted = mesh.shells.filter((s) =>
    s.triangles.some((t) => mesh.protectedFaces.has(t)),
  );
  const helmet = painted.find((s) => s.lo[0] < lo[0] && s.hi[0] > hi[0]);
  const width = eye.hi[0] - eye.lo[0];
  if (
    !helmet ||
    (!held && painted.length !== 1) ||
    span(helmet, 0) > 2.5 * width ||
    span(helmet, 1) > (held ? 3.25 : 3) * width ||
    span(helmet, 2) > (held ? 2.25 : 2) * width ||
    !helmet.triangles.some((t) => mesh.materialByTriangle[t] === M.Helmet) ||
    helmet.triangles.some((t) => mesh.materialByTriangle[t] === M.Weapon)
  )
    return cuts;

  const contacts = new ShellContacts(mesh);
  const neighbors = contacts.neighbors(helmet.id).map((id) => mesh.shells[id]);
  // Keep a rear deck mast on its hull. A small inset connector can also
  // meet the hull but must lie inside the helmet and touch nothing else.
  const hull = neighbors.filter(
    (s) => s.lo[0] < helmet.lo[0] && s.hi[0] > helmet.hi[0],
  );
  const inserts = neighbors.filter((s) => s !== hull[0]);
  if (
    hull.length !== 1 ||
    hull[0].hi[2] >= eye.lo[2] ||
    !painted.every((s) => s === helmet || inserts.includes(s)) ||
    !inserts.every(
      (s) =>
        s.lo.every((v, i) => v > helmet.lo[i] && s.hi[i] < helmet.hi[i]) &&
        contacts
          .neighbors(s.id)
          .every((id) => id === helmet.id || (held && id === hull[0].id)) &&
        s.triangles.every(
          (t) =>
            mesh.materialByTriangle[t] === M.Armor ||
            mesh.materialByTriangle[t] === M.Trim ||
            (held && mesh.protectedFaces.has(t)),
        ),
    ) ||
    (held &&
      !mesh.shells.some(
        (s) =>
          s.hi[1] < helmet.lo[1] / 2 &&
          s.hi[2] > helmet.hi[2] &&
          contacts.neighbors(s.id).length === 1 &&
          contacts.neighbors(s.id)[0] === hull[0].id,
      ))
  )
    return cuts;
  const pad = width * 0.002;
  const back = Math.min(0, ...inserts.map((s) => s.lo[1])) - pad;
  const whole: ISectionCut = {
    section: S.HEAD,
    group: head.group,
    mode: Mode.REMOVE_SHELLS,
    plane: { normal: [0, 0, 1], point: [0, 0, lo[2]] },
    bounds: { lo: [lo[0], back, lo[2]], hi },
  };
  const check = createSectionGeometryCheck(body);
  if (
    !selectsExactly(body, mesh, whole, [helmet, ...inserts]) ||
    check(whole).length
  )
    return cuts;

  const result = cuts.map((c) => (c === head ? whole : c));
  for (const [section, sign, rack] of [
    [S.LEFT_TORSO, -1, pair?.[0]],
    [S.RIGHT_TORSO, 1, pair?.[1]],
  ] as const) {
    const sides = result.filter((c) => c.section === section);
    const [side] = sides;
    if (
      sides.length !== 1 ||
      side.group !== head.group ||
      side.mode !== Mode.CLIP_AND_CAP ||
      side.plane.normal[0] !== sign
    )
      return cuts;
    const wall = sign * side.plane.point[0];
    if (!rack && wall > sign * (sign < 0 ? helmet.lo : helmet.hi)[0]) {
      // A roof dish can straddle the lost wall. Its inside tip would
      // hang beside the helmet once its base goes. Select the entire
      // unpainted accessory above the deck, independently of the mast.
      const crossing = mesh.shells.filter(
        (s) =>
          s.lo[2] > head.bounds!.lo[2] &&
          s.hi[2] > eye.hi[2] &&
          s.lo[0] < side.plane.point[0] &&
          s.hi[0] > side.plane.point[0] &&
          sign * (sign < 0 ? s.hi : s.lo)[0] >
            sign * (sign < 0 ? helmet.lo : helmet.hi)[0] &&
          s.triangles.every(
            (t) =>
              mesh.materialByTriangle[t] === M.Armor ||
              mesh.materialByTriangle[t] === M.Trim,
          ) &&
          contacts.neighbors(s.id).includes(hull[0].id),
      );
      if (!crossing.length) continue;
      if (crossing.length !== 1) return cuts;
      const [dish] = crossing;
      const roof: ISectionCut = {
        section,
        group: head.group,
        mode: Mode.REMOVE_SHELLS,
        plane: side.plane,
        bounds: { lo: [dish.lo[0], dish.lo[1], hull[0].hi[2]], hi: dish.hi },
      };
      if (!selectsExactly(body, mesh, roof, crossing) || check(roof).length)
        return cuts;
      result.push(roof);
      if (!closedCascade(body, result, side, configuration)) return cuts;
      continue;
    }
    if (!side.bounds || !side.clipBounds) return cuts;
    const edge = rack ? sign * rack.center[0] - rack.width / 2 - pad : wall;
    const ceiling = hull[0].hi[2] + pad;
    const sideIndex = result.indexOf(side);
    const { lo, hi } = side.bounds;
    // At a decimated edge, allow one tolerance inward if the original
    // wall leaves a seam. Both the single cut and its cascade must seal.
    for (const x of rack ? [edge] : [edge, edge - pad]) {
      if (
        x <= sign * (sign < 0 ? eye.lo : eye.hi)[0] ||
        x > wall ||
        mesh.shells.some(
          (s) =>
            s !== helmet &&
            s.hi[2] > ceiling &&
            sign * (sign < 0 ? s.lo : s.hi)[0] > x,
        ) ||
        !clearsBrim(mesh, helmet, sign, x, ceiling + pad)
      )
        return cuts;
      const lower: ISectionCut = {
        ...side,
        clipBounds: undefined,
        plane: { point: [sign * x, 0, 0], normal: side.plane.normal },
        bounds: { lo, hi: [hi[0], hi[1], ceiling] },
      };
      result[sideIndex] = lower;
      if (
        !check(lower).length &&
        closedCascade(body, result, lower, configuration)
      )
        break;
      result[sideIndex] = side;
    }
    if (result[sideIndex] === side) return cuts;
  }
  return result;
}
