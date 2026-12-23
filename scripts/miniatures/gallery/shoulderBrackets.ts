/**
 * Leave a torso launcher at full size when the same armor can carry
 * independent guns. These extra contact points remain unmeasured bores.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  HardpointFacing,
  type ISectionCut,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryGeometry, IRemoval } from './types';

import { seatScene } from './seatProjection';
import {
  distance,
  makeSeat,
  patches,
  seatContact,
  type IChoice,
} from './seats';

interface IBracketInput {
  readonly surfaces: readonly IMiniatureSurface[];
  readonly geometry: IGalleryGeometry;
  readonly cuts: readonly ISectionCut[];
  readonly paired: readonly IRemoval[];
  readonly seats: readonly ISeatHardpoint[];
  readonly stock: readonly IMiniatureMount[];
  readonly reference?: readonly ISeatHardpoint[];
}

/** The opposite plug has to match a real contact on this shoulder. A pair
 * the other level has already proven holds wherever its plug now stands. */
function mirrorOf(seat: ISeatHardpoint, other: ISeatHardpoint, proven = false) {
  const [x, y, z] = seatContact(other);
  return (
    !other.podFace &&
    !other.barrelFit &&
    !other.emptyCover &&
    !other.saddle &&
    other.group === seat.group &&
    other.anchor.rest.scale === seat.anchor.rest.scale &&
    (proven ||
      distance(seatContact(seat), [-x, y, z]) <= seat.anchor.rest.scale / 4)
  );
}

/** A second seat on this plug in the reference proves its bracket. */
function bracketed(
  seat: ISeatHardpoint,
  reference: IBracketInput['reference'],
) {
  return reference?.some((s) => s.id === seat.id + '-2');
}

function group(input: IBracketInput, location: L) {
  const { seats, stock, paired, cuts, reference } = input;
  const opposite = location === L.LEFT_TORSO ? L.RIGHT_TORSO : L.LEFT_TORSO;
  const front = (side: L) =>
    seats.filter(
      (s) => s.location === side && s.facing === HardpointFacing.FRONT,
    );
  const local = front(location);
  if (local.length !== 1) return;
  const seat = local[0];
  const styles = (side: L) =>
    stock.flatMap((m) => {
      if (m.location !== side || m.isRearMounted !== false) return [];
      const style = weaponModuleStyle(m);
      return style ? [style] : [];
    });
  const requested = styles(location);
  const launchers = requested.filter(isLauncherStyle);
  const guns = requested.filter((style) => !isLauncherStyle(style));
  if (
    launchers.length !== 1 ||
    !guns.length ||
    guns.length > 3 ||
    seat.barrelFit ||
    seat.saddle
  )
    return;
  const peer = styles(opposite);
  const roots = paired.filter((r) => r.location === location && !r.rear);
  const [rack] = roots;
  if (guns.length === 1) {
    // An inward extension of the front plate carries only the launcher.
    // Keep its companion on the exposed shoulder beyond the original wall.
    const flank = cuts.filter((c) => c.section === seat.section);
    const [wall, plate] = flank;
    if (
      roots.length !== 1 ||
      rack.kind !== 'shell' ||
      !rack.openings ||
      rack.openings !== launcherOpenings(launchers[0]) ||
      rack.face?.wells?.length !== rack.openings ||
      seat.podFace?.profile?.wells?.length !== rack.openings ||
      !seat.emptyCover ||
      flank.length !== 2 ||
      wall.bounds ||
      !plate.clipBounds ||
      !plate.bounds ||
      plate.plane.normal[0] !== wall.plane.normal[0] ||
      !inBounds(...rack.center, plate.bounds)
    )
      return;
    return { seat, rack, count: 1, above: { wall, top: plate.bounds.hi[2] } };
  }
  if (rack) {
    // The raised trim establishes the shoulder's rectangular envelope.
    // The opposing bank must carry the same guns without that launcher.
    if (
      roots.length !== 1 ||
      rack.kind !== 'trim' ||
      rack.face ||
      !rack.reach ||
      !seat.podFace ||
      !seat.emptyCover ||
      rack.height <= rack.width ||
      rack.openings !== launcherOpenings(launchers[0]) ||
      peer.sort().join('/') !== guns.sort().join('/')
    )
      return;
    const other = front(opposite);
    const companion =
      other.length === 1 &&
      !other[0].weaponLayouts &&
      !other[0].launcherGrade &&
      !paired.some((r) => r.location === opposite && !r.rear)
        ? other[0]
        : undefined;
    return { seat, rack, count: guns.length, companion };
  } else {
    // A bare pair can establish equal scale, never a printed bore. The
    // first request occupies the existing front plug on both sides.
    const other = front(opposite);
    if (
      paired.length ||
      seat.podFace ||
      seat.emptyCover ||
      guns.length !== 2 ||
      guns[0] !== guns[1] ||
      requested[0] !== launchers[0] ||
      peer.length !== 1 ||
      peer[0] !== launchers[0] ||
      other.length !== 1
    )
      return;
    if (!mirrorOf(seat, other[0], bracketed(seat, reference))) return;
  }
  return { seat, rack, count: guns.length };
}

