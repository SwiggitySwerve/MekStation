/**
 * A converted cockpit mask can paint a real barrel and lens. An independent
 * unpainted barrel must repeat that exact shape on the same artist print.
 * The observation alone warrants only a preview on the intact opening.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IHeadOptic } from './retainedHeadOptic';
import type { rosterStatus } from './rosters';
import type { IGalleryPrint } from './selection';
import type { IGalleryGeometry } from './types';

import { barrelAxis, type IBarrelAxis } from './barrelAxis';
import { barrelAxesAgree } from './barrels';
import { sleeve } from './lightCannons';
import { shaftAperture } from './shaftAperture';
import { matchesShaftTwin } from './shaftTwin';
import {
  barrelShape,
  frontFace,
  removalShortfall,
  supported,
  type ICandidate,
} from './stripCandidates';
import { acrossVisor, visibleLens } from './stripChin';
import {
  galleryBounds,
  galleryEyes,
  stripMesh,
  type IStripMesh,
} from './stripMesh';
import { shellWitness, witnessedShell } from './stripShellGeometry';

type Status = ReturnType<typeof rosterStatus>;
type Shell = IStripMesh['shells'][number];

export function tieredPulse(
  geometry: IGalleryGeometry,
  status: Status,
): boolean {
  return (
    !geometry.rigid &&
    geometry.configuration === C.BIPED &&
    !status.issues &&
    status.weapons.length === 4 &&
    [
      [L.LEFT_ARM, 'laser.er.s2'],
      [L.RIGHT_ARM, 'laser.er.s2'],
      [L.HEAD, 'laser.er.s1'],
      [L.CENTER_TORSO, 'pulse.x-pulse.s3'],
    ].every(([location, style]) =>
      status.weapons.some(
        (w) => w.location === location && !w.isRearMounted && w.style === style,
      ),
    )
  );
}

export function paintedTwin(
  mesh: IStripMesh,
  reference: Shell,
  studio: boolean,
): Shell | undefined {
  const twins = mesh.shells.filter(
    (s) =>
      s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye) &&
      matchesShaftTwin(mesh, s, reference, studio),
  );
  if (twins.length === 1) return twins[0];
}

function observe(level: IGalleryPrint['studio'], location: L, studio: boolean) {
  const { original, strip, paired } = level;
  const witness = strip.removals.filter(
    (r) => r.location === location && !r.rear,
  );
  if (
    witness.length !== 1 ||
    witness[0].kind !== 'shell' ||
    !paired.some((r) => r.location === location && r.axis) ||
    strip.removals.some((r) => r.location === L.HEAD) ||
    !strip.warnings.includes(
      removalShortfall({ location: L.HEAD, rear: false }, 0, 1),
    )
  )
    return;
  const { eye, headGroup } = galleryEyes(original, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const { height } = galleryBounds(original),
    mesh = stripMesh(original, G.Upper);
  const template = sleeve(mesh, witness[0], height);
  if (!template) return;
  const part = paintedTwin(mesh, mesh.shells[template.shell], studio);
  if (
    !part ||
    !acrossVisor(eye, part.lo[0], part.hi[0]) ||
    !witnessedShell(stripMesh(strip.surfaces, G.Upper), shellWitness(part))
  )
    return;
  return measurePaintedShaft(mesh, part, height, location);
}

/** Measure the shaft and its glass-bearing support without editing either. */
export function measurePaintedShaft(
  mesh: IStripMesh,
  part: Shell,
  height: number,
  location: L,
):
  | {
      axis: IBarrelAxis;
      seat: ICandidate;
      aperture?: ReturnType<typeof shaftAperture>;
    }
  | undefined {
  const piece = {
    kind: 'shell' as const,
    shell: part.id,
    lo: part.lo,
    hi: part.hi,
  };
  if (!barrelShape(piece, height)) return;
  const seat = supported(mesh, piece, 1, height, true);
  if (
    seat?.support === undefined ||
    !mesh.shells[seat.support].triangles.some(
      (t) => mesh.materialByTriangle[t] === M.Eye,
    )
  )
    return;
  // Read this shaft alone, without changing the protected mask used for
  // edits. The exposed center must be a real, unobstructed non-glass tip.
  const protectedFaces = new Set(mesh.protectedFaces);
  for (const t of part.triangles) protectedFaces.delete(t);
  const axis = barrelAxis({ ...mesh, protectedFaces }, seat, 1);
  if (!axis) return;
  const [x, , z] = axis.frame.origin;
  const hit = frontFace(mesh, undefined, x, z, 1);
  if (
    hit.triangle === undefined ||
    mesh.materialByTriangle[hit.triangle] === M.Eye ||
    hit.shell !== part.id
  )
    return;
  if (location === L.LEFT_TORSO) {
    const aperture = shaftAperture(mesh, seat, axis, height);
    if (aperture) return { axis, aperture, seat };
    return;
  }
  if (
    !visibleLens(
      mesh,
      {
        ...seat,
        center: axis.frame.origin,
        width: axis.width,
        height: axis.height,
      },
      undefined,
      [0.2, 0.34],
    )
  )
    return;
  return { axis, seat };
}

export function repeatedHeadOptic(
  print: IGalleryPrint,
): IHeadOptic | undefined {
  const row = print.stock.find((s) => s.id === print.stockId);
  if (
    !row ||
    row.status.issues ||
    print.geometry.rigid ||
    print.geometry.configuration !== C.BIPED
  )
    return;
  const { status } = row;
  const dorsal = tieredPulse(print.geometry, status);
  if (
    !dorsal &&
    (!status.weapons.some(
      (w) =>
        w.location === L.HEAD &&
        !w.isRearMounted &&
        w.style === 'pulse.x-pulse.s2',
    ) ||
      status.weapons.some((w) => w.location === L.CENTER_TORSO) ||
      status.weapons.filter((w) => w.location === L.HEAD).length !== 1 ||
      !status.weapons.some(
        (w) =>
          w.location === L.LEFT_TORSO &&
          !w.isRearMounted &&
          w.style === 'laser.er.s2',
      ))
  )
    return;
  const reference = dorsal ? L.CENTER_TORSO : L.LEFT_TORSO;
  const high = observe(print.studio, reference, true);
  const low = high && observe(print.board, reference, false);
  if (!high || !low || !barrelAxesAgree(high.axis, low.axis)) return;
  const { axis } = high;
  if (high.aperture && low.aperture) {
    const reach = high.aperture.front;
    if (Math.abs(reach - low.aperture.front) > axis.width * 0.03) return;
    const width = Math.min(high.aperture.width, low.aperture.width);
    return {
      width,
      height: width,
      group: G.Upper,
      reach,
      recessed: true,
      frame: { ...axis.frame, origin: applyFrame(axis.frame, [0, reach, 0]) },
    };
  }
  if (!dorsal) return;
  // Do not extend the retained shaft by another full barrel length.
  return {
    ...axis,
    group: G.Upper,
    reach: Math.min(axis.reach, Math.min(axis.width, axis.height) / 3),
  };
}
