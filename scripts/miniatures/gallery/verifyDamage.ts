/**
 * Audit every surviving attachment on the actual damaged artist surfaces.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { Box3 } from 'three';

import { isDeepStrictEqual } from 'node:util';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';

import { loadoutSizing } from '@/components/gameplay/miniatureAssets/loadoutSizing';
import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { reachPastPlane } from '@/components/gameplay/miniatureHierarchy/boundedClip';
import {
  HardpointFacing,
  SectionCutMode,
  type IChassisHardpointTable,
  type ISeatHardpoint,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  legChainsForConfiguration,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import type { IClearanceCheck } from './verifyClearance';

import { assembleCustomMount, segmentBodySurfaces } from '../meshMemory';
import { exerciseLoadout } from './refine';
import {
  attached,
  supportedFragments,
  survivingFragment,
} from './verifyFragments';
import { countOpenSeams } from './verifySeams';

/** A whole-shell cut can remove armor beyond its selection box. For
 * clipped geometry a part clear of the removed volume keeps its contact. */
function canReach(cut: ISectionCut, box: Box3) {
  if (cut.mode === SectionCutMode.REMOVE_SHELLS) return true;
  const lo = box.min.toArray(),
    hi = box.max.toArray(),
    { bounds, clipBounds, plane } = cut;
  if (
    clipBounds &&
    bounds &&
    lo.some((v, axis) => hi[axis] < bounds.lo[axis] || v > bounds.hi[axis])
  )
    return false;
  // Armor that only touches the plane can still lose its contact.
  return reachPastPlane({ lo, hi }, plane) >= 0;
}

