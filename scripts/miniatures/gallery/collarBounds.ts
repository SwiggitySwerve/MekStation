/**
 * Wide arms can push an estimated flank beyond a printed torso gun.
 * Register the flanks to paired collars while preserving the cockpit.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  HardpointFacing,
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
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from './types';

import { bracedRackPlate } from './bracedRack';
import { tripodNose } from './cutsTripodRacks';
import { diagonalChestPlate } from './diagonalTorsoLenses';
import { registerRigidRack } from './rigidRack';
import { seatContact } from './seats';
import {
  registerRaisedPod,
  stackedChestPlate,
  underNeckPlate,
  underNoseBattery,
} from './shoulderContacts';
import { sleeveWall } from './sleeveWall';
import { backs, frontFace } from './stripCandidates';
import { underVisor } from './stripChin';
import { galleryEyes, stripMesh } from './stripMesh';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

export function sidePair(
  paired: readonly IRemoval[],
): [IRemoval, IRemoval] | undefined {
  const pair = [L.LEFT_TORSO, L.RIGHT_TORSO].map((loc) =>
    paired.filter((r) => r.location === loc && !r.rear),
  );
  if (pair.some((roots) => roots.length !== 1)) return;
  const [a, b] = pair.map((roots) => roots[0]);
  if (
    a.openings === b.openings &&
    a.center[0] < -a.width &&
    b.center[0] > b.width &&
    Math.abs(a.center[2] - b.center[2]) <= Math.max(a.height, b.height)
  )
    return [a, b];
}

/** A low cockpit can carry a gun beneath the estimated nose box. Extend
 * just the floor to its paired collar if only the glass-bearing shell
 * enters the added volume. Preserve the neck plane and all other cuts. */
function registerChin(
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  head: ISectionCut,
  paired: readonly IRemoval[],
): readonly ISectionCut[] {
  const { bounds, plane } = head;
  if (
    !bounds ||
    !head.clipBounds ||
    plane.normal[1] !== 1 ||
    head.mode !== SectionCutMode.CLIP_AND_CAP
  )
    return cuts;
  const roots = paired.filter((r) => r.location === L.HEAD);
  const [root] = roots;
  if (
    roots.length !== 1 ||
    root.rear ||
    !root.axis ||
    root.kind !== 'shell' ||
    paired.some((r) => r.location === L.CENTER_TORSO && !r.rear)
  )
    return cuts;
  const { lo, hi } = bounds;
  const [x, y, z] = root.center;
  const bottom = z - root.height / 2;
  if (
    z >= lo[2] ||
    y <= plane.point[1] ||
    y > hi[1] ||
    x - root.width / 2 < lo[0] ||
    x + root.width / 2 > hi[0]
  )
    return cuts;
  const { eye } = galleryEyes(surfaces, head.group);
  const body = groupBounds(surfaces, head.group);
  if (
    !underVisor(
      eye,
      body.hi[2] - body.lo[2],
      x - root.width / 2,
      x + root.width / 2,
      z,
    )
  )
    return cuts;
  const mesh = stripMesh(surfaces, head.group);
  const crossing = mesh.shells.filter(
    (s) =>
      s.lo[0] < hi[0] &&
      s.hi[0] > lo[0] &&
      s.lo[1] < hi[1] &&
      s.hi[1] > plane.point[1] &&
      s.lo[2] < lo[2] &&
      s.hi[2] > bottom,
  );
  if (
    crossing.length !== 1 ||
    !crossing[0].triangles.some((t) => mesh.materialByTriangle[t] === M.Eye) ||
    !backs(mesh, crossing[0], root)
  )
    return cuts;
  const adjusted: ISectionCut = {
    ...head,
    bounds: { lo: [lo[0], lo[1], bottom], hi },
  };
  if (createSectionGeometryCheck(surfaces)(adjusted).length) return cuts;
  return cuts.map((c) => (c === head ? adjusted : c));
}

/** A board seam can move just past a bare plug. Restore ownership only
 * if this mesh independently shows a plate at the same contact point. */
