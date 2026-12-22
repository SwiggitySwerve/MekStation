/**
 * Fit a disclosed seat's hardware in local coordinates before applying the
 * artist's rest frame. This path does not change approved stock assemblies.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IFrame } from '../miniatureHierarchy/frames';
import type { IWeaponLayout } from '../miniatureHierarchy/weaponLayouts';
import type { Sculpt } from '../miniatureWorkshop/sculpture/sculpt';
import type { IMiniatureSurface } from './format';
import type { ModuleStyle } from './weapons';

import { applyFrame, composeFrames } from '../miniatureHierarchy/frames';
import { HEEL_INSET, needsEmptyCover } from '../miniatureHierarchy/hardpoints';
import {
  launcherPivot,
  weaponLayout,
} from '../miniatureHierarchy/weaponLayouts';
import { MechPartMaterial as M } from '../tabletop/mechKitParts';
import { type IHardwareSeat } from './customMountSeats';
import { sculptFittedBarrel } from './fitBarrel';
import {
  joinedPlate,
  cover,
  saddle,
  launcher,
  launcherSleeves,
  twinHousing,
} from './seatParts';
import { groupBounds } from './surfaces';
import {
  MountLevel,
  sculpt,
  surfaces,
  transformByFrame,
} from './weaponGeometry';
import { parseStyle, sculptModule } from './weapons';
import { launcherGrid } from './weapons/launcherGrid';
import { isLauncherStyle, launcherOpenings } from './weapons/layout';
import { pairedPodRows } from './weapons/pairedPodRows';
import { face } from './weapons/racks';
import { roundArmRack } from './weapons/roundArmRack';
export { customMountSeats } from './customMountSeats';

/** Keep each weapon separate from its support until the final material
 * merge. This also lets mesh checks verify that every gun is connected. */
interface ISeatHardware {
  readonly supports: IMiniatureSurface[];
  readonly weapons: IMiniatureSurface[][];
  /** Authored child poses, in weapon order, when a bracket changes the
   * local roll or scale used to sample the muzzle. */
  readonly slotFrames?: readonly IFrame[];
}

export function seatHardware(
  seat: IHardwareSeat,
  styles: readonly ModuleStyle[],
  level: MountLevel,
): ISeatHardware {
  const layout = weaponLayout(seat.weaponLayouts, styles);
  let offset: IFrame;
  if (layout && seat.barrelFit) {
    // A measured wrist translates the existing single replacement.
    offset = layout.slots[0].frame;
  } else if (
    seat.launcherGrade !== undefined &&
    styles.length === 1 &&
    isLauncherStyle(styles[0])
  ) {
    // A box launcher lies flush on the sloped armor. Rotate about the
    // contact, not the buried heel. Guns and shared plates stay level.
    offset = launcherPivot(seat.launcherGrade, HEEL_INSET);
  } else return buildSeat(seat, styles, level, layout);

  const rest = composeFrames(seat.anchor.rest, offset);
  const moved = { ...seat, anchor: { ...seat.anchor, rest } };
  return { ...buildSeat(moved, styles, level), slotFrames: [rest] };
}

