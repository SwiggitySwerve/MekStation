/**
 * A lowered forearm can end in a closed, round insert next to a fist.
 * Measure its rail and use the inset as a preview without claiming a cut.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { MODULE_STYLES } from '@/components/gameplay/miniatureAssets/weapons/styles';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  applyFrame,
  IDENTITY_FRAME,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  HEEL_INSET,
  SectionCutMode as Mode,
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

import type { fitBlankShoulders } from './blankShoulders';
import type { fitShoulderBrackets } from './shoulderBrackets';

import { barrelFaces, boreProbe, roundRing, type Face } from './barrelAxis';
import { selectsExactly } from './cutsShell';
import { envelope, supportedHand } from './repairArm';
import { seatContact } from './seats';
import { stripMesh, type IStripMesh } from './stripMesh';
import { span } from './stripShellGeometry';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Input = Omit<Parameters<typeof fitShoulderBrackets>[0], 'seats'>;
type Shell = IStripMesh['shells'][number];

/** A long rail has several parallel edges. A diagonal across one large
 * triangle is not a reliable axis, especially on the simplified mesh. */
function direction(faces: readonly Face[], length: number) {
  const votes: Vector3[][] = [];
  for (const f of faces)
    for (let i = 0; i < 3; i++) {
      const edge = f[i].clone().sub(f[(i + 1) % 3]);
      if (edge.z > -0.6 * length) continue;
      edge.normalize();
      const group = votes.find((g) => g[0].distanceTo(edge) < 0.0005);
      if (group) group.push(edge);
      else votes.push([edge]);
    }
  votes.sort((a, b) => b.length - a.length);
  const [best, next] = votes;
  if (!best || best.length < 3 || next?.length === best.length) return;
  return best.reduce((total, v) => total.add(v), new Vector3()).normalize();
}

function inset(mesh: IStripMesh, rail: Shell, ball: Shell, sign: number) {
  const faces = barrelFaces(mesh, { kind: 'shell', shell: rail.id }, 1);
  const glass = barrelFaces(mesh, { kind: 'shell', shell: ball.id }, 1);
  if (!glass.length) return;
  const forward = direction(faces, span(rail, 2));
  if (!forward || forward.z > -0.85 || forward.y <= 0 || forward.x * sign <= 0)
    return;
  const right = new Vector3(1, 0, 0).projectOnPlane(forward).normalize();
  const up = right.clone().cross(forward);
  const middle = new Box3()
    .setFromPoints(glass.flat())
    .getCenter(new Vector3());
  const size = Math.max(span(ball, 0), span(ball, 1), span(ball, 2));
  const vertices = [...new Set(faces.flat())].map(
    (p) => new Vector3(p.dot(right), p.dot(forward), p.dot(up)),
  );
  const front = Math.max(...vertices.map((p) => p.y));
  const dx = middle.dot(right),
    dz = middle.dot(up);
  const rim = vertices.filter(
    (p) =>
      front - p.y < size * 0.001 && Math.hypot(p.x - dx, p.z - dz) < size / 2,
  );
  const ring = roundRing(rim, Math.PI / 2);
  if (
    !ring ||
    rim.length < 6 ||
    ring.radius < size * 0.4 ||
    Math.hypot(ring.x - dx, ring.z - dz) > size * 0.05
  )
    return;
  const center = forward
    .clone()
    .multiplyScalar(front)
    .addScaledVector(right, ring.x)
    .addScaledVector(up, ring.z);
  const width = 2 * ring.radius;
  const axis = { forward, right, up, width, height: width };
  const probe = boreProbe(glass, axis, center);
  const depth = probe(0, 0);
  if (
    !(Math.abs(depth) < width * 0.07) ||
    boreProbe(faces, axis, center)(0, 0) < width ||
    [
      [0, 0.25],
      [0, -0.25],
      [0.25, 0],
      [-0.25, 0],
    ].some(
      ([u, v]) =>
        !(probe(u, v) > depth + 0.025 * width && probe(u, v) < width * 0.3),
    )
  )
    return;
  return {
    origin: center.addScaledVector(forward, -depth).toArray(),
    forward: forward.toArray(),
    up: up.toArray(),
    radius: ring.radius,
  };
}

/** Single launcher modules use the rest scale directly. Bound their full
 * transverse silhouette by the same circle as the smaller laser insert. */
function launcherRadius(seat: ISeatHardpoint, level: MountLevel) {
  const local = { ...seat, anchor: { ...seat.anchor, rest: IDENTITY_FRAME } };
  let radius = 0;
  for (const style of MODULE_STYLES.filter(isLauncherStyle)) {
    for (const { positions: p } of seatHardware(local, [style], level)
      .weapons[0])
      for (let i = 0; i < p.length; i += 3)
        radius = Math.max(radius, Math.hypot(p[i], p[i + 2]));
  }
  return radius;
}

