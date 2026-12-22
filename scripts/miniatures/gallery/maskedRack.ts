/**
 * A shield across five tubes of a shoulder rack leaves fifteen visible.
 * Require both levels and a matching, smaller insert beneath the shield.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { ILauncherOutline } from './launcherOutline';
import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { batteryArms, confirmedArmStrips } from './armBatteryProof';
import { forearmSocket } from './maskedBores';
import { maskedCannon } from './maskedCannon';
import { commonMaskedLip, maskedPlate } from './maskedPlate';
import { printedPart } from './printedInsert';
import { capSocket } from './recessedArmSocket';
import { removalShortfall } from './stripCandidates';
import { galleryBounds, galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { span } from './stripShellGeometry';
import { wellGraph } from './stripWells';

function measure(source: IStripResult, lower: IRemoval) {
  const { surfaces } = source;
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const { height } = galleryBounds(surfaces);
  const mesh = stripMesh(surfaces, G.Upper);
  const candidates = mesh.shells.filter(
    (s) =>
      s.lo[1] > 0 &&
      s.lo[2] > lower.center[2] + lower.height / 2 &&
      s.lo[2] < eye.lo[2] &&
      s.hi[2] > eye.lo[2] &&
      (lower.location === L.LEFT_TORSO
        ? s.hi[0] < eye.lo[0]
        : s.lo[0] > eye.hi[0]) &&
      s.lo[0] < lower.center[0] &&
      s.hi[0] > lower.center[0] &&
      span(s, 0) > lower.width &&
      span(s, 2) > lower.height,
  );
  if (candidates.length !== 1) return;
  const upper = maskedPlate(mesh, candidates[0], height);
  if (!upper) return;
  const { center, width, height: h } = lower;
  const tolerance = Math.min(width, h) * 0.01;
  const inserts = mesh.shells.filter(
    (s) =>
      Math.abs(s.lo[0] - (center[0] - width / 2)) < tolerance &&
      Math.abs(s.hi[0] - (center[0] + width / 2)) < tolerance &&
      Math.abs(s.lo[2] - (center[2] - h / 2)) < tolerance &&
      Math.abs(s.hi[2] - (center[2] + h / 2)) < tolerance &&
      Math.abs(s.hi[1] - center[1] - lower.reach!) < tolerance,
  );
  if (inserts.length !== 1) return;
  const chest = maskedPlate(mesh, inserts[0], height, true);
  if (chest) return { upper, chest, source, edits: new StripEdits(mesh) };
}

type Level = NonNullable<ReturnType<typeof measure>>;

/** Restore the entire backing taken out by the initial shell scan. Match
 * its exact triangle count, bounds and roof before copying any geometry. */
function restore(
  studio: IStripResult,
  original: IStripResult['surfaces'],
  insert: IRemoval,
): IStripResult | undefined {
  const mesh = stripMesh(original, G.Upper);
  const shell = printedPart(mesh, insert);
  if (!shell) return;
  const edits = new StripEdits(mesh);
  if (!edits.remove(shell.triangles)) return;
  return {
    ...studio,
    surfaces: [...studio.surfaces, ...edits.removed(original)],
    removals: studio.removals.filter((r) => r !== insert),
  };
}

function seal(
  { source, upper, chest, edits }: Level,
  location: L,
  shoulder: ILauncherOutline,
  lower: ILauncherOutline,
  board: boolean,
): IStripResult | undefined {
  const removals = source.removals.slice();
  for (const [plate, face] of [
    [chest, lower],
    [upper, shoulder],
  ] as const) {
    const { patch, clearance } = plate;
    if (!edits.closeWells(patch.removed, patch.patch, patch.support)) return;
    removals.push({
      location,
      rear: false,
      kind: 'wells',
      openings: face.wells!.length,
      center: patch.center,
      width: patch.width,
      height: patch.height,
      reach: clearance,
      face,
      removedTriangles: patch.removed.length,
      capTriangles: patch.patch.indices.length / 3,
    });
  }
  const warning = removalShortfall(
    { location, rear: false, openings: 15 },
    0,
    1,
  );
  if (source.warnings.filter((w) => w === warning).length !== (board ? 2 : 1))
    return;
  const warnings = source.warnings.filter((w) => w !== warning);
  return { surfaces: edits.apply(source.surfaces), removals, warnings };
}