function buildSeat(
  seat: IHardwareSeat,
  styles: readonly ModuleStyle[],
  level: MountLevel,
  layout?: IWeaponLayout,
): ISeatHardware {
  const { rest } = seat.anchor;
  const { podFace, emptyCover } = seat;
  const supports: IMiniatureSurface[] = [];
  const weapons: IMiniatureSurface[][] = [];
  const build = (draw: (f: Sculpt) => void) =>
    surfaces(sculpt(level, draw), seat.group);
  const support = (draw: (f: Sculpt) => void, frame: IFrame) => {
    supports.push(...transformByFrame(build(draw), frame));
  };
  if (!styles.length) {
    if (emptyCover && needsEmptyCover(seat)) {
      const spec = podFace
        ? { ...emptyCover, width: podFace.width, height: podFace.height }
        : emptyCover;
      support(
        (f) =>
          cover(
            joinedPlate(f, seat),
            spec,
            podFace?.front ?? spec.depth,
            podFace?.profile,
          ),
        rest,
      );
    }
    return { supports, weapons };
  }

  const cradle = seat.saddle;
  if (cradle) support((f) => saddle(f, cradle), rest);

  if (layout) {
    const block = layout.support;
    if (block)
      support(
        (f) =>
          f.block(
            'bearing',
            block.material,
            block.center,
            block.size,
            block.edge,
            block.round,
          ),
        rest,
      );
    const twin = twinHousing(layout, build, seat);
    const slotFrames: IFrame[] = [];
    for (const { frame, style, plate } of layout.slots) {
      const mesh =
        twin ??
        build((f) => {
          if (plate)
            face(
              f,
              launcherOpenings(style),
              plate.columns,
              plate.width,
              plate.height,
              plate.front,
              false,
            );
          else sculptModule(f, style);
        });
      const placed = composeFrames(rest, frame);
      weapons.push(transformByFrame(mesh, placed));
      slotFrames.push(placed);
    }
    return { supports, weapons, slotFrames };
  }

  // The printed barrel gives both its shaft dimensions and muzzle plane.
  // Shape in sculpture space so surface normals follow the fitted shaft.
  const barrel = seat.barrelFit;
  if (barrel && styles.length === 1 && !isLauncherStyle(styles[0])) {
    const style = styles[0];
    const original = build((f) => sculptModule(f, style));
    const fitted = build((f) =>
      sculptFittedBarrel(f, style, barrel, original, seat.group),
    );
    weapons.push(transformByFrame(fitted, rest));
    return { supports, weapons };
  }

  if (podFace?.profile && emptyCover && seat.plugWidth === undefined) {
    const insert = pairedPodRows(seat, styles);
    if (insert) {
      const { front, profile } = podFace;
      const spec = {
        ...emptyCover,
        material: M.Frame,
        depth: emptyCover.depth - insert.recess,
      };
      support((f) => cover(f, spec, front - insert.recess, profile), rest);
      for (const row of insert.rows) {
        const mesh = build((f) => launcherSleeves(f, front, row));
        weapons.push(transformByFrame(mesh, rest));
      }
      return { supports, weapons };
    }
  }

  // A shared plug has room for one full-size module. Align smaller copies
  // along local right (local up on a side saddle), preserving the bore axis.
  const axis = seat.saddle ? 2 : 0;
  const modules = styles.map((style) => {
    if (
      podFace &&
      isLauncherStyle(style) &&
      (!podFace.profile || styles.length === 1)
    )
      return { style, podFace };
    const mesh = build((f) => sculptModule(f, style));
    const { lo, hi } = groupBounds(mesh, seat.group);
    // Include asymmetric housings and sights on either side of the bore.
    const span = (index: 0 | 2) => 2 * Math.max(-lo[index], hi[index]);
    return {
      mesh,
      span: span(axis),
      height: span(2),
      reach: hi[1],
      style,
      lo,
      hi,
    };
  });
  // Two guns sharing one printed collar must leave the adjacent bore clear.
  // Bound the plate and its occupants together in the measured local frame.
  const shared = !podFace && !cradle && styles.length > 1;
  const collar = shared ? barrel : undefined;
  const room =
    podFace?.width ??
    Math.min(
      collar?.width ?? Infinity,
      Math.max(...modules.map((m) => m.span ?? 0)),
    );
  const width = room / styles.length;
  const gap = styles.length === 1 ? 0 : Math.min(0.22, width * 0.1);
  // Size and space the entire group in the original plug frame first.
  // Scaling only its cross-section keeps the breeches and mouths at their
  // fitted depths, including on shared plugs with a fixed gap between guns.
  const radial =
    seat.plugWidth !== undefined && room > seat.plugWidth
      ? seat.plugWidth / room
      : 1;
  // A pair of narrower breeches can miss the original contact patch on
  // curved armor. Bridge the plugs with a single plate at the collar.
  const front = seat.collarFront ?? 0.2;
  // Several dissimilar weapons share a single shaped backing. Subdividing
  // the irregular contour into identical smaller silhouettes leaves gaps.
  const backed = podFace?.profile && emptyCover && !modules[0].podFace;
  if (backed)
    support(
      (f) =>
        cover(joinedPlate(f, seat), emptyCover, podFace.front, podFace.profile),
      rest,
    );
  const plate = shared
    ? {
        width: Math.min(
          seat.plugWidth ?? collar?.width ?? Infinity,
          Math.max(2.8, room),
        ),
        height: Math.min(collar?.height ?? Infinity, 2),
        depth: 1.35,
        material: M.Frame,
      }
    : undefined;
  if (plate) support((f) => cover(f, plate, front), rest);
  const fits = modules.map((module) =>
    module.podFace
      ? 1
      : Math.min(
          1,
          (width - gap) / module.span,
          (podFace?.height ?? collar?.height ?? Infinity) / module.height,
        ),
  );
  const sharedHeel = (backed ? podFace.front : front) - 0.12;
  const first = modules[0];
  if (!first.podFace && seat.plugWidth === undefined) {
    const grid = launcherGrid(
      seat,
      styles,
      { width: first.span, height: first.height },
      fits[0],
      plate,
    );
    if (grid) {
      // Enlarge only across the plate. The old row fit still sets the
      // muzzle plane and heel contact along the forward axis.
      const { roll, factor, slots } = grid;
      const mesh = build((f) =>
        sculptModule(
          f.map('grid', ([x, y, z]) =>
            roll
              ? [z * factor, y * fits[0], -x * factor]
              : [x * factor, y * fits[0], z * factor],
          ),
          first.style,
        ),
      );
      for (const [x, z] of slots) {
        const origin = applyFrame(rest, [x, sharedHeel, z]);
        weapons.push(transformByFrame(mesh, { ...rest, origin }));
      }
      return { supports, weapons };
    }
  }
  // Keep the original muzzle plane when two energy guns share a long
  // printed barrel. Extend both by the same factor so the longer
  // one reaches the measured plane and a shorter companion stays shorter.
  let axial = 1;
  if (
    collar &&
    styles.length === 2 &&
    !seat.weaponLayouts &&
    seat.plugWidth === undefined &&
    !collar.estimated &&
    !collar.sleeveWells &&
    !collar.rim &&
    collar.housingScale === undefined &&
    collar.front - HEEL_INSET > 2 * Math.max(collar.width, collar.height) &&
    styles.every((style) =>
      ['laser', 'pulse', 'ppc'].includes(parseStyle(style).family),
    )
  ) {
    const longest = Math.max(
      ...modules.map((module, i) => (module.reach ?? 0) * fits[i]),
    );
    axial = Math.max(1, (collar.front - sharedHeel) / longest);
  }
  const pair =
    collar?.socketRadius && seat.plugWidth === undefined
      ? roundArmRack(seat, modules, fits, width, gap)
      : undefined;
  for (const [i, module] of modules.entries()) {
    const shift = pair && i !== pair.rack ? (i ? pair.shift : -pair.shift) : 0;
    const offset = (i - (styles.length - 1) / 2) * width * radial + shift;
    // Seat paired breeches just inside the plate. A short single weapon
    // needs only enough forward travel to expose the muzzle past the lip.
    const y =
      backed || shared
        ? sharedHeel
        : seat.collarFront !== undefined && module.reach !== undefined
          ? Math.max(0, front + 0.65 - module.reach)
          : 0;
    const frame = {
      ...rest,
      origin: applyFrame(rest, axis === 0 ? [offset, y, 0] : [0, y, offset]),
    };
    if (module.podFace) {
      const plate = { ...module.podFace, width };
      weapons.push(
        transformByFrame(
          build((f) =>
            launcher(joinedPlate(f, seat), module.style, seat, plate),
          ),
          frame,
        ),
      );
      continue;
    }
    if (podFace && emptyCover && !backed) {
      // The rear of a gun plug is forward of the recessed pod wall.
      support(
        (f) =>
          cover(
            f,
            { ...emptyCover, width, height: podFace.height },
            podFace.front,
          ),
        frame,
      );
    }
    const fit = fits[i];
    const transverse = pair?.rack === i ? pair.gain : radial;
    let mesh = module.mesh;
    if (axial > 1) {
      // Use the same taper as a single long gun while preserving this
      // module's exact cross-section before applying its transverse fit.
      const size = {
        width: module.hi[0] - module.lo[0],
        height: module.hi[2] - module.lo[2],
        front: module.reach * axial,
      };
      mesh = build((f) =>
        sculptFittedBarrel(f, module.style, size, module.mesh, seat.group),
      );
    } else if (transverse !== 1) {
      mesh = build((f) =>
        sculptModule(
          f.map('plug', ([x, y, z]) => [x * transverse, y, z * transverse]),
          module.style,
        ),
      );
    }
    weapons.push(transformByFrame(mesh, { ...frame, scale: rest.scale * fit }));
  }
  return { supports, weapons };
}
