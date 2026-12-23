/**
 * Keep a protected head optic on the print. Its exposed end can still
 * locate a preview weapon without placing a second gun in the visor.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  inBounds,
  signedDist,
} from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  HEEL_INSET,
  type ISeatHardpoint,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { planeFrame } from '@/components/gameplay/miniatureHierarchy/planarClip';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IGalleryPrint } from './selection';
import type { IStripResult } from './types';

import { crosses } from '../mounts/checks';
import { barrelAxis, retainedLensAxis, type IBarrelAxis } from './barrelAxis';
import { barrelAxesAgree } from './barrels';
import { roundRing } from './barrelSections';
import { recessedDomeOptic } from './recessedDomeOptic';
import { retainedNozzle } from './retainedNozzle';
import {
  barrelShape,
  frontFace,
  supported,
  type ICandidate,
} from './stripCandidates';
import { acrossVisor, underVisor, visibleLens } from './stripChin';
import {
  galleryBounds,
  galleryEyes,
  stripMesh,
  type IStripMesh,
} from './stripMesh';
import { attachedOnlyTo, shellTree } from './stripShellGeometry';
import { repeatedHeadOptic } from './translatedOptic';

type Eye = ReturnType<typeof galleryEyes>['eye'];
type HeadFamily = 'laser' | 'ppc' | 'flamer';

export interface IHeadOptic extends IBarrelAxis {
  readonly group: G;
  /** A recessed lens mounts on its floor, behind the measured rim. */
  readonly recessed?: true;
}

export function retainedHeadOptic(
  { surfaces, removals, warnings }: IStripResult,
  family: HeadFamily = 'laser',
): IHeadOptic | undefined {
  if (
    !warnings.includes(`strip-unresolved:${L.HEAD}:front:0/1`) ||
    removals.some((r) => r.location === L.HEAD && !r.rear)
  )
    return;
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  if (!eye.has) return;
  const { height } = galleryBounds(surfaces);
  const mesh = stripMesh(surfaces, headGroup);
  if (family === 'flamer') return retainedNozzle(mesh, eye, height);
  const separate = observeOptic(mesh, eye, height, family);
  if (separate || family !== 'laser') return separate;
  return recessedDomeOptic(mesh, eye, height);
}

/** A chin socket can cross the helmet paint boundary. Its paint seam
 * adds vertices inside the floor and along the chords of the rim. Fit
 * only the original corners, requiring two complete, coaxial rings. */
function recessedChin(
  mesh: IStripMesh,
  lens: ICandidate,
): IHeadOptic | undefined {
  const shell = mesh.shells[lens.shell];
  const helmet = new Set<number>(),
    armor = new Set<number>();
  for (const face of shell.triangles) {
    const paint = mesh.materialByTriangle[face];
    if (paint !== M.Armor && paint !== M.Helmet) return;
    const ids = paint === M.Helmet ? helmet : armor;
    for (let j = 0; j < 3; j++) ids.add(mesh.indices[3 * face + j]);
  }
  if (!helmet.size || !armor.size) return;
  const points = Array.from(new Set([...helmet, ...armor]))
    .filter((id) => !helmet.has(id) || !armor.has(id))
    .map((id) => new Vector3().fromArray(mesh.positions, 3 * id));
  const tolerance = lens.width * 0.0001;
  const ring = (y: number) => {
    const layer = points.filter((p) => Math.abs(p.y - y) < tolerance);
    if (layer.length >= 5) return roundRing(layer, Math.PI * 0.85);
  };
  const end = shell.hi[1];
  const rim = ring(end);
  if (!rim) return;
  const hit = frontFace(mesh, undefined, rim.x, rim.z, 1);
  if (hit.shell !== shell.id || hit.depth <= lens.center[1]) return;
  const floor = ring(hit.depth);
  const reach = end - hit.depth;
  if (
    !floor ||
    Math.hypot(rim.x - floor.x, rim.z - floor.z) > rim.radius * 0.01 ||
    floor.radius < rim.radius * 0.55 ||
    floor.radius > rim.radius * 0.9 ||
    reach < floor.radius * 0.1 ||
    reach > floor.radius ||
    !visibleLens(
      mesh,
      {
        ...lens,
        center: [floor.x, hit.depth, floor.z],
        width: 2 * rim.radius,
        height: 2 * rim.radius,
      },
      undefined,
      [0.2, (Math.SQRT1_2 * floor.radius) / (2 * rim.radius)],
    )
  )
    return;
  return {
    group: mesh.group,
    frame: {
      origin: [floor.x, end, floor.z],
      forward: [0, 1, 0],
      up: [0, 0, 1],
      scale: 1,
    },
    width: 2 * floor.radius,
    height: 2 * floor.radius,
    reach,
    recessed: true,
  };
}

