/**
 * Build a disclosed seat's hardware. Plates and supports are fitted in seat
 * coordinates, a longer heel on the drawn gun; every gun is drawn at its
 * table size in body units. This path does not change approved stock
 * assemblies.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { FrameVec3, IFrame } from '../miniatureHierarchy/frames';
import type { ISeatHardpoint } from '../miniatureHierarchy/hardpoints';
import type { IWeaponLayout } from '../miniatureHierarchy/weaponLayouts';
import type { Sculpt } from '../miniatureWorkshop/sculpture/sculpt';
import type { IMiniatureSurface } from './format';
import type { ModuleStyle } from './weapons';
import type { IGunSizing } from './weaponSize';

import { applyFrame, composeFrames } from '../miniatureHierarchy/frames';
import { HEEL_INSET, needsEmptyCover } from '../miniatureHierarchy/hardpoints';
import {
  launcherPivot,
  weaponLayout,
} from '../miniatureHierarchy/weaponLayouts';
import {
  type MechPartGroup,
  MechPartMaterial as M,
} from '../tabletop/mechKitParts';
import { coverPlateSurface } from './coverPlate';
import { drumGun, drumLift, drumSaddle } from './roundHousing';
import { saddle, sideBracket, sideRest } from './seatBrackets';
import {
  joinedPlate,
  cover,
  framedLauncher,
  launcher,
  launcherSleeves,
  heelSurface,
  ownFace,
  pairedFaces,
} from './seatParts';
import { groupBounds } from './surfaces';
import {
  MountLevel,
  sculpt,
  surfaces,
  transformByFrame,
} from './weaponGeometry';
import { sculptModule } from './weapons';
import { isLauncherStyle, launcherOpenings } from './weapons/layout';
import { pairedPodRows } from './weapons/pairedPodRows';
import { face } from './weapons/racks';
import { artistReach, collarTravel, drumBox, gunFactors } from './weaponSize';
export { customMountSeats } from './customMountSeats';

/** Keep each weapon separate from its support until the final material
 * merge. This also lets mesh checks verify that every gun is connected. */
interface ISeatHardware {
  readonly supports: IMiniatureSurface[];
  readonly weapons: IMiniatureSurface[][];
  /** Authored child poses, in weapon order, when a bracket changes the
   * local roll or position used to sample the muzzle. */
  readonly slotFrames?: readonly IFrame[];
}

/** What a gun looks like before it stands anywhere. */
interface IGunDrawing {
  readonly level: MountLevel;
  readonly group: MechPartGroup;
  readonly style: ModuleStyle;
  readonly across: number;
  readonly along: number;
  readonly recessedNozzle?: boolean;
}

/** The module in its own frame, at the given width and length. */
export const drawGun = ({
  level,
  group,
  style,
  across,
  along,
  recessedNozzle,
}: IGunDrawing): IMiniatureSurface[] =>
  surfaces(
    sculpt(level, (f) =>
      sculptModule(
        f.map('size', ([x, y, z]) => [x * across, y * along, z * across]),
        style,
        recessedNozzle ? { recessedNozzle } : undefined,
      ),
    ),
    group,
  );

/** Offline tools can pass their own `drawing`, to keep guns they repeat. */
export function seatHardware(
  seat: ISeatHardpoint,
  styles: readonly ModuleStyle[],
  level: MountLevel,
  sizing: IGunSizing,
  drawing: typeof drawGun = drawGun,
): ISeatHardware {
  const built = arrangeSeat(seat, styles, level, sizing, drawing);
  if (styles.length !== 1) return built;
  const added: IMiniatureSurface[] = [];
  const plate = coverPlateSurface(seat, styles[0], sizing);
  if (plate) added.push(plate);
  if (seat.heelDepth) {
    const { forward } = built.slotFrames?.[0] ?? seat.anchor.rest;
    added.push(
      heelSurface(built.weapons[0], forward, seat.heelDepth, seat.group),
    );
  }
  return added.length
    ? { ...built, supports: [...built.supports, ...added] }
    : built;
}

/** Table tube opening in the units of a face drawn at this scale. */
const faceMouth = (style: ModuleStyle, scale: number, sizing: IGunSizing) =>
  isLauncherStyle(style)
    ? (gunFactors(style, sizing).mouth ?? 0) / scale || undefined
    : undefined;

/** Whether a printed bay has a way to hold these two launchers. */
export function bayPairs(
  seat: ISeatHardpoint,
  styles: readonly ModuleStyle[],
  sizing: IGunSizing,
): boolean {
  const mouth = faceMouth(styles[0], seat.anchor.rest.scale, sizing);
  return !!(
    pairedPodRows(seat, styles, mouth) ?? pairedFaces(seat, styles, mouth)
  );
}

/** Whether the guns here take only a layout's pose, not its slot: a gun alone
 * on a measured wrist or a sloped seat. */