function sharedFlank(
  surfaces: readonly IMiniatureSurface[],
  cut: ISectionCut,
  reference: readonly ISeatHardpoint[],
  keep: number,
  sign: number,
): ISectionCut | undefined {
  if (cut.bounds || cut.plane.normal[0] !== sign) return;
  const fronts = reference.filter(
    (s) => s.section === cut.section && s.facing === HardpointFacing.FRONT,
  );
  const [prior] = fronts;
  if (
    fronts.length !== 1 ||
    prior.group !== cut.group ||
    prior.anchor.rest.forward[1] !== 1 ||
    prior.podFace ||
    prior.emptyCover ||
    prior.barrelFit ||
    prior.saddle
  )
    return;
  const [x, y, z] = seatContact(prior);
  const { scale } = prior.anchor.rest;
  const start = sign * cut.plane.point[0];
  const edge = sign * x - scale / 4;
  // Stay within the original plug and leave room for center seats.
  if (
    sign * x > start ||
    start - edge > scale ||
    edge < Math.max(keep, 0.8 * start) ||
    reference.some(
      (s) =>
        s.location === L.CENTER_TORSO &&
        sign * seatContact(s)[0] + s.anchor.rest.scale / 2 >= edge,
    )
  )
    return;
  const mesh = stripMesh(surfaces, cut.group);
  const hit = frontFace(mesh, undefined, x, z, 1);
  if (
    hit.triangle === undefined ||
    mesh.protectedFaces.has(hit.triangle) ||
    Math.abs(hit.depth - y) > scale / 4
  )
    return;
  return { ...cut, plane: { ...cut.plane, point: [sign * edge, 0, 0] } };
}

