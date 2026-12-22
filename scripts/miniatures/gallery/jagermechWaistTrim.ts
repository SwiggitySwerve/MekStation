/**
 * The JagerMech conversion splits the print through the foot of each shoulder
 * strap. The foot stays in the lower group, so a side torso loss left a flat
 * block standing on the hip. The vertical waist trim cannot take it: that
 * plane also crosses the open soles, so its contour never closes and no cap
 * is built. Cut with a level plane above the hip instead, boxed to the strap
 * between the torso wall and the strap's outer face. The hip disc, the legs
 * and the waist drum lie outside that box. The print merges the strap with
 * the hip housing, so a slot stays where the strap stood.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { closedCascade, createSectionGeometryCheck } from './verifySections';

// Just outboard of the strap, so the box face never lies on the strap's own.
const CLEARANCE = 1 / 16;

interface IPoint {
  readonly outboard: number;
  readonly z: number;
  readonly material: M;
}

/** Lower-body vertices outboard of one torso wall. */
function outboardPoints(
  surfaces: readonly IMiniatureSurface[],
  sign: number,
  edge: number,
): IPoint[] {
  const points: IPoint[] = [];
  for (const s of surfaces) {
    if (s.group !== G.Lower) continue;
    for (let i = 0; i < s.positions.length; i += 3) {
      const outboard = sign * s.positions[i];
      if (outboard > edge)
        points.push({ outboard, z: s.positions[i + 2], material: s.material });
    }
  }
  return points;
}

function floorTrim(
  surfaces: readonly IMiniatureSurface[],
  wall: ISectionCut,
): ISectionCut | undefined {
  const [sign, ny, nz] = wall.plane.normal;
  if (Math.abs(sign) !== 1 || ny !== 0 || nz !== 0) return;
  const { lo, hi } = groupBounds(surfaces, G.Lower);
  const waist = hi[2];
  const x = wall.plane.point[0];
  const points = outboardPoints(surfaces, sign, sign * x);
  // The strap's outer face is where the conversion split capped it.
  let outer = -Infinity;
  for (const p of points)
    if (p.z === waist) outer = Math.max(outer, p.outboard);
  // The strap's armor ends under the same frame band that the waist trim
  // removes on other bodies.
  let armor = -Infinity;
  for (const p of points)
    if (p.material === M.Armor && p.outboard <= outer)
      armor = Math.max(armor, p.z);
  if (!Number.isFinite(armor) || armor >= waist) return;
  // Half a band further down reaches the shoulder of the round hip. At the
  // armor line itself a ledge of the strap still stands above the hip, and
  // the cut runs through its vertices and does not close.
  const floor = armor - (waist - armor) / 2;
  const face = sign * (outer + CLEARANCE);
  return {
    section: wall.section,
    group: G.Lower,
    mode: Mode.CLIP_AND_CAP,
    clipBounds: true,
    plane: { point: [x, 0, floor], normal: [0, 0, 1] },
    bounds: {
      lo: [Math.min(x, face), lo[1] - 1, lo[2] - 1],
      hi: [Math.max(x, face), hi[1] + 1, waist + 1],
    },
  };
}

export function jagermechWaistTrim(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'jagermech-rangefinder') return cuts;
  const sides = [S.LEFT_TORSO, S.RIGHT_TORSO];
  if (cuts.some((c) => c.group === G.Lower && sides.includes(c.section)))
    return cuts;
  const trims: ISectionCut[] = [];
  for (const section of sides) {
    const walls = cuts.filter(
      (c) =>
        c.section === section &&
        c.group === G.Upper &&
        c.mode === Mode.CLIP_AND_CAP,
    );
    const trim = walls.length === 1 ? floorTrim(surfaces, walls[0]) : undefined;
    if (!trim) return cuts;
    trims.push(trim);
  }
  const plan = [...cuts, ...trims];
  const check = createSectionGeometryCheck(surfaces);
  return trims.every(
    (t) => !check(t).length && closedCascade(surfaces, plan, t),
  )
    ? plan
    : cuts;
}