export function takesOnlyPose(
  seat: ISeatHardpoint,
  styles: readonly ModuleStyle[],
): boolean {
  return (
    styles.length === 1 &&
    (!!seat.barrelFit ||
      (seat.launcherGrade !== undefined && isLauncherStyle(styles[0])))
  );
}

function arrangeSeat(
  seat: ISeatHardpoint,
  styles: readonly ModuleStyle[],
  level: MountLevel,
  sizing: IGunSizing,
  drawing: typeof drawGun,
): ISeatHardware {
  if (sizing.cradle) {
    const { x, saddle } = sizing.cradle;
    const {
      origin: [, y, z],
      forward,
      up,
    } = seat.anchor.rest;
    const rest: IFrame = { origin: [x, y, z], forward, up, scale: 1 };
    const shifted = { ...seat, saddle, anchor: { ...seat.anchor, rest } };
    return {
      ...buildSeat(shifted, styles, level, sizing, drawing),
      slotFrames: [rest],
    };
  }
  const layout = weaponLayout(seat.weaponLayouts, styles);
  // The artist's muzzle plane, in body coordinates, for a gun alone here. A
  // gun as long as its twin has none: it has that length where it stands.
  const reach =
    styles.length === 1 && sizing.twinReach === undefined
      ? artistReach(seat, styles[0])
      : undefined;
  const muzzle =
    reach === undefined
      ? undefined
      : applyFrame({ ...seat.anchor.rest, scale: 1 }, [0, reach, 0]);
  let offset: IFrame;
  if (layout && seat.barrelFit && takesOnlyPose(seat, styles)) {
    // A measured wrist translates the existing single replacement.
    offset = layout.slots[0].frame;
  } else if (
    seat.launcherGrade !== undefined &&
    takesOnlyPose(seat, styles) &&
    isLauncherStyle(styles[0])
  ) {
    // A box launcher lies flush on the sloped armor. Rotate about the
    // contact, not the buried heel. Guns and shared plates stay level.
    offset = launcherPivot(seat.launcherGrade, HEEL_INSET);
  } else return buildSeat(seat, styles, level, sizing, drawing, muzzle, layout);

  const rest = composeFrames(seat.anchor.rest, offset);
  const moved = { ...seat, anchor: { ...seat.anchor, rest } };
  return {
    ...buildSeat(moved, styles, level, sizing, drawing, muzzle),
    slotFrames: [rest],
  };
}