/** Keep all original seat ids and require one distinct, exposed patch for
 * every additional gun. An incomplete bracket would crowd the rack again. */
export function fitShoulderBrackets(
  input: IBracketInput,
): readonly ISeatHardpoint[] {
  const { geometry, seats, surfaces, cuts, reference } = input;
  if (geometry.rigid || geometry.configuration !== C.BIPED) return seats;
  const match = group(input, L.LEFT_TORSO) ?? group(input, L.RIGHT_TORSO);
  if (!match) return seats;
  const { seat: lead, rack, count, above, companion } = match;
  const scene = seatScene(surfaces, geometry, cuts);
  if (!scene) return seats;
  const view = scene.view(false);
  if (rack && distance(seatContact(lead), rack.center) > 1 / view.density)
    return seats;
  const waist = scene.bottom + (geometry.waist * scene.height) / 100;
  const fitBank = (
    seat: ISeatHardpoint,
    additions: number,
    base: readonly ISeatHardpoint[],
  ) => {
    const at = seatContact(seat);
    const { scale } = seat.anchor.rest;
    const result = base.slice();
    for (let i = 0; i < additions; i++) {
      const id = seat.id + '-' + (i + 2);
      const prior = reference?.find((s) => s.id === id);
      if (reference && !prior) return base;
      let best: IChoice | undefined;
      for (const choice of patches(
        view,
        scene,
        seat.location,
        [],
        result,
        prior,
      )) {
        const { sample, scale: room } = choice;
        const [x, y, z] = sample.at;
        if (
          sample.section !== seat.section ||
          sample.group !== seat.group ||
          sample.incidence < 0.8 ||
          room < (2 * scale) / 3 ||
          y < at[1] - (above ? rack.height : 2 * scale) ||
          z <= waist + 2 * room
        )
          continue;
        if (rack) {
          const gap = rack.height / 2 + 2 * room;
          const center = seat === lead ? rack.center[0] : -rack.center[0];
          if (Math.abs(x - center) > rack.width) continue;
          if (above) {
            const { point, normal } = above.wall.plane;
            if (
              z <= rack.center[2] + gap ||
              z + room >= above.top ||
              (x - point[0]) * normal[0] <= room
            )
              continue;
          } else if (z >= rack.center[2] - gap) continue;
        } else {
          // Bracket the symmetric bare plugs above and below. Keep both
          // fittings on this breastplate, away from the neighboring arm.
          if (
            Math.abs(x - at[0]) >= scale ||
            Math.abs(z - at[2]) >= 6 * scale ||
            (i === 0 ? z <= at[2] : z >= at[2])
          )
            continue;
        }
        if (!best || choice.score > best.score) best = choice;
      }
      if (!best) return base;
      result.push(makeSeat(best, id));
    }
    return result;
  };
  const fitted = fitBank(lead, count, seats);
  // A matching plug already carries one gun on the opposite side. Mirror
  // only the search envelope. The armor and damage cuts may differ.
  const first = fitted[seats.length];
  return companion &&
    first &&
    mirrorOf(first, companion, bracketed(companion, reference))
    ? fitBank(companion, count - 1, fitted)
    : fitted;
}
