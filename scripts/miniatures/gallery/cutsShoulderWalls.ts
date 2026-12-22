/**
 * Separate forward grilles from the central armor and roof-mounted
 * sleeves from rear aerials without changing the artist's gun openings.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from './types';

import { backs, frontFace } from './stripCandidates';
import { galleryEyes, stripMesh } from './stripMesh';
import { attachedOnlyTo, span } from './stripShellGeometry';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Cuts = readonly ISectionCut[];
const sides = [
  [S.LEFT_TORSO, L.LEFT_TORSO, -1],
  [S.RIGHT_TORSO, L.RIGHT_TORSO, 1],
] as const;

/** Two short sleeve inserts below a separate center plate. The casting
 * behind that plate also carries both grilles. Claim only its front below
 * the neck, so the projection can use the entire grille on either side. */
export function registerGrilleWalls(
  body: Body,
  cuts: Cuts,
  paired: readonly IRemoval[],
  configuration: C,
): Cuts {
  if (
    configuration !== C.BIPED ||
    paired.length !== 2 ||
    ![L.LEFT_ARM, L.RIGHT_ARM].every((location) =>
      paired.some(
        (r) =>
          r.location === location &&
          r.kind === 'shell' &&
          !r.rear &&
          r.axis &&
          r.axis.reach < r.axis.width / 4 &&
          r.axis.frame.forward[2] < 0,
      ),
    )
  )
    return cuts;
  const head = cuts.find((c) => c.section === S.HEAD);
  if (head?.group !== G.Upper || !head.clipBounds || head.plane.normal[2] !== 1)
    return cuts;
  const neck = head.plane.point[2];
  const mesh = stripMesh(body, G.Upper);
  const central = mesh.shells.filter((s) => s.lo[0] < 0 && s.hi[0] > 0);
  const [plate, ...extra] = central.filter(
    (s) => s.lo[1] > 0 && s.hi[2] < neck && span(s, 2) > 2 * span(s, 0),
  );
  if (
    !plate ||
    extra.length ||
    paired.some(
      (r) => r.center[2] + r.height / 2 >= plate.lo[2] + span(plate, 2) / 2,
    )
  )
    return cuts;
  const collar = central.filter(
    (s) =>
      s.lo[2] < neck &&
      s.hi[2] > neck &&
      s.lo[2] < plate.hi[2] &&
      s.lo[2] > plate.lo[2],
  );
  if (collar.length !== 1) return cuts;
  const z = (plate.hi[2] + collar[0].lo[2]) / 2;
  const bounds = groupBounds(body, G.Upper);
  const check = createSectionGeometryCheck(body);
  let result = cuts;
  for (const [section, , sign] of sides) {
    const walls = cuts.filter((c) => c.section === section);
    const wall = walls[0];
    if (
      walls.length !== 1 ||
      wall.group !== G.Upper ||
      wall.mode !== Mode.CLIP_AND_CAP ||
      wall.plane.normal[0] !== sign
    )
      return cuts;
    const inner = Math.max(
      ...[plate, collar[0]].map((s) => (sign < 0 ? -s.lo[0] : s.hi[0])),
    );
    const edge = inner + span(plate, 0) / 32;
    const x = wall.plane.point[0];
    if (sign * x <= 2 * edge) return cuts;
    const grille = frontFace(mesh, undefined, (x + sign * edge) / 2, z, 1);
    if (
      grille.shell === undefined ||
      grille.depth <= plate.lo[1] ||
      frontFace(mesh, undefined, x, z, 1).shell !== grille.shell ||
      !attachedOnlyTo(mesh, plate, [grille.shell])
    )
      return cuts;
    const panel: ISectionCut = {
      ...wall,
      plane: { ...wall.plane, point: [sign * edge, 0, 0] },
      clipBounds: true,
      bounds: {
        lo: [bounds.lo[0], plate.lo[1] / 2, bounds.lo[2]],
        hi: [bounds.hi[0], bounds.hi[1], neck],
      },
    };
    const trial = [...result, panel];
    if (
      check(panel).length ||
      !closedCascade(body, trial, panel, configuration)
    )
      return cuts;
    result = trial;
  }
  return result;
}

