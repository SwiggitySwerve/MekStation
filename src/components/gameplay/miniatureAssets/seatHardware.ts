/**
 * Fit a disclosed seat's hardware in local coordinates before applying the
 * artist's rest frame. This path does not change approved stock assemblies.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import {
  isArmLocation,
  isLegLocation,
} from '@/types/construction/mechConfigHelpers';

import type { IFrame } from '../miniatureHierarchy/frames';
import type {
  IEmptyCoverSpec,
  IPodFace,
  ISeatHardpoint,
  ISeatSaddle,
} from '../miniatureHierarchy/hardpoints';
import type { Sculpt } from '../miniatureWorkshop/sculpture/sculpt';
import type { IMiniatureSurface } from './format';
import type { ModuleStyle } from './weapons';

import { applyFrame } from '../miniatureHierarchy/frames';
import { MechPartMaterial as M } from '../tabletop/mechKitParts';
import { groupBounds } from './surfaces';
import {
  MountLevel,
  sculpt,
  surfaces,
  transformByFrame,
} from './weaponGeometry';
import { sculptModule } from './weapons';
import { BodyRegion, isLauncherStyle, podFaceGrid } from './weapons/layout';
import { face } from './weapons/racks';

/** Keep each weapon separate from its support until the final material
 * merge. This also lets mesh checks verify that every gun is connected. */
interface ISeatHardware {
  readonly supports: IMiniatureSurface[];
  readonly weapons: IMiniatureSurface[][];
}

function cover(f: Sculpt, spec: IEmptyCoverSpec, front: number) {
  const { width, height, depth, material } = spec;
  const edge = Math.min(0.06, width * 0.15, depth * 0.15, height * 0.15);
  f.block(
    'cover',
    material ?? M.Armor,
    [0, front - depth / 2, 0],
    [width, depth, height],
    edge,
    0.08,
  );
}

/** Keep the reviewed contact surface against the forearm. Extend the
 * saddle in to the bore axis so it also supports a narrower replacement. */
function saddle(f: Sculpt, { center, size }: ISeatSaddle) {
  const [x, y, z] = center;
  const [w, d, h] = size;
  const edge = x + (Math.sign(x) * w) / 2;
  f.block(
    'saddle',
    M.Frame,
    [edge / 2, y, z],
    [Math.abs(edge), d, h],
    0.06,
    0.05,
  );
}

/** The pod already provides the launcher box. A plate replaces its face.
 * The core must reach the armor even with tiny, shallow tube openings. */
function launcher(
  f: Sculpt,
  style: ModuleStyle,
  seat: ISeatHardpoint,
  pod: IPodFace,
) {
  const region = isArmLocation(seat.location)
    ? BodyRegion.Arm
    : isLegLocation(seat.location)
      ? BodyRegion.Leg
      : BodyRegion.Torso;
  const { width, height, front } = pod;
  const { openings, columns } = podFaceGrid(style, region, width, height);
  // Scale the rim with very narrow cells so it never closes the bores.
  const scale = Math.min(1, width, height);
  const plate =
    scale === 1 ? f : f.map('rim', ([x, y, z]) => [x * scale, y, z * scale]);
  face(
    plate,
    openings,
    columns,
    width / scale,
    height / scale,
    front,
    false,
    seat.emptyCover?.depth,
  );
}

export function seatHardware(
  seat: ISeatHardpoint,
  styles: readonly ModuleStyle[],
  level: MountLevel,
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
    if (emptyCover) {
      const spec = podFace
        ? { ...emptyCover, width: podFace.width, height: podFace.height }
        : emptyCover;
      support((f) => cover(f, spec, podFace?.front ?? spec.depth), rest);
    }
    return { supports, weapons };
  }

  const cradle = seat.saddle;
  if (cradle) support((f) => saddle(f, cradle), rest);

  // A shared plug has room for one full-size module. Align smaller copies
  // along local right (local up on a side saddle), preserving the bore axis.
  const axis = seat.saddle ? 2 : 0;
  const modules = styles.map((style) => {
    if (podFace && isLauncherStyle(style)) return { style, podFace };
    const mesh = build((f) => sculptModule(f, style));
    const { lo, hi } = groupBounds(mesh, seat.group);
    // Include asymmetric housings and sights on either side of the bore.
    const span = (index: 0 | 2) => 2 * Math.max(-lo[index], hi[index]);
    return { mesh, span: span(axis), height: span(2), reach: hi[1] };
  });
  const room = podFace?.width ?? Math.max(...modules.map((m) => m.span ?? 0));
  const width = room / styles.length;
  const gap = styles.length === 1 ? 0 : Math.min(0.22, width * 0.1);
  // A pair of narrower breeches can miss the original contact patch on
  // curved armor. Bridge the plugs with a single plate at the collar.
  const shared = !podFace && !cradle && styles.length > 1;
  const front = seat.collarFront ?? 0.2;
  if (shared) {
    const plate = {
      width: Math.max(2.8, room),
      height: 2,
      depth: 1.35,
      material: M.Frame,
    };
    support((f) => cover(f, plate, front), rest);
  }
  for (const [i, module] of modules.entries()) {
    const offset = (i - (styles.length - 1) / 2) * width;
    // Seat paired breeches just inside the plate. A short single weapon
    // needs only enough forward travel to expose the muzzle past the lip.
    const y = shared
      ? front - 0.12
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
          build((f) => launcher(f, module.style, seat, plate)),
          frame,
        ),
      );
      continue;
    }
    if (podFace && emptyCover) {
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
    const fit = Math.min(
      1,
      (width - gap) / module.span,
      podFace ? podFace.height / module.height : 1,
    );
    weapons.push(
      transformByFrame(module.mesh, { ...frame, scale: rest.scale * fit }),
    );
  }
  return { supports, weapons };
}