function sockets(source: IStripResult, studio: boolean) {
  if (source.removals.some((r) => batteryArms.includes(r.location))) return;
  const missing = removalShortfall(
    { location: L.RIGHT_ARM, rear: false },
    0,
    1,
  );
  const ambiguous = 'strip-ambiguous:Left Arm:front:2/1';
  if (
    !source.warnings.includes(missing) ||
    (!studio && !source.warnings.includes(ambiguous))
  )
    return;
  const mesh = stripMesh(source.surfaces, G.Upper),
    graph = wellGraph(mesh);
  const edits = new StripEdits(mesh),
    { height } = galleryBounds(source.surfaces);
  const left = forearmSocket(graph, height, -1, studio),
    right = forearmSocket(graph, height, 1, studio);
  if (
    !left ||
    !right ||
    Math.abs(left.radius - right.radius) > 0.01 * left.radius ||
    Math.abs(left.well.depth - right.well.depth) > 0.025 * left.radius
  )
    return;
  const a = capSocket(graph, edits, L.LEFT_ARM, left);
  const b = capSocket(graph, edits, L.RIGHT_ARM, right);
  if (!a?.axis || !b?.axis) return;
  return {
    surfaces: edits.apply(source.surfaces),
    removals: [
      ...source.removals,
      { ...a, axis: { ...a.axis, socketRadius: left.radius } },
      { ...b, axis: { ...b.axis, socketRadius: right.radius } },
    ],
    warnings: source.warnings.filter(
      (w) => w !== missing && (studio || w !== ambiguous),
    ),
  };
}

/** The initial shell pass can mistake a small elbow casting for the
 * left laser. Restore that exact piece before fitting the two real bores. */
function maskedArms(
  high: IStripResult,
  low: IStripResult,
  original: IStripResult['surfaces'],
) {
  const roots = high.removals.filter((r) => batteryArms.includes(r.location));
  const [joint] = roots;
  if (
    roots.length !== 1 ||
    joint.location !== L.LEFT_ARM ||
    joint.rear ||
    joint.axis ||
    joint.openings ||
    !joint.reach ||
    joint.center[1] + joint.reach >= joint.width
  )
    return;
  const recovered = restore(high, original, joint);
  const studio = recovered && sockets(recovered, true);
  const board = studio && sockets(low, false);
  if (studio && board) return confirmedArmStrips(studio, board, [1, 1]);
}

export function pairedMaskedRack(
  studio: IStripResult,
  board: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
  original: IStripResult['surfaces'],
): { high: IStripResult; low: IStripResult } | undefined {
  if (geometry.configuration !== C.BIPED || geometry.rigid || status.issues)
    return;
  const missiles = status.weapons.filter((w) => isLauncherStyle(w.style));
  const { location } = missiles[0] ?? {};
  if (
    (location !== L.LEFT_TORSO && location !== L.RIGHT_TORSO) ||
    missiles.length !== 2 ||
    missiles.some((w) => w.isRearMounted || w.location !== location) ||
    ![4, 15].every((n) =>
      missiles.some((w) => launcherOpenings(w.style) === n),
    ) ||
    status.weapons.some(
      (w) =>
        w.location === location &&
        !w.isRearMounted &&
        !isLauncherStyle(w.style),
    )
  )
    return;
  const here = (r: IRemoval) => r.location === location && !r.rear;
  const ready = studio.removals.filter(here);
  const [insert] = ready;
  if (
    ready.length !== 1 ||
    insert.kind !== 'shell' ||
    insert.capTriangles ||
    !insert.reach ||
    insert.openings !== 4 ||
    insert.face?.wells?.length !== 4 ||
    board.removals.some(here)
  )
    return;
  const restored = restore(studio, original, insert);
  const a = restored && measure(restored, insert);
  const b = a && measure(board, insert);
  if (!a || !b) return;
  const face = commonMaskedLip(a.upper, b.upper),
    lower = commonMaskedLip(a.chest, b.chest);
  if (face?.wells?.length !== 15 || lower?.wells?.length !== 4) return;
  const high = seal(a, location, face, lower, false);
  const low = high && seal(b, location, face, lower, true);
  if (!high || !low) return;
  const has = (position: L, style: string) => {
    const weapons = status.weapons.filter((w) => w.location === position);
    return (
      weapons.length === 1 &&
      !weapons[0].isRearMounted &&
      weapons[0].style === style
    );
  };
  const arms = (batteryArms.every((l) => has(l, 'laser.s2'))
    ? maskedArms(high, low, original)
    : undefined) ?? { high, low };
  const opposite = location === L.LEFT_TORSO ? L.RIGHT_TORSO : L.LEFT_TORSO;
  if (has(opposite, 'autocannon.s2.r10'))
    return maskedCannon(arms.high, arms.low, insert, opposite) ?? arms;
  return arms;
}