/** A roof gun can be welded to its inboard bearing. A vertical cut at
 * the gun's sleeve misses the sloping cover. Follow the line from the
 * rear mast toward the visor and clear every vertex of the aerial. */
export function registerAerialWalls(
  body: Body,
  cuts: Cuts,
  paired: readonly IRemoval[],
): Cuts {
  const roots = paired.filter(
    (r) => r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO,
  );
  if (
    roots.length !== 2 ||
    paired.some(
      (r) =>
        r.rear ||
        r.kind !== 'shell' ||
        !r.axis ||
        r.location === L.CENTER_TORSO ||
        r.location === L.HEAD,
    )
  )
    return cuts;
  const { eye } = galleryEyes(body, G.Upper);
  if (!eye.has) return cuts;
  const mesh = stripMesh(body, G.Upper);
  const masts = mesh.shells.filter(
    (s) =>
      s.hi[1] < 0 &&
      s.lo[2] > eye.hi[2] &&
      span(s, 2) > span(s, 1) &&
      span(s, 2) > 4 * span(s, 0),
  );
  if (masts.length !== 2) return cuts;
  const box = groupBounds(body, G.Upper);
  const foot = Math.min(...masts.map((s) => s.lo[2]));
  const floor = foot - (foot - eye.hi[2]) / 4;
  const check = createSectionGeometryCheck(body);
  let result = cuts;
  for (const [section, location, sign] of sides) {
    const wall = cuts.find(
      (c) => c.section === section && c.mode === Mode.CLIP_AND_CAP,
    );
    const root = roots.find((r) => r.location === location);
    const mast = masts.find((s) => sign * (sign < 0 ? s.hi[0] : s.lo[0]) > 0);
    if (
      !mast ||
      !wall ||
      wall.group !== G.Upper ||
      wall.bounds ||
      wall.plane.normal[0] !== sign ||
      !root ||
      root.center[2] <= eye.hi[2] ||
      root.center[2] >= mast.hi[2]
    )
      return cuts;
    const sleeve = mesh.shells.find((s) => backs(mesh, s, root));
    const outside = sign < 0 ? -mast.lo[0] : mast.hi[0];
    const visor = sign < 0 ? -eye.lo[0] : eye.hi[0];
    if (
      !sleeve ||
      outside <= visor ||
      outside >= (sign < 0 ? -sleeve.hi[0] : sleeve.lo[0]) ||
      sleeve.lo[1] <= mast.hi[1] ||
      span(sleeve, 1) < 2 * span(sleeve, 0)
    )
      return cuts;
    // Keep the lower wall clear of the mast, even if simplification
    // put the cut just inside its outermost vertex.
    const width = span(mast, 0);
    const base: ISectionCut =
      sign * wall.plane.point[0] > outside
        ? wall
        : {
            ...wall,
            plane: {
              ...wall.plane,
              point: [sign * (outside + width / 32), 0, 0],
            },
          };
    // Allow half a mast width of taper in each direction. Project the
    // actual shaft onto that plane to keep its angled tip as well as
    // its foot. A yaw-only wall leaves one corner of the cover standing.
    const yaw = width / (2 * span(mast, 1));
    const pitch = width / (2 * span(mast, 2));
    const scale = 1 / Math.hypot(1, yaw, pitch);
    let edge = -Infinity;
    for (const t of mast.triangles)
      for (let i = 0; i < 3; i++) {
        const p = 3 * mesh.indices[3 * t + i];
        edge = Math.max(
          edge,
          sign * mesh.positions[p] +
            yaw * mesh.positions[p + 1] +
            pitch * mesh.positions[p + 2],
        );
      }
    const roof: ISectionCut = {
      ...wall,
      plane: {
        point: [sign * (edge + width / 128), 0, 0],
        normal: [sign * scale, yaw * scale, pitch * scale],
      },
      clipBounds: true,
      bounds: { lo: [box.lo[0], box.lo[1], floor], hi: box.hi },
    };
    const trial = [...result.map((c) => (c === wall ? base : c)), roof];
    if (
      check(base).length ||
      check(roof).length ||
      !closedCascade(body, trial, roof, C.BIPED)
    )
      return cuts;
    result = trial;
  }
  return result;
}
