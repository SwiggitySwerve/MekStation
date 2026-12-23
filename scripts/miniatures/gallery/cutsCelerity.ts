/**
 * The OC's angled cab wraps around the left shoulder. Its visor paint
 * crosses two shared castings. The rear flange belongs to the central
 * casting, while the two posts below the front plate brace the legs.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { IGunSizing } from '@/components/gameplay/miniatureAssets/weaponSize';

import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import {
  MODULE_STYLES,
  type ModuleStyle,
} from '@/components/gameplay/miniatureAssets/weapons/styles';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryGeometry } from './types';

import { contactPoints, crosses, meshTree } from '../mounts/checks';
import { legContacts } from './cutsLegSeams';
import { envelope } from './repairArm';
import { seatScene } from './seatProjection';
import { makeSeat, patches, seatContact } from './seats';
import {
  CELERITY_OC,
  CELERITY_REFERENCE,
  celerityShoulder,
  type ICelerityShoulder,
} from './spikeClusters';
import { galleryEyes, stripMesh } from './stripMesh';
import { fragmentTree, shellTree } from './stripShellGeometry';
import { createClearanceCheck } from './verifyClearance';
import { createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Seats = readonly ISeatHardpoint[];
type Cuts = readonly ISectionCut[];

function single(cuts: Cuts, id: S) {
  const matches = cuts.filter((c) => c.section === id);
  const [c] = matches;
  if (
    matches.length === 1 &&
    c.group === G.Lower &&
    c.mode === Mode.CLIP_AND_CAP &&
    c.clipBounds &&
    c.bounds
  )
    return { cut: c, bounds: c.bounds };
}

/** Move along the same horizontal line on the shoulder. Check the entire
 * rack, including its heel, at the unmodified scale and mounting depth.
 * Not every table size clears this shoulder. Take the seat that clears the
 * most launchers, the nearest one on a tie, and name the others. */
function flankSeat(
  body: Body,
  geometry: IGalleryGeometry,
  cuts: Cuts,
  { mesh, plate }: ICelerityShoulder,
  seats: Seats,
  level: MountLevel,
  sizing: IGunSizing,
) {
  const left = seats.find((s) => s.id === 'lt-front');
  if (!left || left.section !== S.LEFT_TORSO || left.group !== G.Lower) return;
  const scene = seatScene(body, geometry, cuts);
  if (!scene) return;
  const rest = left.anchor.rest;
  const [x, y, z] = seatContact(left);
  const view = scene.along(rest);
  const choices = Array.from(
    patches(
      view,
      scene,
      left.location,
      [],
      seats.filter((s) => s !== left),
      left,
    ),
  )
    .filter(
      ({ sample, scale }) =>
        sample.section === left.section &&
        scale === rest.scale &&
        sample.at[0] < x &&
        Math.abs(sample.at[1] - y) < 0.001 &&
        Math.abs(sample.at[2] - z) < 0.001,
    )
    .sort((a, b) => b.sample.at[0] - a.sample.at[0]);
  const bracket = shellTree(mesh, plate.id);
  const other = fragmentTree(
    mesh,
    mesh.shells.filter((s) => s !== plate),
  );
  const { inspect } = createClearanceCheck(body, level, sizing);
  const styles = MODULE_STYLES.filter(isLauncherStyle);
  const clears = (seat: ISeatHardpoint, style: ModuleStyle) => {
    const hardware = inspect({ seat, styles: [style] });
    if (hardware.issues.length) return false;
    const rack = meshTree(hardware.mesh);
    if (crosses(rack, other)) return false;
    const contacts = contactPoints(rack, bracket);
    return (['x', 'z'] as const).every((axis) => {
      const values = contacts.map((p) => p[axis]);
      return Math.max(...values) - Math.min(...values) > rest.scale;
    });
  };
  let best: { seat: ISeatHardpoint; blocked: ModuleStyle[] } | undefined;
  for (const seat of [left, ...choices.map((p) => makeSeat(p, left.id))]) {
    // A seat must clear at least one launcher, and beat every nearer one.
    const fewest = best?.blocked.length ?? styles.length;
    const blocked: ModuleStyle[] = [];
    for (const style of styles) {
      if (!clears(seat, style)) blocked.push(style);
      if (blocked.length >= fewest) break;
    }
    if (blocked.length < fewest) best = { seat, blocked };
    if (!blocked.length) break;
  }
  return best;
}