export function fitArmRail(
  { surfaces, geometry, cuts, paired, stock, reference }: Input,
  level: MountLevel,
): ReturnType<typeof fitBlankShoulders> {
  const [root] = paired;
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    paired.length !== 1 ||
    !root.axis ||
    root.rear ||
    root.kind !== 'shell' ||
    (root.location !== L.RIGHT_TORSO && root.location !== L.LEFT_TORSO)
  )
    return;
  const right = root.location === L.RIGHT_TORSO,
    sign = right ? 1 : -1;
  const location = right ? L.RIGHT_ARM : L.LEFT_ARM;
  const gun = stock.filter(
    (m) => m.location === location && weaponModuleStyle(m),
  );
  if (
    gun.length !== 1 ||
    gun[0].isRearMounted !== false ||
    parseStyle(weaponModuleStyle(gun[0])!).family !== 'laser'
  )
    return;
  const one = (id: S) =>
    cuts.find((c) => c.section === id && c.group === G.Upper);
  const hand = one(right ? S.RIGHT_HAND : S.LEFT_HAND),
    elbow = one(right ? S.RIGHT_FOREARM : S.LEFT_FOREARM);
  const shoulder = one(right ? S.RIGHT_UPPER_ARM : S.LEFT_UPPER_ARM);
  if (
    !hand ||
    !elbow ||
    !shoulder?.bounds ||
    shoulder.mode !== Mode.REMOVE_SHELLS ||
    hand.plane.normal[2] !== -1 ||
    elbow.plane.normal[2] !== -1
  )
    return;
  const mesh = stripMesh(surfaces, G.Upper);
  const b = shoulder.bounds;
  const limb = mesh.shells.filter((s) =>
    s.lo.every((v, i) => v >= b.lo[i] && s.hi[i] <= b.hi[i]),
  );
  if (!selectsExactly(surfaces, mesh, shoulder, limb)) return;
  const below = (s: Shell, cut: ISectionCut) =>
    (s.lo[2] + s.hi[2]) / 2 < cut.plane.point[2];
  const distal = limb.filter((s) => below(s, elbow));
  const fist = distal.filter((s) => below(s, hand)),
    wrist = distal.filter((s) => !fist.includes(s));
  const rails = wrist.filter(
    (s) =>
      span(s, 2) > 1.7 * Math.max(span(s, 0), span(s, 1)) &&
      s.triangles.some((t) => mesh.materialByTriangle[t] === M.Weapon),
  );
  if (rails.length !== 1) return;
  const [rail] = rails;
  const balls = wrist.filter(
    (s) =>
      [0, 1, 2].every((i) => span(s, i) < span(rail, 2) / 3) &&
      s.triangles.every((t) => mesh.materialByTriangle[t] === M.Armor) &&
      (sign > 0 ? s.lo[0] > rail.lo[0] : s.hi[0] < rail.hi[0]),
  );
  if (balls.length !== 1 || !supportedHand(mesh, fist, wrist, surfaces, 0))
    return;
  const lens = inset(mesh, rail, balls[0], sign);
  if (!lens || lens.radius * 2 >= root.axis.width) return;
  const primary = reference?.find(
    (s) => s.location === location && s.facing === HardpointFacing.FRONT,
  );
  if (
    reference &&
    (!primary?.barrelFit?.estimated ||
      Math.hypot(...seatContact(primary).map((c, i) => c - lens.origin[i])) >
        lens.radius * 0.2 ||
      Math.hypot(
        ...primary.anchor.rest.forward.map((v, i) => v - lens.forward[i]),
      ) > 0.01 ||
      Math.abs(
        primary.barrelFit.width * primary.anchor.rest.scale -
          lens.radius * Math.SQRT2,
      ) >
        lens.radius * 0.05)
  )
    return;
  // Preserve the wrist pivot. The old vertical crop cut through fingers
  // and left a strip of palm attached after forearm loss.
  const result = cuts.slice();
  const check = createSectionGeometryCheck(surfaces);
  for (const [prior, parts] of [
    [hand, fist],
    [elbow, distal],
  ] as const) {
    const cut: ISectionCut = {
      section: prior.section,
      group: G.Upper,
      mode: Mode.REMOVE_SHELLS,
      bounds: envelope(parts),
      plane: prior.plane,
    };
    if (!selectsExactly(surfaces, mesh, cut, parts) || check(cut).length)
      return;
    result[result.indexOf(prior)] = cut;
  }
  if (!closedCascade(surfaces, result, shoulder, geometry.configuration))
    return;
  return {
    cuts: result,
    place: (seats) =>
      seats.map((seat) => {
        if (
          seat.location !== location ||
          seat.section !== elbow.section ||
          seat.facing !== HardpointFacing.FRONT ||
          seat.barrelFit ||
          seat.podFace ||
          seat.weaponLayouts ||
          seat.saddle ||
          seat.emptyCover
        )
          return seat;
        const scale =
          primary?.anchor.rest.scale ??
          Math.min(
            seat.anchor.rest.scale,
            lens.radius / launcherRadius(seat, level),
          );
        const frame: IFrame = {
          origin: lens.origin,
          forward: primary?.anchor.rest.forward ?? lens.forward,
          up: primary?.anchor.rest.up ?? lens.up,
          scale,
        };
        const rest = {
          ...frame,
          origin: applyFrame(frame, [0, -HEEL_INSET, 0]),
        };
        // Inscribe the square plug in the opening. The printed lens supplies
        // a width and facing but no exposed barrel length, so use one plug width.
        const size = (lens.radius * Math.SQRT2) / scale;
        return {
          ...seat,
          anchor: { ...seat.anchor, rest },
          barrelFit: {
            estimated: true,
            width: size,
            height: size,
            front: HEEL_INSET + size,
          },
        };
      }),
  };
}