export function registerTorsoCollars(
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  configuration?: MechConfiguration,
  reference: readonly ISeatHardpoint[] = [],
): readonly ISectionCut[] {
  const head = cuts.find((c) => c.section === S.HEAD);
  if (head?.group === G.Lower)
    return registerRigidRack(
      surfaces,
      registerChin(surfaces, cuts, head, paired),
      paired,
      configuration,
    );
  if (!head || !head.bounds || !head.clipBounds) return cuts;
  const nose = head.plane.normal[1] === 1;
  if (!nose && head.plane.normal[2] !== 1) return cuts;
  const sides = sidePair(paired);
  const pivot =
    !nose && sides ? sleeveWall(surfaces, sides, head.bounds.lo[2]) : undefined;
  const pair =
    sides &&
    Math.abs(sides[0].center[1] - sides[1].center[1]) <=
      Math.max(sides[0].width, sides[1].width)
      ? sides
      : undefined;
  const behind = nose && pair?.every((r) => r.center[1] < head.plane.point[1]);
  const group = groupBounds(surfaces, G.Upper);
  const core = (group.hi[0] - group.lo[0]) * 0.06;
  const { eye } = galleryEyes(surfaces, G.Upper);
  const elevated =
    !nose &&
    eye.has &&
    pair?.every(
      (r) => (r.axis || r.envelope) && r.center[2] - r.height / 2 > eye.hi[2],
    );
  const check = createSectionGeometryCheck(surfaces);
  const registered = cuts.slice();
  const headIndex = cuts.indexOf(head);
  if (configuration === MechConfiguration.TRIPOD) {
    const candidate = tripodNose(head, paired, eye);
    if (candidate && !check(candidate).length)
      registered[headIndex] = candidate;
  }
  for (const [section, sign, location] of [
    [S.LEFT_TORSO, -1, L.LEFT_TORSO],
    [S.RIGHT_TORSO, 1, L.RIGHT_TORSO],
  ] as const) {
    const index = cuts.findIndex((c) => c.section === section);
    const cut = cuts[index];
    if (
      !cut ||
      cut.group !== head.group ||
      cut.mode !== SectionCutMode.CLIP_AND_CAP
    )
      continue;
    const roots = paired.filter((r) => r.location === location && !r.rear);
    const closed = (candidate: ISectionCut) =>
      !check(candidate).length &&
      closedCascade(
        surfaces,
        registered.map((c, i) => (i === index ? candidate : c)),
        candidate,
        configuration,
      );
    // Allow a cut behind a projecting nose only if every mounting patch
    // on this side sits behind the neck. Otherwise keep the head's width.
    const neck = registered[headIndex].bounds!;
    const headEdge = behind ? 0 : sign * (sign < 0 ? neck.lo : neck.hi)[0];
    const center = Math.max(
      core,
      ...paired
        .filter((r) => r.location === L.CENTER_TORSO)
        .map((r) => sign * r.center[0] + r.width / 2),
    );
    const keep = Math.max(center, headEdge);
    if (!roots.length) {
      if (!paired.some((r) => r.location === location)) {
        const candidate = sharedFlank(surfaces, cut, reference, keep, sign);
        if (candidate && closed(candidate)) registered[index] = candidate;
      }
      continue;
    }
    // Preserve the central armor and a bearing at least half a radius
    // wide on the flank. A collar that spans the center stays unresolved.
    const outer = Math.min(
      ...roots.map((r) => sign * r.center[0] - r.width / 4),
    );
    const inner = Math.min(
      ...roots.map((r) => sign * r.center[0] - r.width / 2),
    );
    const wall = Math.max(keep, inner);
    const addPlate = (plate: ISectionCut | undefined) => {
      if (
        !plate ||
        check(plate).length ||
        !closedCascade(surfaces, [...registered, plate], cut, configuration)
      )
        return false;
      registered.push(plate);
      return true;
    };
    if (center > outer) {
      if (configuration === MechConfiguration.BIPED && inner >= core)
        addPlate(stackedChestPlate(surfaces, head, cut, paired, inner));
      continue;
    }
    if (wall >= sign * cut.plane.point[0]) continue;
    if (
      !nose &&
      configuration === MechConfiguration.BIPED &&
      inner >= center &&
      outer < headEdge &&
      addPlate(diagonalChestPlate(surfaces, head, cut, roots, inner))
    )
      continue;
    if (
      nose &&
      configuration === MechConfiguration.BIPED &&
      inner >= center &&
      outer < headEdge &&
      underNoseBattery(head, cut, roots, inner).some(addPlate)
    )
      continue;
    const plateEdge = roots.every((r) => r.besideRack)
      ? inner - roots[0].width / 8
      : inner;
    if (
      pair &&
      plateEdge >= center &&
      outer < headEdge &&
      addPlate(underNeckPlate(head, cut, pair, plateEdge))
    )
      continue;
    const width = Math.min(...roots.map((r) => r.width));
    const { lo, hi } = cut.bounds ?? group;
    const front = behind ? Math.min(hi[1], head.plane.point[1]) : hi[1];
    const edges = [0, 0.125, -0.125, 0.25, -0.25].map(
      (delta) => wall + delta * width,
    );
    if (pivot !== undefined && pivot >= keep) edges.unshift(pivot);
    // A four-gun diamond can leave less than one receiver radius between
    // the neck and the innermost plug. Sample inside that gap when the
    // standard steps land on open seams in the chest.
    if (outer > wall && roots.filter((r) => r.sleeveWells === 4).length === 4)
      for (const f of [0.25, 0.5, 0.75]) edges.push(wall + (outer - wall) * f);
    // On a wide launcher the entire legal gap can fit between the first
    // two samples. Try its midpoint without giving up any cockpit margin.
    if (
      outer > wall &&
      outer - wall < width / 8 &&
      roots.every((r) => r.openings && r.face?.wells?.length === r.openings)
    )
      edges.push((wall + outer) / 2);
    // The available neck margin can be narrower than a search step.
    // Try the actual limit before abandoning a collar below the head.
    if (
      outer < wall &&
      !nose &&
      roots.every((r) => r.center[2] < head.plane.point[2])
    )
      edges.push(outer);
    // A matched pair above the visor can straddle the neck box. Test the
    // exact inner edge of the barrel, then step into the measured margin
    // to clear any holes in the shoulder. Retain half the visor margin.
    if (elevated) {
      const visor = sign * (sign < 0 ? eye.lo : eye.hi)[0];
      const limit = Math.max(center, (headEdge + visor) / 2);
      edges.push(inner);
      for (const f of [0.25, 0.5, 0.75, 1])
        edges.push(inner - (inner - limit) * f);
    }
    // A long gun housing beside a projecting cockpit can extend inward
    // past its muzzle. Look for the closed gap between the housing and
    // cockpit, without ever cutting into the head box or central mounts.
    if (
      nose &&
      !behind &&
      roots.every((r) => r.axis && r.center[1] > head.plane.point[1])
    ) {
      for (const fraction of [0.25, 0.5, 0.75, 0.875])
        edges.push(wall - (wall - keep) * fraction);
    }
    // A launcher near the cockpit can have a closed seam between two
    // search steps. Try the exact inner limit without narrowing the head
    // or crossing any center-torso collar.
    if (
      nose &&
      !behind &&
      wall > keep &&
      wall - keep < width / 8 &&
      roots.every(
        (r) =>
          r.openings &&
          r.face?.wells?.length === r.openings &&
          r.center[1] > head.plane.point[1],
      )
    )
      edges.push(keep);
    for (const edge of edges) {
      if (edge < center || edge > outer || edge >= sign * cut.plane.point[0])
        continue;
      let adjusted = registered[headIndex];
      if (edge < headEdge) {
        // When an existing opening interrupts the wall, the neck may
        // give up at most half its measured margin outside the visor.
        if (
          nose ||
          !eye.has ||
          edge < (headEdge + sign * (sign < 0 ? eye.lo : eye.hi)[0]) / 2
        )
          continue;
        const { lo, hi } = adjusted.bounds!;
        adjusted = {
          ...adjusted,
          bounds:
            sign < 0
              ? { lo: [-edge, lo[1], lo[2]], hi }
              : { lo, hi: [edge, hi[1], hi[2]] },
        };
        if (check(adjusted).length) continue;
      }
      const candidate: ISectionCut = {
        ...cut,
        plane: { point: [sign * edge, 0, 0], normal: [sign, 0, 0] },
        bounds: { lo, hi: [hi[0], front, hi[2]] },
        clipBounds: true,
      };
      if (!closed(candidate)) continue;
      registered[headIndex] = adjusted;
      registered[index] = candidate;
      break;
    }
    if (behind && pair && registered[index] === cut && inner >= center)
      addPlate(bracedRackPlate(head, cut, pair, reference, inner));
  }
  return registerRaisedPod(surfaces, registered, paired, configuration);
}

