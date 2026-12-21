/**
 * A pair of four-shot racks can be cast as one tilted array of eight
 * solid missile noses. Their parallel caps determine the firing direction,
 * while their staggered depths determine the slope of the armor panel.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  isPodProfile,
  podBounds,
} from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { ILauncherOutline } from './launcherOutline';
import type { rosterStatus } from './rosters';
import type { ISeatScene } from './seatProjection';
import type { IWellGraph } from './stripWellsPatch';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { roundRing } from './barrelSections';
import { peelDiagonalBank } from './diagonalSeam';
import { distance, makeSeat } from './seats';
import { removalShortfall } from './stripCandidates';
import { galleryBounds, stripMesh } from './stripMesh';
import { wellGraph, plates } from './stripWells';

export interface IDiagonalGrid {
  readonly tips: readonly Vector3[];
  readonly faces: readonly ILauncherOutline[];
  readonly center: Vector3;
  readonly radius: number;
  readonly pitch: number;
  readonly row: Vector3;
  /** Unnormalized. Dot products give the distance along +Y. */
  readonly normal: Vector3;
}

const mean = (points: readonly Vector3[]) =>
  points.reduce((p, q) => p.add(q), new Vector3()).divideScalar(points.length);

/** Fit y as a function of x and z. The backing can slope along both
 * axes while the caps themselves point straight forward. */
function gradeNormal(tips: readonly Vector3[], center: Vector3) {
  let xx = 0,
    xz = 0,
    zz = 0,
    xy = 0,
    yz = 0;
  for (const tip of tips) {
    const { x, y, z } = tip.clone().sub(center);
    xx += x * x;
    xz += x * z;
    zz += z * z;
    xy += x * y;
    yz += y * z;
  }
  const det = xx * zz - xz * xz;
  if (!(det > 0)) return;
  return new Vector3((xz * yz - zz * xy) / det, 1, (xz * xy - xx * yz) / det);
}

/** Two neighboring columns form each inferred four-well insert. Keeping
 * the original world coordinates is important on a staggered grid. */
export function diagonalGrid(
  tips: readonly Vector3[],
  radius: number,
): IDiagonalGrid | undefined {
  if (tips.length !== 8 || !(radius > 0)) return;
  const ordered = tips.slice().sort((a, b) => a.x - b.x);
  const halves = [ordered.slice(0, 4), ordered.slice(4)];
  const [a, b] = halves.map(mean);
  const center = mean(tips);
  const row = b.clone().sub(a).setY(0);
  const pitch = row.length() / 2;
  row.normalize();
  const normal = gradeNormal(tips, center);
  if (
    !normal ||
    pitch < 2.5 * radius ||
    pitch > 3 * radius ||
    Math.abs(row.z) < 0.2 ||
    Math.abs(row.z) > 0.55 ||
    normal.z <= 0
  )
    return;
  const vertical = new Vector3(-row.z, 0, row.x);
  const up = new Vector3(normal.x, 0, normal.z);
  const grade = up.length();
  if (grade < 0.3 || grade > 1) return;
  up.normalize();
  const right = new Vector3(up.z, 0, -up.x);
  const point = (p: Vector3) => [p.dot(right), p.dot(up)] as const;
  const depth = (p: Vector3) => normal.dot(p.clone().sub(center));
  const faces: ILauncherOutline[] = [];
  for (const half of halves) {
    const mid = mean(half);
    const cells = new Set<number>();
    for (const tip of half) {
      const v = tip.clone().sub(mid);
      const x = v.dot(row),
        z = v.dot(vertical);
      if (
        Math.abs(Math.abs(x) - pitch / 2) > radius / 4 ||
        Math.abs(Math.abs(z) - pitch / 2) > radius / 4 ||
        Math.abs(depth(tip)) > radius / 5
      )
        return;
      cells.add((x > 0 ? 1 : 0) + (z > 0 ? 2 : 0));
    }
    if (cells.size !== 4) return;
    const outline = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([x, z]) =>
      point(
        row
          .clone()
          .multiplyScalar(0.98 * pitch * x)
          .addScaledVector(vertical, pitch * z),
      ),
    );
    const { width, height } = podBounds(outline);
    const wells = half.map((p) => {
      const [x, z] = point(p.clone().sub(mid));
      return { x, z, radius };
    });
    // End the ramp inside the leading cell. The lip must not project beyond
    // the front row, even when a new layout moves a tube toward its edge.
    const bend = Math.min(...wells.map((w) => w.z)) + radius * 0.02;
    const origin = mid
      .clone()
      .setY(mid.y - depth(mid))
      .toArray();
    const face: ILauncherOutline = {
      frame: { origin, forward: [0, 1, 0], up: up.toArray(), scale: 1 },
      outline,
      width,
      height,
      wells,
      ramp: { bend, grade },
      projected: true,
    };
    if (!isPodProfile(face)) return;
    faces.push(face);
  }
  faces.sort(
    (a, b) => Math.abs(a.frame.origin[0]) - Math.abs(b.frame.origin[0]),
  );
  return { tips, center, normal, pitch, row, radius, faces };
}

