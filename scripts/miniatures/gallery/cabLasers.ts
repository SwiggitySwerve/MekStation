/**
 * Find room for the low, shared three-laser bracket on an unmarked quad cab.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { IGunSizing } from '@/components/gameplay/miniatureAssets/weaponSize';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  CAB_LASER,
  CAB_MAX_DEPTH_CHANGE,
  CAB_MAX_SHIFT,
  cabLaserLayout,
} from '@/components/gameplay/miniatureHierarchy/cabLaserLayout';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HEEL_INSET,
  isCabLaserSeat,
  SectionCutMode,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { fitShoulderBrackets } from './shoulderBrackets';

import { crosses, meshTree } from '../mounts/checks';
import { lipHeight } from './launcherClearance';
import { seatContact } from './seats';
import { frontFace } from './stripCandidates';
import { stripMesh } from './stripMesh';

export function fitCabLasers(
  input: Parameters<typeof fitShoulderBrackets>[0],
  level: MountLevel,
  sizing: IGunSizing,
): readonly ISeatHardpoint[] {
  const { geometry, seats, paired, surfaces, stock, cuts, reference } = input;
  if (
    !geometry.rigid ||
    geometry.configuration !== MechConfiguration.QUAD ||
    paired.length
  )
    return seats;
  const guns = stock.filter((m) => weaponModuleStyle(m));
  if (
    guns.length !== 3 ||
    guns.some(
      (m) =>
        m.location !== L.RIGHT_TORSO ||
        m.isRearMounted !== false ||
        weaponModuleStyle(m) !== CAB_LASER,
    )
  )
    return seats;
  const local = seats.filter((s) =>
    isCabLaserSeat(s, geometry.configuration, geometry.rigid),
  );
  const [seat] = local;
  if (local.length !== 1 || seat.weaponLayouts) return seats;
  const [cut] = cuts.filter((c) => c.section === seat.section);
  if (
    !cut?.clipBounds ||
    !cut.bounds ||
    cut.mode !== SectionCutMode.CLIP_AND_CAP ||
    cut.plane.normal[0] !== 1
  )
    return seats;
  const prior = reference?.find((s) => s.id === seat.id)?.weaponLayouts?.[0]
    ?.support;
  if (reference && !prior) return seats;
  const mesh = stripMesh(surfaces, seat.group);
  const rest = seat.anchor.rest;
  const [x, y, z] = seatContact(seat);
  const backing = frontFace(mesh, undefined, x, z, 1);
  if (backing.shell === undefined || Math.abs(backing.depth - y) > 1e-4)
    return seats;
  // Walk outward along the same exposed panel. Keep the studio slot centers
  // on the board mesh, measuring its actual depth independently.
  for (let dx = 0; dx <= CAB_MAX_SHIFT; dx += 1 / 8) {
    if (prior && dx !== prior.center[0]) continue;
    const at = frontFace(mesh, undefined, x + dx * rest.scale, z, 1);
    const dy = (at.depth - y) / rest.scale;
    if (
      at.shell !== backing.shell ||
      at.triangle === undefined ||
      mesh.protectedFaces.has(at.triangle) ||
      Math.abs(dy) > CAB_MAX_DEPTH_CHANGE
    )
      continue;
    const layout = cabLaserLayout(dx, HEEL_INSET + dy);
    const {
      center,
      size: [width, depth, height],
      edge,
    } = layout.support;
    const w = width / 2,
      h = height / 2;
    const origin = applyFrame(rest, center);
    if (
      !inBounds(...origin, cut.bounds) ||
      applyFrame(rest, layout.slots[0].frame.origin)[0] <= cut.plane.point[0]
    )
      continue;
    // Clip the actual hull against the whole plate perimeter, including
    // the bevel. Three clear firing rays can miss an embedded corner.
    const clear = lipHeight(
      {
        frame: { ...rest, origin },
        width,
        height,
        outline: [
          [-w, -h],
          [w, -h],
          [w, h],
          [-w, h],
        ],
        wells: layout.slots.map(({ frame }) => ({
          x: frame.origin[0] - dx,
          z: 0,
          radius: h,
        })),
      },
      surfaces,
      depth / 2 - edge,
    );
    if (clear?.peak !== -Infinity) continue;
    const candidate = { ...seat, weaponLayouts: [layout] };
    const hardware = seatHardware(
      candidate,
      layout.slots.map((s) => s.style),
      level,
      sizing,
    );
    const hull = meshTree(surfaces),
      plate = meshTree(hardware.supports);
    if (!crosses(plate, hull)) continue;
    const parts = hardware.weapons.map(meshTree);
    if (
      parts.some(
        (gun, i) =>
          !crosses(gun, plate) ||
          crosses(gun, hull) ||
          parts.slice(0, i).some((other) => crosses(other, gun)),
      )
    )
      continue;
    return seats.map((s) => (s === seat ? candidate : s));
  }
  return seats;
}
