/**
 * A side-mounted leg launcher is supported by its flank. Removing the
 * entire shell would leave the plug in midair. Keep the casing and trim
 * only its bored nose after both meshes agree on the actual tube row.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { effectiveSection } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IStripMesh } from './stripMesh';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { trimProtrusion } from '../mounts/trim';
import { isTrimError } from '../mounts/trimTypes';
import { barrelFaces, firstHit } from './barrelAxis';
import { components, intact } from './bayComponents';
import { legLauncherLip, type ILauncherOutline } from './launcherOutline';
import { distance } from './seats';
import { winding } from './shellWinding';
import { removalShortfall } from './stripCandidates';
import { galleryBounds, StripEdits, stripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { wellGraph } from './stripWells';

type Stock = ReturnType<typeof rosterStatus>;
type Shell = IStripMesh['shells'][number];
interface IRequest {
  location: L;
  openings: number;
  warning: string;
}
interface IBank {
  triangles: ReturnType<typeof barrelFaces>;
  shell: Shell;
  face: ILauncherOutline;
  reach: number;
}

function requests(stock: Stock, geometry: IGalleryGeometry) {
  const targets: IRequest[] = [];
  for (const location of [L.LEFT_LEG, L.RIGHT_LEG]) {
    const local = stock.weapons.filter((w) => w.location === location);
    if (!local.length) continue;
    const [weapon] = local;
    if (
      local.length !== 1 ||
      weapon.isRearMounted ||
      !isLauncherStyle(weapon.style) ||
      !geometry.sections.includes(effectiveSection(undefined, location)!)
    )
      return;
    const openings = launcherOpenings(weapon.style);
    if (openings !== 2 && openings !== 4) return;
    targets.push({
      location,
      openings,
      warning: removalShortfall({ location, rear: false, openings }, 0, 1),
    });
  }
  return targets;
}

function measure(
  mesh: IStripMesh,
  shell: Shell,
  openings: number,
): IBank | undefined {
  const face = legLauncherLip(mesh, shell.id, openings);
  if (!face?.wells || face.height < 1.5 * face.width) return;
  const { frame, wells } = face;
  const inward = new Vector3(...frame.forward).negate();
  const triangles = barrelFaces(mesh, { kind: 'shell', shell: shell.id }, 1);
  const depths = wells.map(({ x, z }) =>
    firstHit(
      new Ray(new Vector3(...applyFrame(frame, [x, 0, z])), inward),
      triangles,
    ),
  );
  const depth = Math.max(...depths);
  const radius = Math.min(...wells.map((w) => w.radius));
  if (
    depth < radius / 2 ||
    depth > radius * 2 ||
    Math.min(...depths) < 0.85 * depth ||
    wells.some((w) => w.radius > 1.4 * radius)
  )
    return;
  // A sliver at the bottom of a recess can otherwise perforate the cap.
  return { shell, face, triangles, reach: depth + radius * 0.1 };
}

/** A simplified mouth can be pinched along one edge. Test a common ray
 * through each pair of independently observed openings on both originals.
 * Neither a blank cap nor a shifted row can inherit the detailed face. */
function sameRow(a: IBank, b: IBank) {
  const x = a.face,
    y = b.face;
  const tolerance = Math.min(...x.wells!.map((w) => w.radius));
  if (
    distance(x.frame.forward, y.frame.forward) > 0.01 ||
    distance(x.frame.origin, y.frame.origin) > tolerance / 2 ||
    Math.abs(x.width - y.width) > tolerance ||
    Math.abs(x.height - y.height) > tolerance ||
    Math.abs(a.reach - b.reach) > tolerance / 4
  )
    return false;
  const ordered = (face: ILauncherOutline) =>
    [...face.wells!].sort((p, q) => p.z - q.z);
  const low = ordered(y);
  const direction = new Vector3(...x.frame.forward);
  const ray = new Ray(new Vector3(), direction.clone().negate());
  return ordered(x).every(({ x: u, z: v, radius }, i) => {
    const other = low[i];
    const fine = new Vector3(...applyFrame(x.frame, [u, 0, v]));
    const coarse = new Vector3(...applyFrame(y.frame, [other.x, 0, other.z]));
    if (
      Math.abs(radius - other.radius) >= tolerance / 4 ||
      fine.distanceTo(coarse) >= radius * 0.6
    )
      return false;
    ray.origin.copy(fine).lerp(coarse, 0.5).addScaledVector(direction, radius);
    return [a, b].every(({ triangles, reach }) => {
      const depth = firstHit(ray, triangles) - radius;
      return depth > reach * 0.7 && depth < reach * 1.1;
    });
  });
}

/** Some rows contain paired internal divider sheets. Their free edges
 * cross the cut, but each sheet joins a complete sealed casing along a
 * three-face seam. Reject a loose fragment, exterior part or open casing. */