function observeGrid(data: IWellGraph, height: number, sign: number) {
  const { mesh, points } = data;
  const disks = plates(data, 1, height).flatMap((g) => {
    if (g.normal.y < 0.99999) return [];
    const vertices = new Set(
      g.faces.flatMap((f) =>
        Array.from(mesh.indices.subarray(3 * f, 3 * f + 3)),
      ),
    );
    if (vertices.size < 12 || g.faces.length !== vertices.size - 2) return [];
    const ring = roundRing(
      Array.from(vertices, (v) => points[v]),
      Math.PI / 3,
    );
    if (
      !ring ||
      sign * ring.x <= 0 ||
      ring.radius < height * 0.005 ||
      ring.radius > height * 0.02 ||
      Math.abs(g.area / (Math.PI * ring.radius ** 2) - 1) > 0.08
    )
      return [];
    return [
      {
        tip: new Vector3(ring.x, g.d, ring.z),
        radius: ring.radius,
        shell: g.shell,
      },
    ];
  });
  if (disks.length !== 8) return;
  const { shell, radius } = disks[0];
  if (
    disks.some(
      (d) => d.shell !== shell || Math.abs(d.radius / radius - 1) > 0.02,
    )
  )
    return;
  return diagonalGrid(
    disks.map((d) => d.tip),
    disks.reduce((sum, d) => sum + d.radius, 0) / disks.length,
  );
}

/** Recovery is atomic. Neither partial mesh edits nor a different
 * launcher's count are acceptable evidence for a second rack. */
export function pairedDiagonalBank(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): { high: IStripResult; low: IStripResult } | undefined {
  if (geometry.configuration !== C.BIPED || geometry.rigid || status.issues)
    return;
  const launchers = status.weapons.filter((m) => isLauncherStyle(m.style));
  const first = launchers[0];
  const location = first?.location;
  if (
    launchers.length !== 2 ||
    (location !== L.LEFT_TORSO && location !== L.RIGHT_TORSO) ||
    launcherOpenings(first.style) !== 4 ||
    launchers.some(
      (m) =>
        m.isRearMounted !== false ||
        m.location !== location ||
        m.style !== first.style,
    ) ||
    status.weapons.filter((m) => m.location === location).length !== 2
  )
    return;
  const warning = removalShortfall(
    { location, rear: false, openings: 4 },
    0,
    2,
  );
  if (
    [high, low].some(
      (s) =>
        !s.warnings.includes(warning) ||
        s.removals.some((r) => r.location === location),
    )
  )
    return;
  const graph = wellGraph(stripMesh(high.surfaces, G.Upper));
  const { height, floor } = galleryBounds(high.surfaces);
  const grid = observeGrid(graph, height, location === L.LEFT_TORSO ? -1 : 1);
  if (
    !grid ||
    grid.tips.some((p) => p.z <= floor + (height * geometry.waist) / 100)
  )
    return;
  const fit = (raw: IStripResult, data: IWellGraph) => {
    const peeled = peelDiagonalBank(raw.surfaces, data, grid, location);
    if (!peeled) return;
    return {
      ...peeled,
      removals: [...raw.removals, ...peeled.removals],
      warnings: raw.warnings.map((w) =>
        w === warning ? 'strip-inferred:' + location + ':front:two-fours' : w,
      ),
    };
  };
  const studio = fit(high, graph);
  if (!studio) return;
  const board = fit(low, wellGraph(stripMesh(low.surfaces, G.Upper)));
  if (!board) return;
  const reference = studio.removals.slice(-2);
  if (
    board.removals
      .slice(-2)
      .every(
        (r, i) => distance(r.center, reference[i].center) < grid.radius / 3,
      )
  )
    return { high: studio, low: board };
}

/** The general fitter leaves space for a full launcher at every plug.
 * These paired inserts already define two disjoint footprints. Demand
 * a visible contact on the owning torso before reserving either seat. */
export function seatDiagonalBank(
  scene: ISeatScene,
  roots: readonly IRemoval[],
  seat: ISeatHardpoint,
  result: ISeatHardpoint[],
): boolean {
  if (
    roots.length !== 2 ||
    seat.facing !== HardpointFacing.FRONT ||
    (seat.location !== L.LEFT_TORSO && seat.location !== L.RIGHT_TORSO) ||
    roots.some(
      (r) =>
        r.kind !== 'trim' ||
        r.openings !== 4 ||
        !r.face?.projected ||
        !r.face.ramp ||
        r.face.wells?.length !== 4,
    )
  )
    return false;
  const fitted: ISeatHardpoint[] = [];
  for (const r of roots) {
    const face = r.face!;
    const { forward, up } = face.frame;
    const view = scene.along(face.frame, true);
    let nearest = 1 / view.density;
    let match;
    for (const p of view.visible.get(seat.location) ?? []) {
      const d = distance(p.at, r.center);
      if (p.section === seat.section && p.group === seat.group && d < nearest) {
        nearest = d;
        match = p;
      }
    }
    if (!match) return false;
    const scale = Math.min(
      scene.height / 50,
      Math.SQRT2 * face.wells![0].radius,
    );
    fitted.push(
      makeSeat(
        { sample: match, scale, score: 0, forward, up },
        fitted.length ? seat.id + '-2' : seat.id,
      ),
    );
  }
  result[result.indexOf(seat)] = fitted[0];
  result.push(fitted[1]);
  return true;
}
