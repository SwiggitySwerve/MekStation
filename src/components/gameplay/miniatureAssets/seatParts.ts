/**
 * Plates, saddles, launchers and shared casings sculpted in seat
 * coordinates.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type {
  IEmptyCoverSpec,
  IPodFace,
  ISeatHardpoint,
  ISeatSaddle,
} from '../miniatureHierarchy/hardpoints';
import type { IWeaponLayout } from '../miniatureHierarchy/weaponLayouts';
import type { Sculpt } from '../miniatureWorkshop/sculpture/sculpt';
import type { IMiniatureSurface } from './format';
import type { ModuleStyle } from './weapons';

import {
  applyFrame,
  invertFrame,
  rotation,
} from '../miniatureHierarchy/frames';
import { cutCapDepth } from '../miniatureHierarchy/hardpoints';
import { podOffset, podPanels } from '../miniatureHierarchy/podProfile';
import { MechPartMaterial as M } from '../tabletop/mechKitParts';
import { groupBounds } from './surfaces';
import { sculptModule } from './weapons';
import { podFaceGrid } from './weapons/layout';
import { launcherRegion, podCellGeometry } from './weapons/podCellGeometry';
import { cells, face } from './weapons/racks';

/** On a splayed pair, straight extrusion crosses the centerline behind
 * the lip. Compress only that inner strip, preserving the entire front rim
 * and all bore centers. The same join survives a weapon or section loss. */
export function joinedPlate(f: Sculpt, seat: ISeatHardpoint): Sculpt {
  const pod = seat.podFace;
  if (!pod?.profile?.centerSeam) return f;
  const { rest } = seat.anchor;
  const sign = Math.sign(rest.origin[0]);
  const right = rotation(rest)[0][0];
  if (sign * rest.forward[0] <= 0 || right <= 0.5) return f;
  return f.map('center-seam', ([x, y, z]) => {
    const lip = (sign * applyFrame(rest, [x, pod.front, z])[0]) / rest.scale;
    const inward = sign * rest.forward[0] * (pod.front - y);
    // Leave at least half of the original clearance. A hard clamp would
    // collapse adjacent vertices and leave degenerate triangles.
    const shift = Math.max(0, inward - lip / 2);
    return [x + (sign * shift) / right, y, z];
  });
}

