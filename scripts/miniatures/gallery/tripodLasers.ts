/**
 * Recover the five separate forward optical inserts in a tripod collar.
 * All five have the same pitch and body length. A lower detail contact
 * can move to the nearest visible part of its original lens.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { MODULE_STYLES } from '@/components/gameplay/miniatureAssets/weapons/styles';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { rosterStatus } from './rosters';
import type { IRemoval, IStripResult } from './types';

import { barrelAxis } from './barrelAxis';
import { fitBarrels } from './barrels';
import { housingLip } from './clearanceFit';
import { makeSeat } from './seats';
import { frontFace, removalShortfall, supported } from './stripCandidates';
import {
  galleryBounds,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';
import {
  attachedOnlyTo,
  shellWitness,
  span,
  witnessedShell,
} from './stripShellGeometry';
import { muzzleRays } from './verifyClearance';

type Shell = IStripMesh['shells'][number];
const sections = [L.LEFT_TORSO, L.RIGHT_TORSO, L.CENTER_TORSO];

function contact(
  mesh: IStripMesh,
  part: Shell,
  bodyHeight: number,
  prior?: IRemoval,
) {
  const skip = {
    kind: 'shell' as const,
    shell: part.id,
    lo: part.lo,
    hi: part.hi,
  };
  const x = (part.lo[0] + part.hi[0]) / 2,
    z = (part.lo[2] + part.hi[2]) / 2;
  const pitch = span(part, 0);
  const samples = [0, 1, -1, 2, -2, 3, -3, 4, -4];
  let nearest:
    | { at: IRemoval['center']; shift: number; support: number }
    | undefined;
  for (const i of samples)
    for (const j of samples) {
      const shift = Math.hypot(i, j);
      if ((nearest && shift >= nearest.shift) || (!prior && shift > 0))
        continue;
      const a = x + (i * pitch) / 27,
        b = z + (j * pitch) / 27;
      const hit = frontFace(mesh, undefined, a, b, 1);
      if (hit.shell !== part.id) continue;
      const back = frontFace(mesh, skip, a, b, 1);
      if (
        back.shell === undefined ||
        back.depth >= hit.depth ||
        part.hi[1] - back.depth > pitch * 0.4
      )
        continue;
      nearest = { at: [a, back.depth, b], shift, support: back.shell };
    }
  if (!nearest || !attachedOnlyTo(mesh, part, [nearest.support])) return;
  if (prior) {
    if (
      !prior.axis ||
      Math.abs(prior.center[1] - nearest.at[1]) > pitch * 0.1 ||
      Math.abs(prior.center[0] - x) > pitch * 0.02 ||
      Math.abs(prior.center[2] - z) > pitch * 0.05 ||
      Math.abs(prior.axis.frame.origin[1] - part.hi[1]) > pitch * 0.11
    )
      return;
    return { center: nearest.at, axis: prior.axis };
  }
  const candidate = supported(mesh, skip, 1, bodyHeight, true);
  const axis = candidate && barrelAxis(mesh, candidate, 1);
  if (
    axis &&
    axis.frame.forward[1] > 0.999 &&
    Math.abs(axis.width - pitch) < pitch * 0.02
  )
    return { center: nearest.at, axis };
}

function panel(
  input: IStripResult,
  original: IStripResult['surfaces'],
  studio?: readonly IRemoval[],
) {
  const prior = input.removals.filter(
    (r) => sections.includes(r.location) && !r.rear && !r.openings,
  );
  if (prior.length !== 2) return;
  const mesh = stripMesh(original, G.Upper);
  const bodyHeight = galleryBounds(original).height;
  const bare = stripMesh(input.surfaces, G.Upper),
    edits = new StripEdits(bare);
  const pitch = prior[0].width;
  const parts = mesh.shells
    .filter(
      (s) =>
        Math.abs(span(s, 0) - pitch) < pitch * 0.01 &&
        Math.abs(span(s, 2) - pitch) < pitch * 0.1 &&
        Math.abs(span(s, 1) / pitch - 3.415) < 0.12 &&
        Math.abs((s.hi[2] + s.lo[2]) / 2 - prior[0].center[2]) < pitch * 0.1 &&
        s.lo[1] > 0 &&
        Math.abs(s.hi[0]) < pitch * 7,
    )
    .sort((a, b) => a.lo[0] - b.lo[0]);
  if (parts.length !== 5) return;
  const lasers: IRemoval[] = [];
  for (const [i, part] of parts.entries()) {
    const location =
      i === 2 ? L.CENTER_TORSO : i < 2 ? L.LEFT_TORSO : L.RIGHT_TORSO;
    const outer = i === 0 || i === 4;
    const measured = contact(mesh, part, bodyHeight, studio?.[i]);
    if (!measured) return;
    const { center, axis } = measured;
    const witness = shellWitness(part);
    if (outer) {
      if (
        !prior.some(
          (r) =>
            r.location === location &&
            r.removedTriangles === witness.triangles &&
            Math.abs(r.center[0] - center[0]) < pitch * 0.1,
        )
      )
        return;
    } else {
      const kept = witnessedShell(bare, witness);
      if (!kept || !edits.remove(kept.triangles)) return;
    }
    const root: IRemoval = {
      location,
      rear: false,
      center,
      kind: 'shell',
      axis,
      width: pitch,
      height: pitch,
      reach: part.hi[1] - center[1],
      sleeveWells: 1,
      removedTriangles: witness.triangles,
      capTriangles: 0,
      ...(!studio
        ? {
            stockPiece: {
              style: outer ? 'laser.er.s2' : 'laser.er.s1',
              shells: [witness],
            },
          }
        : {}),
    };
    lasers.push(root);
  }
  const warnings = input.warnings.slice();
  for (const location of sections) {
    const target = location === L.CENTER_TORSO ? 1 : 2;
    const index = warnings.indexOf(
      removalShortfall({ location, rear: false }, target - 1, target),
    );
    if (index < 0) return;
    warnings.splice(index, 1);
  }
  const removals = [
    ...input.removals.filter((r) => !prior.includes(r)),
    lasers[0],
    lasers[1],
    lasers[4],
    lasers[3],
    lasers[2],
  ];
  return {
    result: {
      ...input,
      removals,
      warnings,
      surfaces: edits.apply(input.surfaces),
    },
    lasers,
  };
}

/** Only the matching studio print can establish a full ring. Test the
 * replacement itself against the reduced armor before extending that
 * style to the rim on both meshes. The raw lens measurements stay intact. */