export function createDamageCheck(
  body: readonly IMiniatureSurface[],
  table: IChassisHardpointTable,
  primary: readonly ISeatHardpoint[],
  level: MountLevel,
  { inspect, resolveHardware, sizing }: IClearanceCheck,
): (cut: ISectionCut, single: readonly IMiniatureSurface[]) => string[] {
  // Extra points stay empty under one probe gun per ordinary seat.
  const ordinary = primary.filter((seat) => !seat.extraPoint);
  const rear = ordinary
    .filter((s) => s.facing === HardpointFacing.REAR)
    .map((s) => s.location);
  const probe = exerciseLoadout(table.configuration, rear);
  const chosen = ordinary.map((seat) => {
    const mount = probe.find(
      (m) =>
        m.location === seat.location &&
        Boolean(m.isRearMounted) === (seat.facing === HardpointFacing.REAR),
    );
    if (!mount) throw Error('No damage probe for ' + seat.id);
    const style = weaponModuleStyle(mount);
    if (!style) throw Error('Internal damage probe for ' + seat.id);
    const instanceId = mount.instanceId + '@' + seat.id;
    return { seat, style, mount: { ...mount, instanceId } };
  });
  const sizingAt = loadoutSizing(
    chosen.map(({ seat, style }) => [seat, [style]]),
    sizing,
  );
  const occupied = chosen.map((probe) => {
    const { seat, style } = probe;
    const input = { seat, styles: [style], sizing: sizingAt(seat) };
    const { contacts, mesh, supported } = inspect(input);
    return { ...probe, contacts, mesh, supported };
  });
  const loadout = occupied.map((p) => p.mount);
  // A gun can prefer the second socket over an earlier missile bay.
  // Establish a verified one-to-one assignment on the intact miniature
  // before checking that every surviving instance stays on that socket.
  const input = {
    assetId: table.chassisId,
    level,
    // A crowding limit would send a probe gun to an extra point.
    table: {
      ...table,
      hardpoints: table.hardpoints.map(({ crowded: _, ...seat }) => seat),
    },
    bodySurfaces: [],
    loadout,
    tonnage: sizing.tonnage,
  };
  // Compare the full receiver, supports and weapon meshes. Moving a gun
  // or using its default hardware can leave the triangle count unchanged.
  const matches = (
    surfaces: readonly IMiniatureSurface[],
    seats: typeof occupied,
  ) => isDeepStrictEqual(surfaces, merge(seats.flatMap((p) => p.mesh)));
  const intact = assembleCustomMount(input, resolveHardware);
  const instances = new Map(
    intact.placements.map((p) => [p.hardpointId, p.instanceId]),
  );
  const valid =
    !intact.emptyCovers.length &&
    matches(intact.surfaces, occupied) &&
    intact.placements.length === occupied.length &&
    instances.size === occupied.length &&
    new Set(instances.values()).size === occupied.length &&
    occupied.every(({ seat, style }) => {
      const placement = intact.placements.find(
        (p) => p.hardpointId === seat.id,
      );
      const request = loadout.find(
        (m) => m.instanceId === placement?.instanceId,
      );
      return (
        placement?.section === seat.section &&
        placement.style === style &&
        request?.location === seat.location &&
        Boolean(request.isRearMounted) ===
          (seat.facing === HardpointFacing.REAR)
      );
    });
  // A raised foot can belong to a separate, independently grounded leg.
  // Protect the measured foot regions as well as the absolute floor.
  const feet = new Set(
    legChainsForConfiguration(table.configuration).map((l) => l.foot),
  );
  const footCuts = (table.sectionCuts ?? []).filter(
    (c) => feet.has(c.section) && c.mode === SectionCutMode.CLIP_AND_CAP,
  );
  const fragments = table.rigid
    ? []
    : supportedFragments(body).filter(
        (f) =>
          !footCuts.some((c) => c.group === f.group && canReach(c, f.tree.box)),
      );
  const loose = occupied
    .filter((p) => !p.supported)
    .map((p) => 'probe-support:' + p.seat.id);
  if (!valid) loose.push('probe-hardware');
  return (cut: ISectionCut, single: readonly IMiniatureSurface[]) => {
    const issues = [...loose];
    const id = cut.section;
    const omittedSections = sectionSubtree(id, table.configuration);
    const cuts = (table.sectionCuts ?? []).filter((c) =>
      omittedSections.includes(c.section),
    );
    const expected = occupied.filter(
      (p) => !omittedSections.includes(p.seat.section),
    );
    // Keep the entire seat table in the assembly. A lost rear gun must
    // never fall back to an unrelated surviving front seat. Isolate metal
    // from armor so any stray cover or weapon triangles are counted.
    const result = assembleCustomMount(
      { ...input, omittedSections },
      resolveHardware,
    );
    if (
      result.placements.length !== expected.length ||
      result.emptyCovers.length ||
      !matches(result.surfaces, expected) ||
      expected.some(
        (p) =>
          !result.placements.some(
            (q) =>
              q.instanceId === instances.get(p.seat.id) &&
              q.hardpointId === p.seat.id &&
              q.section === p.seat.section &&
              q.style === p.style,
          ),
      )
    )
      issues.push('cut-hardware:' + id);

    // Segmentation orders parents before descendants within a mode, and
    // removes shells before clipping. Reuse the fitter's first step unless
    // another piece must be removed before it.
    const descendants = cuts.filter((c) => c !== cut);
    const replay = descendants.some(
      (c) => c.section === id || c.mode === SectionCutMode.REMOVE_SHELLS,
    );
    const retained = replay
      ? segmentBodySurfaces(body, omittedSections, cuts).surfaces
      : descendants.length
        ? segmentBodySurfaces(single, omittedSections, descendants).surfaces
        : single;
    // A later clip can reopen the cap from its parent. Checking the
    // individual pieces alone would miss this exposed edge.
    if (descendants.length) {
      const open = countOpenSeams(body, retained, cuts);
      if (open) issues.push('cut-cascade-open:' + id + '@' + open);
    }
    if (!retained.some((s) => s.group === cut.group && s.indices.length)) {
      issues.push('cut-erased:' + id);
    } else {
      for (const fragment of fragments) {
        const support = cuts.find(
          (c) => c.group !== fragment.group && canReach(c, fragment.tree.box),
        );
        if (!support) continue;
        const remaining = survivingFragment(body, fragment, cuts);
        if (remaining && !attached(remaining, support.group, retained))
          issues.push('cut-fragment:' + id + '@' + fragment.label);
      }
    }
    for (const { seat, contacts, supported } of expected) {
      if (
        supported &&
        contacts.some(
          (part) =>
            cuts.some((c) => c.group === seat.group && canReach(c, part.box)) &&
            !attached(part, seat.group, retained),
        )
      )
        issues.push('cut-support:' + id + '@' + seat.id);
    }
    return issues;
  };
}