export function cover(
  f: Sculpt,
  spec: IEmptyCoverSpec,
  front: number,
  profile?: IPodFace['profile'],
): void {
  const { width, height, depth, material } = spec;
  if (profile) {
    for (const [i, panel] of podPanels(profile).entries()) {
      const rows = [front - depth, front].map((y) =>
        panel.map(([x, z]) => [x, y + podOffset(profile.ramp, z), z] as const),
      );
      f.loft(i ? 'insert-upper' : 'insert', material ?? M.Armor, rows, true);
    }
    return;
  }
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
export function saddle(f: Sculpt, { center, size }: ISeatSaddle): void {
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

/** A plate set back less than this share of a tube's clear width reads as
 * flush, so it takes the armor color to keep the dark tubes visible. A third
 * is above the Orion rack that lost them (0.223), and no classic rack lies
 * between 0.313 and 0.352 of the mouth at either level. */
const FLUSH_RECESS = 1 / 3;

/** The pod already provides the launcher box. A plate replaces its face.
 * The core must reach the armor even with tiny, shallow tube openings. */
export function launcher(
  f: Sculpt,
  style: ModuleStyle,
  seat: ISeatHardpoint,
  pod: IPodFace,
): void {
  const region = launcherRegion(seat.location);
  const { width, height, front } = pod;
  if (pod.profile && seat.emptyCover) {
    const geometry = podCellGeometry(pod, seat.emptyCover.depth, style, region);
    if (!geometry)
      throw Error('No clear launcher layout for ' + seat.id + ' ' + style);
    const { plate, mouth, recess } = geometry;
    cover(
      f,
      {
        ...seat.emptyCover,
        material: recess < mouth * FLUSH_RECESS ? M.Armor : M.Frame,
        depth: seat.emptyCover.depth - recess,
      },
      front - recess,
      plate,
    );
    launcherSleeves(f, front, geometry);
    return;
  }
  const { openings, columns } = podFaceGrid(style, region, width, height);
  // Scale the rim with very narrow cells so it never closes the bores.
  const scale = Math.min(1, width, height);
  const plate =
    scale === 1 ? f : f.map('rim', ([x, y, z]) => [x * scale, y, z * scale]);
  const room =
    pod.cutCap && seat.emptyCover
      ? cutCapDepth(front, seat.emptyCover.depth)
      : undefined;
  face(
    plate,
    openings,
    columns,
    width / scale,
    height / scale,
    front,
    false,
    seat.emptyCover?.depth,
    // Allow for Float32 rounding along a steep tapered return. The outer
    // plate, heel contact and bore centers keep their measured positions.
    room === undefined
      ? undefined
      : room - Math.min(room / 2, 0.001 / seat.anchor.rest.scale),
  );
}

export function launcherSleeves(
  f: Sculpt,
  front: number,
  geometry: NonNullable<ReturnType<typeof podCellGeometry>>,
): void {
  const { diameter, depthScale, grid, plate, measured } = geometry;
  // Shearing along the bore preserves its firing direction. A rigid
  // rotation would point the entire rack along the casing normal.
  const bank = plate.ramp
    ? f.map('ramp', ([x, y, z]) => [x, y + podOffset(plate.ramp, z), z])
    : f;
  const sleeves =
    depthScale < 1
      ? bank.map('shallow', ([x, y, z]) => [
          x,
          front + (y - front) * depthScale,
          z,
        ])
      : bank;
  for (const [i, { x, z, extension = 0, maxBoreDepth }] of grid.entries()) {
    cells(sleeves.frame('well-' + i, [x, 0, z]), {
      n: 1,
      cols: 1,
      width: diameter,
      height: diameter,
      depth: front + extension,
      extension,
      corner: diameter / 2,
      boreRadius: measured?.[i].radius,
      // Clearance is in final seat units. Undo the outer sleeve's
      // axial scale so the inner wall is shortened only once.
      maxBoreDepth:
        maxBoreDepth === undefined ? undefined : maxBoreDepth / depthScale,
      boreSlope: plate.boreSlope && [
        plate.boreSlope[0] * depthScale,
        plate.boreSlope[1] * depthScale,
      ],
    });
  }
}

/** Reviewed twins can share a solid housing on the print. Keep both bore
 * centers and the full muzzle depth in the separate custom pieces. Only
 * squeeze the outer edges of the casing where the two envelopes overlap. */
export function twinHousing(
  layout: IWeaponLayout,
  build: (draw: (f: Sculpt) => void) => IMiniatureSurface[],
  seat: ISeatHardpoint,
): IMiniatureSurface[] | undefined {
  const [a, b] = layout.slots;
  if (
    layout.slots.length !== 2 ||
    a.plate ||
    b.plate ||
    a.style !== b.style ||
    a.frame.scale !== b.frame.scale ||
    a.frame.up.some((v, i) => v !== b.frame.up[i])
  )
    return;
  const delta = applyFrame(invertFrame(a.frame), b.frame.origin);
  const axis = Math.abs(delta[0]) > Math.abs(delta[2]) ? 0 : 2;
  const spacing = Math.abs(delta[axis]);
  if (
    spacing <= 0 ||
    Math.abs(delta[2 - axis]) > 1e-6 ||
    Math.abs(delta[1]) > 1e-6
  )
    return;
  const original = build((f) => sculptModule(f, a.style));
  const { lo, hi } = groupBounds(original, seat.group);
  const span = hi[axis] - lo[axis];
  if (span < spacing) return original;
  const ratio = (0.99 * spacing) / span;
  return build((f) =>
    sculptModule(
      f.map('twin', (p) => {
        const v = p[axis],
          edge = v < 0 ? -lo[axis] : hi[axis];
        const start = (edge * ratio) / 2;
        if (Math.abs(v) <= start) return p;
        const fitted =
          Math.sign(v) *
          (start + ((Math.abs(v) - start) * start) / (edge - start));
        return axis === 0 ? [fitted, p[1], p[2]] : [p[0], p[1], fitted];
      }),
      a.style,
    ),
  );
}
