/**
 * Two chest guns can also fall inside the head search window. A single
 * remaining chin gun must match its long counterpart on the chest.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { rosterStatus } from './rosters';
import type { IRemoval, IStripResult } from './types';

import { printedPart } from './printedInsert';
import { removeCandidate } from './strip';
import { barrelShape, frontFace, supported } from './stripCandidates';
import { underVisor } from './stripChin';
import { galleryBounds, galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { attachedOnlyTo, span } from './stripShellGeometry';

const ambiguous = 'strip-ambiguous:Head:front:3/1';

function stockMatches(status: ReturnType<typeof rosterStatus>) {
  const armament = (location: L) =>
    status.weapons
      .filter((w) => w.location === location)
      .map((w) => (w.isRearMounted === false ? w.style : 'rear'))
      .join('/');
  return (
    armament(L.HEAD) === 'flamer.er.s1' &&
    armament(L.CENTER_TORSO) === 'laser.er.s2/flamer.er.s1' &&
    armament(L.RIGHT_TORSO) === 'laser.s2'
  );
}

export function stripBankChin(
  strip: IStripResult,
  original: IStripResult['surfaces'],
  status: ReturnType<typeof rosterStatus>,
): IStripResult | undefined {
  if (
    !strip.warnings.includes(ambiguous) ||
    !stockMatches(status) ||
    strip.removals.some((r) => r.location === L.HEAD)
  )
    return;
  const { eye, headGroup } = galleryEyes(strip.surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const mesh = stripMesh(strip.surfaces, G.Upper);
  const { height } = galleryBounds(strip.surfaces);
  const candidates = mesh.shells.filter(
    ({ id, lo, hi }) =>
      hi[2] < eye.lo[2] &&
      hi[1] > eye.hi[1] &&
      underVisor(eye, height, lo[0], hi[0], (lo[2] + hi[2]) / 2) &&
      barrelShape({ shell: id, kind: 'shell', lo, hi }, height),
  );
  if (candidates.length !== 1) return;
  const [chin] = candidates;
  const { id, lo, hi } = chin;
  const nozzle = supported(
    mesh,
    { kind: 'shell', shell: id, lo, hi },
    1,
    height,
  );
  if (
    nozzle?.support === undefined ||
    nozzle.center[1] <= eye.lo[1] ||
    !mesh.shells[nozzle.support].triangles.some(
      (t) => mesh.materialByTriangle[t] === M.Eye,
    ) ||
    !attachedOnlyTo(mesh, chin, [nozzle.support]) ||
    frontFace(mesh, undefined, nozzle.center[0], nozzle.center[2], 1).shell !==
      id
  )
    return;
  const chest = strip.removals.filter((r) => r.location === L.CENTER_TORSO);
  const side = strip.removals.filter((r) => r.location === L.RIGHT_TORSO);
  if (chest.length !== 2 || side.length !== 1) return;
  const [long, short] = chest.sort((a, b) => (b.reach ?? 0) - (a.reach ?? 0));
  const [laser] = side;
  const source = stripMesh(original, G.Upper);
  // Compare the entire artist pieces. The head encloses more of the
  // long tube, so the exposed lengths alone would pair it with a laser.
  const length = (r: IRemoval) => {
    const shell = !r.openings && r.axis && printedPart(source, r);
    return shell ? span(shell, 1) : NaN;
  };
  const size = nozzle.width;
  const barrel = length(long),
    lens = length(short);
  if (
    !(
      barrel > 5 * size &&
      lens > 2 * size &&
      lens < 4 * size &&
      Math.abs(barrel - span(chin, 1)) < 0.01 * size &&
      Math.abs(lens - length(laser)) < 0.01 * size
    ) ||
    [long, short, laser].some(
      (r) => Math.hypot(r.width - size, r.height - nozzle.height) > 0.01 * size,
    ) ||
    Math.abs(short.center[2] - long.center[2]) > 0.01 * size ||
    Math.abs(short.center[0] + long.center[0]) > 0.01 * size
  )
    return;
  const edits = new StripEdits(mesh);
  const root = removeCandidate(
    mesh,
    edits,
    { location: L.HEAD, rear: false, openings: 0, count: 1, mortar: false },
    nozzle,
    height,
  );
  if (!root?.axis || root.removedTriangles !== chin.triangles.length) return;
  const ordered = strip.removals.map((r) =>
    r === short ? { ...r, stockSocketOrder: 1 as const } : r,
  );
  return {
    surfaces: edits.apply(strip.surfaces),
    removals: [...ordered, root],
    warnings: strip.warnings.filter((w) => w !== ambiguous),
  };
}
