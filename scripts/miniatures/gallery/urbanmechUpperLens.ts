/**
 * The MetroMech prints carry two identical lenses on the left arm for the
 * single stock laser. Seat that laser in the upper printed lens rather than
 * on the divider between them (owner ruling, 2026-12-20), and cover the
 * trimmed socket below it with an armour plate (owner ruling, 2026-12-21).
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MountLevel,
  sculpt,
  surfaces,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { sculptModule } from '@/components/gameplay/miniatureAssets/weapons';
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { gunFactors } from '@/components/gameplay/miniatureAssets/weaponSize';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  cross,
  dot,
  type FrameVec3,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IArmOptic, pairedArmOptics } from './pairedArmOptics';
import type { IGalleryPrint } from './selection';

type Preview = ReturnType<typeof pairedArmOptics>;
type Level = IGalleryPrint['studio'];

export function urbanmechUpperLens(
  assetId: string,
  optic: IArmOptic | undefined,
): IArmOptic | undefined {
  if (!optic || !assetId.startsWith('urbanmech-metro-')) return optic;
  const [upper] = optic.studioTips;
  const { origin, forward } = optic.frame;
  // Keep the seat on the trimmed insert face behind the chosen lens.
  const face = origin[1] - optic.reach * forward[1];
  return {
    ...optic,
    frame: { ...optic.frame, origin: upper },
    reach: (upper[1] - face) / forward[1],
  };
}

type Mesh = { positions: number[]; normals: number[]; indices: number[] };

const sub = (a: FrameVec3, b: FrameVec3): FrameVec3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];

/** One flat-shaded convex face, fanned and wound to face `normal`. */
function facet(out: Mesh, corners: readonly FrameVec3[], normal: FrameVec3) {
  const [a, b, c] = corners;
  const turn = dot(cross(sub(b, a), sub(c, a)), normal);
  const base = out.positions.length / 3;
  for (const corner of turn > 0 ? corners : [...corners].reverse()) {
    out.positions.push(...corner);
    out.normals.push(...normal);
  }
  for (let k = 2; k < corners.length; k++)
    out.indices.push(base, base + k - 1, base + k);
}

interface IStockGuns {
  readonly loadouts: readonly (readonly IMiniatureMount[])[];
  readonly tonnage: number;
}

/** How far the stock gun housings reach below the lens axis. Launchers
 * use separate mounts and do not determine the plate height. */
function lowestHousing(
  assetId: string,
  { loadouts, tonnage }: IStockGuns,
  { location }: IArmOptic,
  level: MountLevel,
): number {
  const styles = new Set(
    loadouts
      .flat()
      .filter((m) => m.location === location && !m.isRearMounted)
      .map(weaponModuleStyle),
  );
  // Keep one plate on the Metro 1 print even when a scoped gallery run
  // omits the UM-R96. Its Small X-Pulse Laser reaches lowest over the cap.
  if (assetId === 'urbanmech-metro-1') styles.add('pulse.x-pulse.s1');
  let low = 0;
  for (const style of styles) {
    if (!style || isLauncherStyle(style)) continue;
    const { lo } = groupBounds(
      surfaces(sculpt(level, (f) => sculptModule(f, style))),
      G.Upper,
    );
    low = Math.min(low, lo[2] * gunFactors(style, { tonnage }).across);
  }
  return low;
}

/** The armour plate fills the old lower lens bay: as wide as the trimmed
 * cap, from the cap's foot to just under the lowest stock gun, with its
 * back sunk into the cap and its face on the plane through both lens
 * apices, where the laser's muzzle also ends. Its lower corners take the
 * lens bezels' chamfer, about a quarter of the lens width. */
function plated(
  level: Level,
  optic: IArmOptic,
  housing: number,
): Level | undefined {
  const { origin, forward: f, up: u } = optic.frame;
  const { height } = optic;
  const face = origin[1] - optic.reach * f[1];
  let left = Infinity,
    right = -Infinity,
    bottom = Infinity;
  for (const { group, material, positions: p } of level.strip.surfaces) {
    if (group !== G.Upper || material !== M.Frame) continue;
    for (let i = 0; i < p.length; i += 3) {
      const [x, y, z] = [p[i], p[i + 1], p[i + 2]];
      if (
        Math.abs(y - face) > height * 0.001 ||
        Math.abs(x - origin[0]) > height ||
        Math.abs(z - origin[2]) > height * 4
      )
        continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      bottom = Math.min(
        bottom,
        (y - origin[1]) * u[1] + (z - origin[2]) * u[2],
      );
    }
  }
  const top = Math.min(-height / 2, housing) - height / 50;
  const b = height / 4;
  // The top edge meets the gun, so a wide chamfer would bare the socket.
  const edge = height / 40;
  if (!(left < origin[0] - b && right > origin[0] + b && bottom < top - 2 * b))
    return;
  const outline: [number, number][] = [
    [left + b, bottom],
    [right - b, bottom],
    [right, bottom + b],
    [right, top - edge],
    [right - edge, top],
    [left + edge, top],
    [left, top - edge],
    [left, bottom + b],
  ];
  const back = face - height / 100;
  const front = outline.map(
    ([x, a]): FrameVec3 => [x, origin[1] + a * u[1], origin[2] + a * u[2]],
  );
  const rear = front.map(([x, y, z]): FrameVec3 => {
    const t = (y - back) / f[1];
    return [x, y - t * f[1], z - t * f[2]];
  });
  const mesh: Mesh = { positions: [], normals: [], indices: [] };
  facet(mesh, front, f);
  facet(mesh, rear, [0, -1, 0]);
  const share = 1 / front.length;
  const middle = front.reduce<FrameVec3>(
    (m, p) => [m[0] + p[0] * share, m[1] + p[1] * share, m[2] + p[2] * share],
    [0, 0, 0],
  );
  front.forEach((p, k) => {
    const q = front[(k + 1) % front.length];
    const n = cross(sub(q, p), f);
    // Each side contains an outline edge and the forward axis.
    const scale = (dot(n, sub(p, middle)) > 0 ? 1 : -1) / Math.hypot(...n);
    facet(
      mesh,
      [p, q, rear[(k + 1) % front.length], rear[k]],
      [n[0] * scale, n[1] * scale, n[2] * scale],
    );
  });
  const plate: IMiniatureSurface = {
    group: G.Upper,
    material: M.Armor,
    positions: Float32Array.from(mesh.positions),
    normals: Float32Array.from(mesh.normals),
    indices: Uint32Array.from(mesh.indices),
  };
  const { strip } = level;
  return {
    ...level,
    strip: { ...strip, surfaces: [...strip.surfaces, plate] },
  };
}

export function urbanmechLensPlate(
  assetId: string,
  preview: Preview,
  guns: IStockGuns,
): Preview {
  const optic = preview && urbanmechUpperLens(assetId, preview.optic);
  if (!preview || !optic || optic === preview.optic) return preview;
  const [studio, board] = [MountLevel.Studio, MountLevel.Board].map((level) =>
    plated(preview[level], optic, lowestHousing(assetId, guns, optic, level)),
  );
  return studio && board ? { ...preview, studio, board } : preview;
}