/** The short wall exposes crossed sleeves during arm fitting. Once those
 * joints are settled, trim the remaining shelf beside a narrower nose.
 * Preserve the stepped wall of a separate rack plate on the coarse mesh. */
export function finishRecessedFlanks(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
): readonly ISectionCut[] {
  const pair = sidePair(paired);
  const head = cuts.find((c) => c.section === S.HEAD);
  if (
    !head?.bounds ||
    !head.clipBounds ||
    head.group !== G.Upper ||
    head.plane.normal[1] !== 1 ||
    !pair?.every(
      (r) =>
        r.openings &&
        r.face?.wells?.length === r.openings &&
        r.center[1] < head.plane.point[1],
    )
  )
    return cuts;
  const nose = head.bounds;
  const check = createSectionGeometryCheck(body);
  return cuts.map((c) => {
    const sign =
      c.section === S.LEFT_TORSO ? -1 : c.section === S.RIGHT_TORSO ? 1 : 0;
    if (
      !sign ||
      !c.bounds ||
      !c.clipBounds ||
      c.group !== head.group ||
      c.mode !== SectionCutMode.CLIP_AND_CAP ||
      c.plane.normal[0] !== sign ||
      c.bounds.hi[1] !== head.plane.point[1] ||
      sign * c.plane.point[0] <= sign * (sign < 0 ? nose.lo : nose.hi)[0]
    )
      return c;
    const { lo, hi } = c.bounds;
    const other = cuts.filter((k) => k !== c && k.section === c.section);
    const [outer] = other;
    let bottom = lo[2];
    if (outer) {
      // For a braced plate keep the outer wall at the belt. Only extend
      // the exposed inner plate by one rack height below the neck.
      if (
        other.length !== 1 ||
        !outer.clipBounds ||
        !outer.bounds ||
        outer.group !== c.group ||
        outer.plane.normal[0] !== sign ||
        sign * outer.plane.point[0] <= sign * c.plane.point[0] ||
        outer.bounds.hi[1] !== nose.hi[1] ||
        lo[2] !== nose.lo[2]
      )
        return c;
      bottom = Math.max(
        outer.bounds.lo[2],
        lo[2] - pair[sign < 0 ? 0 : 1].height,
      );
    }
    const full: ISectionCut = {
      ...c,
      bounds: { lo: [lo[0], lo[1], bottom], hi: [hi[0], nose.hi[1], hi[2]] },
    };
    return !check(full).length &&
      closedCascade(
        body,
        cuts.map((k) => (k === c ? full : k)),
        full,
        MechConfiguration.BIPED,
      )
      ? full
      : c;
  });
}