export function fitCelerityCuts(
  asset: IMiniatureAsset,
  body: Body,
  cuts: Cuts,
  geometry: IGalleryGeometry,
  level: MountLevel,
  sizing: IGunSizing,
):
  | { readonly cuts: Cuts; place(seats: Seats, warnings: string[]): Seats }
  | undefined {
  if (
    !geometry.rigid ||
    geometry.configuration !== C.QUAD ||
    asset.id !== CELERITY_OC ||
    asset.designId !== CELERITY_OC ||
    asset.source !== CELERITY_REFERENCE
  )
    return;
  const head = single(cuts, S.HEAD),
    left = single(cuts, S.LEFT_TORSO),
    right = single(cuts, S.RIGHT_TORSO);
  if (
    !head ||
    !left ||
    !right ||
    left.cut.plane.normal[0] !== -1 ||
    right.cut.plane.normal[0] !== 1
  )
    return;
  const shoulder = celerityShoulder(body);
  const { eye } = galleryEyes(body, G.Lower);
  if (!shoulder || !eye.has) return;
  const { mesh, plate } = shoulder;
  const { component, touches } = legContacts(mesh);
  const inside = mesh.shells.filter(
    (s) =>
      s.lo[1] > eye.lo[1] && s.lo[0] > plate.lo[0] && s.hi[0] < plate.hi[0],
  );
  const glass = inside.filter((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  if (glass.length !== 5) return;
  const cab = component(glass[0], inside);
  if (cab.length !== 7 || !glass.every((s) => cab.includes(s))) return;
  const floor = Math.max(left.bounds.lo[2], right.bounds.lo[2]);
  const posts = mesh.shells.filter(
    (s) =>
      s.lo[0] * s.hi[0] > 0 &&
      s.lo[1] > plate.lo[1] &&
      s.hi[1] < plate.hi[1] &&
      s.lo[2] < floor &&
      s.hi[2] > floor &&
      s.triangles.every((t) => mesh.materialByTriangle[t] === M.Weapon),
  );
  if (
    posts.length !== 2 ||
    posts[0].lo[0] * posts[1].lo[0] >= 0 ||
    !posts.every((s) => touches(plate, s))
  )
    return;

  const gap = (eye.hi[2] - eye.lo[2]) / 8;
  const bounds = envelope(cab);
  // The oblique neck clears the cast socket beneath the offset jaw.
  // Allow the visor's two shared supports to be cut by the same plane.
  const neck: ISectionCut = {
    ...head.cut,
    plane: {
      point: [eye.lo[0], eye.lo[1] - gap, eye.lo[2]],
      normal: new Vector3(2.2, 1, 0.25).normalize().toArray(),
    },
    bounds: {
      lo: [bounds.lo[0] - gap, eye.lo[1] - 3 * gap, bounds.lo[2] - 3 * gap],
      hi: [bounds.hi[0] + gap, head.bounds.hi[1], head.bounds.hi[2]],
    },
  };
  const wall =
    Math.min(...posts.flatMap((s) => [Math.abs(s.lo[0]), Math.abs(s.hi[0])])) -
    gap / 2;
  const base = Math.max(...posts.map((s) => s.hi[2])) + gap;
  const updates = new Map<ISectionCut, ISectionCut>([[head.cut, neck]]);
  for (const {
    cut,
    bounds: { lo, hi },
  } of [left, right]) {
    updates.set(cut, {
      ...cut,
      plane: { ...cut.plane, point: [cut.plane.normal[0] * wall, 0, 0] },
      bounds: {
        lo: [lo[0], plate.lo[1] - 2 * gap, base],
        hi: [hi[0], plate.hi[1] + 2 * gap, hi[2]],
      },
    });
  }
  const check = createSectionGeometryCheck(body);
  for (const cut of updates.values()) {
    if (check(cut).length) return;
    const { surfaces } = segmentBodySurfaces(body, [cut.section], [cut]);
    const after = stripMesh(surfaces, G.Lower);
    if (
      !after.shells.length ||
      legContacts(after).component(after.shells[0], after.shells).length !==
        after.shells.length
    )
      return;
  }
  const revised = cuts.map((cut) => updates.get(cut) ?? cut);
  return {
    cuts: revised,
    place(seats, warnings) {
      const fit = flankSeat(
        body,
        geometry,
        revised,
        shoulder,
        seats,
        level,
        sizing,
      );
      if (!fit) {
        warnings.push('shoulder-clearance:lt-front');
        return seats;
      }
      for (const style of fit.blocked)
        warnings.push('shoulder-clearance:lt-front@' + style);
      return seats.map((s) => (s.id === fit.seat.id ? fit.seat : s));
    },
  };
}