/** A crest can hold the front of a lens while its shaft passes through
 * the glass-bearing helmet halves. Require all three pieces to touch.
 * The chin variant seats directly in the glass-bearing shell instead. */
function observeOptic(
  mesh: IStripMesh,
  eye: Eye,
  height: number,
  family: HeadFamily = 'laser',
): IHeadOptic | undefined {
  const candidates = mesh.shells.flatMap(({ id, lo, hi }) => {
    const piece = { kind: 'shell' as const, shell: id, lo, hi };
    const brow =
      lo[2] > eye.hi[2] &&
      lo[2] - eye.hi[2] < hi[2] - lo[2] &&
      acrossVisor(eye, lo[0], hi[0]);
    return hi[1] > eye.hi[1] &&
      (brow || underVisor(eye, height, lo[0], hi[0], (lo[2] + hi[2]) / 2)) &&
      barrelShape(piece, height)
      ? [piece]
      : [];
  });
  if (candidates.length !== 1) return;
  const lens = supported(mesh, candidates[0], 1, height, family === 'ppc');
  if (lens?.support === undefined || lens.center[1] <= eye.hi[1]) return;
  const brow = lens.lo[2] > eye.hi[2];
  const backing = mesh.shells[lens.support];
  const glass = mesh.shells.filter((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  if (family === 'ppc') {
    if (
      lens.hi[2] >= eye.lo[2] ||
      !glass.includes(backing) ||
      !crosses(shellTree(mesh, lens.shell), shellTree(mesh, backing.id))
    )
      return;
    return recessedChin(mesh, lens);
  }
  const contacts = [lens.support];
  if (brow) {
    if (
      backing.lo[2] <= eye.hi[2] ||
      !backing.triangles.some((t) => mesh.materialByTriangle[t] === M.Helmet) ||
      glass.length !== 2
    )
      return;
    const crest = shellTree(mesh, backing.id);
    if (!glass.every((s) => crosses(crest, shellTree(mesh, s.id)))) return;
    contacts.push(...glass.map((s) => s.id));
  } else if (!glass.includes(backing)) return;
  const axis = retainedLensAxis(mesh, lens);
  if (
    !axis ||
    axis.reach >=
      (brow ? axis.height : Math.min(axis.width, axis.height)) / 2 ||
    (brow
      ? axis.frame.origin[2] - axis.height / 2 <= eye.hi[2]
      : axis.frame.origin[2] + axis.height / 2 >= eye.lo[2]) ||
    !visibleLens(
      mesh,
      {
        ...lens,
        center: axis.frame.origin,
        width: axis.width,
        height: axis.height,
      },
      undefined,
      [0.2, Math.SQRT1_2 / 2],
    ) ||
    !attachedOnlyTo(mesh, mesh.shells[lens.shell], contacts)
  )
    return;
  return { ...axis, group: mesh.group };
}

export function singleHeadWeapon(
  loadout: readonly IMiniatureMount[],
): HeadFamily | undefined {
  let weapon: HeadFamily | undefined;
  for (const mount of loadout) {
    if (
      mount.isRearMounted ||
      (mount.location !== L.HEAD && mount.location !== L.CENTER_TORSO)
    )
      continue;
    const style = weaponModuleStyle(mount);
    if (!style) continue;
    const { family } = parseStyle(style);
    if (
      weapon ||
      mount.location !== L.HEAD ||
      (family !== 'laser' && family !== 'ppc' && family !== 'flamer')
    )
      return;
    weapon = family;
  }
  return weapon;
}

/** Simplifying the helmet can turn a shallow temple fin into a single
 * apparent barrel. Leave it alone if the crest actually carries the lens. */
export function isHelmetFin(
  mesh: IStripMesh,
  eye: Eye,
  height: number,
  piece: ICandidate,
  loadout: readonly IMiniatureMount[],
): boolean {
  if (
    !eye.has ||
    piece.kind !== 'shell' ||
    piece.insert !== undefined ||
    piece.lo[2] <= eye.hi[2] ||
    piece.hi[1] >= eye.hi[1] ||
    !(piece.lo[0] > eye.hi[0] || piece.hi[0] < eye.lo[0]) ||
    piece.reach >= Math.min(piece.width, piece.height) / 2 ||
    singleHeadWeapon(loadout) !== 'laser' ||
    barrelAxis(mesh, piece, 1)
  )
    return false;
  const optic = observeOptic(mesh, eye, height);
  return !!optic && optic.frame.origin[2] > eye.hi[2];
}

/** A repeated shaft must be distinguished from the paired torso gun.
 * Otherwise require a single head weapon with no competing chest weapon.
 * Neither observation counts as a removal. */
export function pairedHeadOptic(print: IGalleryPrint): IHeadOptic | undefined {
  const { studio, board, score, stock, stockId } = print;
  if (!score.identified || score.paired >= score.requested) return;
  const repeated = repeatedHeadOptic(print);
  if (repeated) return repeated;
  const row = stock.find((r) => r.id === stockId);
  if (!row || row.status.issues) return;
  const family = singleHeadWeapon(row.roster.loadout);
  if (!family) return;
  const a = retainedHeadOptic(studio.strip, family);
  const b = a && retainedHeadOptic(board.strip, family);
  if (a && b && a.group === b.group && barrelAxesAgree(a, b)) return a;
}

/** Keep the module inside the existing round lens. The largest inscribed
 * rectangle has the ellipse's dimensions divided by sqrt(2). Show only
 * a shallow tip beyond the optic and leave its printed housing intact. */
export function fitHeadOptic(
  seats: readonly ISeatHardpoint[],
  cuts: readonly ISectionCut[],
  lens?: IHeadOptic,
): readonly ISeatHardpoint[] {
  if (!lens) return seats;
  const { frame, group } = lens;
  const head = cuts.find(
    (cut) => cut.section === S.HEAD && cut.group === group,
  );
  if (!head) return seats;
  const plane = planeFrame(head.plane.point, head.plane.normal);
  const width = lens.width * Math.SQRT1_2;
  const height = lens.height * Math.SQRT1_2;
  const recess = lens.recessed ? lens.reach : 0;
  // The lens can be the frontmost point of an entire head shell. Test
  // the four corners on its own mounting plane, including yaw and pitch.
  for (const x of [-width / 2, width / 2])
    for (const z of [-height / 2, height / 2]) {
      const point = applyFrame(frame, [x, -recess, z]);
      if (
        signedDist(...point, plane) <= 0 ||
        (head.bounds && !inBounds(...point, head.bounds))
      )
        return seats;
    }
  return seats.map((seat) => {
    if (
      seat.location !== L.HEAD ||
      seat.facing !== HardpointFacing.FRONT ||
      seat.group !== group ||
      seat.barrelFit ||
      seat.podFace
    )
      return seat;
    const scale = seat.anchor.rest.scale;
    const origin = applyFrame(frame, [0, -HEEL_INSET * scale - recess, 0]);
    const rest = { ...frame, origin, scale };
    const front = HEEL_INSET + (recess + lens.reach / 2) / scale;
    return {
      ...seat,
      anchor: { ...seat.anchor, rest },
      // The print's own lens ends here, so its gun does too.
      muzzle: front * scale,
      barrelFit: {
        width: width / scale,
        height: height / scale,
        front,
        estimated: true,
      },
    };
  });
}