function housing(mesh: IStripMesh, { shell, face, reach }: IBank) {
  const graph = wellGraph(mesh);
  const [caseWall, ...webs] = components(graph)
    .filter((p) => mesh.shellByTriangle[p.triangles[0]] === shell.id)
    .sort((a, b) => b.triangles.length - a.triangles.length);
  const wall = {
    ...shell,
    triangles: caseWall.triangles.sort((a, b) => a - b),
  };
  if (!winding(mesh, wall).closed) return;
  if (!webs.length) return { mesh, dividers: [] as number[] };
  if (webs.length !== 2 * (face.wells!.length - 1)) return;
  const local = invertFrame(face.frame);
  for (const web of webs) {
    if (!caseWall.box.containsBox(web.box)) return;
    const points = [...web.vertices].map((v) =>
      applyFrame(local, graph.points[v].toArray()),
    );
    const zs = points.map((p) => p[2]);
    if (
      Math.max(...zs) - Math.min(...zs) >= reach ||
      points.some(
        ([x, y, z]) =>
          Math.abs(x) > face.width / 2 ||
          y > 0 ||
          Math.abs(z) > face.height / 2,
      ) ||
      !points.some(([, y]) => y < -reach) ||
      [...web.vertices].filter((v) => caseWall.vertices.has(v)).length < 2
    )
      return;
  }
  const dividers = webs.flatMap((p) => p.triangles);
  if (!intact(graph, new Set(dividers))) return;
  const shells = mesh.shells.map((s) => (s === shell ? wall : s));
  return { mesh: { ...mesh, shells }, dividers };
}

function strip(
  input: IStripResult,
  wanted: IRequest[],
  reference?: readonly IBank[],
) {
  const { surfaces } = input;
  const { height, floor, lower } = galleryBounds(surfaces);
  const mesh = stripMesh(surfaces, G.Lower);
  const contacts = new ShellContacts(mesh);
  const edits = new StripEdits(mesh);
  const additions: IRemoval[] = [];
  const banks: IBank[] = [];
  for (const [i, { location, openings }] of wanted.entries()) {
    const sign = location === L.LEFT_LEG ? -1 : 1;
    const candidates: IBank[] = [];
    for (const shell of mesh.shells) {
      const { lo, hi } = shell;
      if (
        sign * lo[0] <= 0 ||
        sign * hi[0] <= 0 ||
        lo[2] < floor + height * 0.15 ||
        hi[2] >= lower.hi[2] ||
        hi[2] - lo[2] <= hi[0] - lo[0] ||
        hi[1] - lo[1] < hi[0] - lo[0]
      )
        continue;
      const bank = measure(mesh, shell, openings);
      if (bank) candidates.push(bank);
    }
    if (candidates.length !== 1) return;
    const [bank] = candidates;
    const { shell, face, reach } = bank;
    if (
      (reference && !sameRow(reference[i], bank)) ||
      !contacts.neighbors(shell.id).some((id) => {
        const { lo, hi } = mesh.shells[id];
        return (
          sign * (lo[0] + hi[0]) > 0 &&
          sign * (lo[0] + hi[0]) < sign * (shell.lo[0] + shell.hi[0])
        );
      })
    )
      return;
    const solid = housing(mesh, bank);
    if (!solid) return;
    const center = applyFrame(face.frame, [0, -reach, 0]);
    try {
      const trim = trimProtrusion(solid.mesh, {
        shell: shell.id,
        box: shell,
        plane: { point: center, normal: face.frame.forward },
      });
      if (
        trim.caps.length !== 1 ||
        trim.caps[0].loops !== 1 ||
        trim.pieces.length !== 1 ||
        !trim.removed.length ||
        !edits.trim({ ...trim, removed: [...trim.removed, ...solid.dividers] })
      )
        return;
      additions.push({
        location,
        rear: false,
        openings,
        kind: 'trim',
        legCassette: true,
        center,
        face,
        reach,
        width: face.width,
        height: face.height,
        capTriangles: trim.capTriangles,
        removedTriangles:
          trim.removed.length + trim.clipped.length + solid.dividers.length,
      });
      banks.push(bank);
    } catch (error) {
      if (!isTrimError(error)) throw error;
      return;
    }
  }
  return {
    banks,
    result: {
      surfaces: edits.apply(surfaces),
      removals: [...input.removals, ...additions],
      warnings: input.warnings.filter(
        (w) => !wanted.some((t) => t.warning === w),
      ),
    },
  };
}

export function pairedLegLaunchers(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: Stock,
): { high: IStripResult; low: IStripResult } | undefined {
  if (geometry.rigid || geometry.configuration !== C.BIPED || status.issues)
    return;
  const wanted = requests(status, geometry);
  if (
    !wanted?.length ||
    ![high, low].every((input) =>
      wanted.every(
        (t) =>
          input.warnings.includes(t.warning) &&
          !input.removals.some((r) => r.location === t.location),
      ),
    )
  )
    return;
  const studio = strip(high, wanted);
  const board = studio && strip(low, wanted, studio.banks);
  if (studio && board) return { high: studio.result, low: board.result };
}