function buildSeat(
  seat: ISeatHardpoint,
  styles: readonly ModuleStyle[],
  level: MountLevel,
  sizing: IGunSizing,
  drawing: typeof drawGun,
  muzzle?: FrameVec3,
  layout?: IWeaponLayout,
): ISeatHardware {
  const { rest } = seat.anchor;
  const { podFace, emptyCover, supportMaterial } = seat;
  const supports: IMiniatureSurface[] = [];
  const weapons: IMiniatureSurface[][] = [];
  const build = (draw: (f: Sculpt) => void) =>
    surfaces(sculpt(level, draw), seat.group);
  /** The paint named here, or else the seat's, goes over the whole support.
   * So a seat with a paint also repaints the bearing of a weapon layout and
   * the insert of a paired pod, which are drawn in a paint of their own. */
  const support = (draw: (f: Sculpt) => void, frame: IFrame, own?: M) => {
    const material = own ?? supportMaterial;
    const drawn = transformByFrame(build(draw), frame);
    supports.push(
      ...(material ? drawn.map((s) => ({ ...s, material })) : drawn),
    );
  };
  /** The module at its table size, in body units. `front` is the distance
   * to the artist's muzzle where the gun keeps that length. */
  const gun = (
    style: ModuleStyle,
    recessedNozzle?: boolean,
    front: number | undefined = sizing.twinReach,
  ) => {
    const { across, along } = gunFactors(style, sizing);
    const look = { level, group: seat.group, style, across, recessedNozzle };
    const mesh = drawing({ ...look, along });
    if (front === undefined || front <= 0) return mesh;
    const reach = groupBounds(mesh, seat.group).hi[1];
    return drawing({ ...look, along: (along * front) / reach });
  };
  /** How far the artist's muzzle is in front of a point of a frame. */
  const front = (frame: IFrame, at: FrameVec3 = [0, 0, 0]) => {
    if (!muzzle) return;
    const from = applyFrame(frame, at);
    return muzzle.reduce(
      (sum, v, i) => sum + (v - from[i]) * frame.forward[i],
      0,
    );
  };
  /** Stand a gun at a seat position; its size ignores the seat's scale. */
  const place = (
    mesh: IMiniatureSurface[],
    frame: IFrame,
    at: FrameVec3 = [0, 0, 0],
  ) =>
    transformByFrame(mesh, {
      ...frame,
      origin: applyFrame(frame, at),
      scale: 1,
    });
  const mouth = (style: ModuleStyle, scale: number) =>
    faceMouth(style, scale, sizing);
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
        spec.material,
      );
    }
    return { supports, weapons };
  }

  const cradle = seat.saddle;
  // A raised side point joins its post to its bracket below.
  if (cradle && !seat.extraPoint?.side) support((f) => saddle(f, cradle), rest);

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
    const slotFrames: IFrame[] = [];
    for (const { frame, style, plate } of layout.slots) {
      const placed = composeFrames(rest, frame);
      // A reviewed bay plate stays; only its tubes take the table size.
      weapons.push(
        plate
          ? transformByFrame(
              build((f) =>
                face(
                  f,
                  launcherOpenings(style),
                  plate.columns,
                  plate.width,
                  plate.height,
                  plate.front,
                  false,
                  0,
                  undefined,
                  mouth(style, placed.scale),
                ),
              ),
              placed,
            )
          : place(gun(style, false, front(placed)), placed),
      );
      slotFrames.push(placed);
    }
    return { supports, weapons, slotFrames };
  }

  if (podFace?.profile && emptyCover) {
    const insert = pairedPodRows(seat, styles, mouth(styles[0], rest.scale));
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

  const halves = pairedFaces(seat, styles, mouth(styles[0], rest.scale));
  if (halves) {
    for (const [i, { at, pod }] of halves.entries()) {
      const tube = mouth(styles[i], rest.scale);
      const mesh = build((f) => launcher(f, styles[i], seat, pod, tube));
      const origin = applyFrame(rest, at);
      weapons.push(transformByFrame(mesh, { ...rest, origin }));
    }
    return { supports, weapons };
  }

  // Full-size guns never share a point by being narrowed or lined up.
  if (styles.length > 1)
    throw Error('One gun per connection point: ' + seat.id);
  const [style] = styles;

  // On the side or the top of a limb the gun lies on the armor with one side.
  const side = seat.extraPoint?.side;
  if (side) {
    const { length, drum } = seat.extraPoint;
    const housing = drum && drumBox(style, sizing);
    const mesh = housing
      ? drumGun(style, level, seat.group, housing, sizing)
      : gun(style);
    const box = groupBounds(mesh, seat.group);
    const lift = housing ? drumLift(housing.width, drum) : 0;
    const at = sideRest(box, side, length, lift);
    support((f) => {
      if (cradle) saddle(f, cradle);
      if (housing) drumSaddle(f, housing, length, lift, cradle);
      else sideBracket(f, box, side, length, cradle);
    }, rest);
    weapons.push(place(mesh, rest, at));
    const slotFrames = [{ ...rest, origin: applyFrame(rest, at) }];
    return { supports, weapons, slotFrames };
  }

  // A small launcher has a framed face of its own in front of the closed bay.
  const own = podFace && emptyCover && ownFace(seat, style, sizing);
  if (own) {
    support(
      (f) =>
        cover(joinedPlate(f, seat), emptyCover, podFace.front, podFace.profile),
      rest,
      emptyCover.material,
    );
    weapons.push(
      transformByFrame(
        build((f) =>
          framedLauncher(f, seat, podFace, own, mouth(style, rest.scale)),
        ),
        rest,
      ),
    );
    return { supports, weapons };
  }

  // The printed bay stays as body armour; its tubes take the table size.
  if (podFace && isLauncherStyle(style)) {
    weapons.push(
      transformByFrame(
        build((f) =>
          launcher(
            joinedPlate(f, seat),
            style,
            seat,
            podFace,
            mouth(style, rest.scale),
          ),
        ),
        rest,
      ),
    );
    return { supports, weapons };
  }

  // A printed barrel is replaced by the same module at the same size. Its
  // collar stays: a narrower gun sits inside it and a wider one covers it.
  const recessed = !!seat.barrelFit && !isLauncherStyle(style);
  let mesh = gun(style, recessed);
  const backed = podFace?.profile && emptyCover;
  if (backed)
    support(
      (f) =>
        cover(joinedPlate(f, seat), emptyCover, podFace.front, podFace.profile),
      rest,
      emptyCover.material,
    );
  // Seat a breech just inside a plate. A short gun behind a collar needs
  // only enough forward travel to expose the muzzle past the lip.
  let y = 0;
  if (backed) y = podFace.front - 0.12;
  else y = collarTravel(seat, style, groupBounds(mesh, seat.group).hi[1]);
  if (podFace && emptyCover && !backed)
    // The rear of a gun plug is forward of the recessed pod wall.
    support(
      (f) =>
        cover(
          f,
          { ...emptyCover, width: podFace.width, height: podFace.height },
          podFace.front,
        ),
      { ...rest, origin: applyFrame(rest, [0, y, 0]) },
      emptyCover.material,
    );
  const reach = front(rest, [0, y, 0]);
  if (reach !== undefined) mesh = gun(style, recessed, reach);
  weapons.push(place(mesh, rest, [0, y, 0]));
  return { supports, weapons };
}