function measuredRim(
  root: IRemoval,
  high: IStripResult['surfaces'],
  low: IStripMesh,
): IRemoval['opticRim'] {
  const { location, center: at } = root;
  const section =
    location === L.CENTER_TORSO
      ? S.CENTER_TORSO
      : location === L.LEFT_TORSO
        ? S.LEFT_TORSO
        : S.RIGHT_TORSO;
  const scale = Math.min(root.width, root.height) / 2;
  const socket = makeSeat({
    sample: { location, section, at, group: G.Upper, incidence: 1, pixel: 0 },
    forward: [0, 1, 0],
    up: [0, 0, 1],
    score: 0,
    scale,
  });
  const [seat] = fitBarrels([root], [socket]);
  const fit = seat.barrelFit;
  if (!fit) return;
  const lip = housingLip(high, seat);
  if (!lip) return;
  const extension = (lip.front - fit.front) * scale;
  const shell = frontFace(low, undefined, at[0], at[2], 1).shell;
  if (shell === undefined) return;
  const styles = MODULE_STYLES.filter((style) => {
    if (isLauncherStyle(style)) return false;
    const { weapons } = seatHardware(seat, [style], MountLevel.Board);
    let blocked = false;
    for (const ray of muzzleRays(weapons[0], seat.anchor.rest)) {
      const { x, y, z } = ray.origin;
      const hit = frontFace(low, undefined, x, z, 1);
      if (hit.depth <= y) continue;
      if (
        hit.shell !== shell ||
        hit.triangle === undefined ||
        low.protectedFaces.has(hit.triangle) ||
        hit.depth >= y + extension
      )
        return false;
      blocked = true;
    }
    return blocked;
  });
  if (styles.length) return { extension, styles };
}

export function pairedTripodLasers(
  input: { high: IStripResult; low: IStripResult },
  studio: IStripResult['surfaces'],
  board: IStripResult['surfaces'],
  status: ReturnType<typeof rosterStatus>,
): { high: IStripResult; low: IStripResult } | undefined {
  for (const location of sections) {
    const row = status.weapons.filter(
      (w) => w.location === location && !w.isRearMounted,
    );
    if (
      !row.some((w) => w.style === 'laser.er.s1') ||
      (location !== L.CENTER_TORSO &&
        !row.some((w) => w.style === 'laser.er.s2'))
    )
      return;
  }
  const a = panel(input.high, studio),
    b = a && panel(input.low, board, a.lasers);
  if (!a || !b) return;
  const mesh = stripMesh(b.result.surfaces, G.Upper);
  const rims = a.lasers.map((r) => measuredRim(r, a.result.surfaces, mesh));
  const apply = ({ lasers, result }: typeof a) => ({
    ...result,
    removals: result.removals.map((r) => {
      const opticRim = rims[lasers.indexOf(r)];
      return opticRim ? { ...r, opticRim } : r;
    }),
  });
  return { high: apply(a), low: apply(b) };
}
