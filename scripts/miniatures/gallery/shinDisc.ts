/**
 * Recover an identified, closed B-Pod from the two artist meshes. The
 * opposite defensive disc is corroborating geometry only. The equipment
 * roster does not expose it as a weapon and it stays on the original leg.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';
import { Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  applyFrame,
  type FrameVec3,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  HEEL_INSET,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { prepareBody } from './prepare';
import type { IGalleryRoster } from './rosters';
import type { IRemoval, IStripResult } from './types';

import { checkedGalleryUnit } from '../mounts/hardpoints';
import { galleryDir, readGalleryLevel } from './inputs';
import { sameShinDiscs, shinDiscs, type IShinDiscs } from './shinDiscGeometry';
import { removalShortfall } from './stripCandidates';
import { stripMesh, StripEdits, type IStripMesh } from './stripMesh';
import { shellWitness } from './stripShellGeometry';

type Candidate = Awaited<ReturnType<typeof prepareBody>>['record'];
const style = 'rocket.grenade.s1';
const missing = removalShortfall(
  { location: L.LEFT_LEG, rear: false, openings: 1 },
  0,
  1,
);
const retained = 'source-unassigned:Right Leg:anti-personnel-pod';

function pairedSlots(stockId: string) {
  const unit = checkedGalleryUnit(stockId);
  const slots = unit.criticalSlots;
  return (
    unit.configuration === C.BIPED &&
    !!slots &&
    typeof slots === 'object' &&
    'LEFT_LEG' in slots &&
    Array.isArray(slots.LEFT_LEG) &&
    slots.LEFT_LEG.includes('ISBPod') &&
    'RIGHT_LEG' in slots &&
    Array.isArray(slots.RIGHT_LEG) &&
    slots.RIGHT_LEG.includes('ISAntiPersonnelPod')
  );
}

function selection({ left }: IShinDiscs): IRemoval {
  const { center, width, height, reach, shell, forward } = left;
  return {
    location: L.LEFT_LEG,
    rear: false,
    kind: 'shell',
    center,
    width,
    height,
    reach,
    stockPiece: { style, shells: [shellWitness(shell)], closedPod: forward },
    removedTriangles: shell.triangles.length,
    capTriangles: 0,
  };
}

function detach(
  input: IStripResult,
  mesh: IStripMesh,
  discs: IShinDiscs,
): IStripResult | undefined {
  const edits = new StripEdits(mesh);
  if (!edits.remove([...discs.left.shell.triangles])) return;
  return {
    surfaces: edits.apply(input.surfaces),
    removals: [...input.removals, selection(discs)],
    warnings: [...input.warnings.filter((w) => w !== missing), retained],
  };
}

export function pairedShinDisc(
  high: IStripResult,
  low: IStripResult,
  stockId: string | undefined,
  roster: IGalleryRoster,
): { high: IStripResult; low: IStripResult } | undefined {
  if (
    !stockId ||
    ![high, low].every(
      (s) =>
        s.warnings.includes(missing) &&
        !s.removals.some(
          (r) => r.location === L.LEFT_LEG || r.location === L.RIGHT_LEG,
        ),
    )
  )
    return;
  const pods = roster.loadout.filter((m) => m.equipmentId === 'b-pod');
  if (
    pods.length !== 1 ||
    pods[0].location !== L.LEFT_LEG ||
    pods[0].isRearMounted !== false ||
    !pairedSlots(stockId)
  )
    return;
  const studioMesh = stripMesh(high.surfaces, G.Lower),
    boardMesh = stripMesh(low.surfaces, G.Lower);
  const studio = shinDiscs(studioMesh, true),
    board = shinDiscs(boardMesh, false);
  if (!studio || !board || !sameShinDiscs(studio, board)) return;
  const a = detach(high, studioMesh, studio),
    b = detach(low, boardMesh, board);
  if (a && b) return { high: a, low: b };
}

function discSeat(seat: ISeatHardpoint) {
  return (
    seat.location === L.LEFT_LEG &&
    seat.section === S.LEFT_SHIN &&
    seat.group === G.Lower &&
    seat.facing === HardpointFacing.FRONT &&
    !seat.barrelFit &&
    !seat.podFace &&
    !seat.emptyCover &&
    !seat.saddle &&
    !seat.weaponLayouts
  );
}

function discUp(forward: FrameVec3) {
  return new Vector3(0, 0, 1)
    .projectOnPlane(new Vector3(...forward))
    .normalize();
}

export function placeShinDisc(
  seats: readonly ISeatHardpoint[],
  roots: readonly IRemoval[],
  prior?: readonly ISeatHardpoint[],
): readonly ISeatHardpoint[] | undefined {
  const root = roots.find(
    (r) => r.stockPiece && 'shells' in r.stockPiece && r.stockPiece.closedPod,
  );
  const source = root?.stockPiece;
  if (!root || !source || !('shells' in source) || !source.closedPod) return;
  const local = seats.filter(discSeat);
  if (local.length !== 1) return;
  const [seat] = local;
  const previous = prior?.find((s) => s.id === seat.id && discSeat(s))?.anchor
    .rest;
  if (
    prior &&
    (!previous ||
      new Vector3(...previous.forward).distanceTo(
        new Vector3(...source.closedPod),
      ) > 0.00001)
  )
    return;
  const forward = previous?.forward ?? source.closedPod;
  const up = previous?.up ?? discUp(forward).toArray();
  const pose = {
    forward,
    up,
    scale: previous?.scale ?? seat.anchor.rest.scale,
    origin: root.center,
  };
  const rest = { ...pose, origin: applyFrame(pose, [0, -HEEL_INSET, 0]) };
  return seats.map((s) =>
    s === seat ? { ...s, anchor: { ...s.anchor, rest } } : s,
  );
}

/** Re-select the unique left shell from the actual source. A translated
 * seat or a copied identifier cannot bind this pre-positioned geometry. */
export function recoverShinDisc(
  root: IRemoval,
  seat: ISeatHardpoint,
  mesh: IStripMesh,
  original: readonly IMiniatureSurface[],
):
  | { surfaces: readonly IMiniatureSurface[]; openings: 0; closedPod: true }
  | undefined {
  if (
    !discSeat(seat) ||
    mesh.group !== G.Lower ||
    root.openings !== undefined ||
    root.sleeveWells !== undefined ||
    root.axis ||
    root.face ||
    root.kind !== 'shell'
  )
    return;
  const discs = shinDiscs(mesh, false);
  if (!discs) return;
  const measured = selection(discs),
    rest = seat.anchor.rest;
  if (
    root.location !== measured.location ||
    root.rear !== measured.rear ||
    root.width !== measured.width ||
    root.height !== measured.height ||
    root.reach !== measured.reach ||
    !isDeepStrictEqual(root.stockPiece, measured.stockPiece) ||
    root.removedTriangles !== measured.removedTriangles ||
    root.capTriangles !== 0 ||
    !isDeepStrictEqual(root.center, measured.center) ||
    new Vector3(...applyFrame(rest, [0, HEEL_INSET, 0])).distanceTo(
      new Vector3(...measured.center),
    ) > 1e-6 ||
    discUp(discs.left.forward).distanceTo(new Vector3(...rest.up)) > 1e-5 ||
    new Vector3(...rest.forward).distanceTo(
      new Vector3(...discs.left.forward),
    ) > 1e-5
  )
    return;
  const edits = new StripEdits(mesh);
  if (!edits.remove([...discs.left.shell.triangles])) return;
  return {
    surfaces: edits.removed(original),
    openings: 0,
    closedPod: true,
  };
}

export function verifiedClosedPodPair(
  asset: IMiniatureAsset,
  record: Candidate,
  level: MountLevel,
  original: readonly IMiniatureSurface[],
): boolean {
  if (
    !asset.designId ||
    asset.designId !== record.stockId ||
    !pairedSlots(record.stockId)
  )
    return false;
  const inspect = (detail: 'studio' | 'board') => {
    const current = record.levels[detail];
    const input =
      detail === level ? original : readGalleryLevel(asset, detail, galleryDir);
    const pair = shinDiscs(stripMesh(input, G.Lower), detail === 'studio');
    if (
      !pair ||
      !Array.isArray(current.warnings) ||
      !current.warnings.includes(retained)
    )
      return;
    const claims = current.stockPieces?.filter((c) => c.closedPod);
    if (
      claims?.length !== 1 ||
      claims[0].style !== style ||
      claims[0].openings !== 0 ||
      claims[0].mouths !== undefined
    )
      return;
    const roots = current.removals.filter((r) => r.location === L.LEFT_LEG);
    if (roots.length !== 1 || !isDeepStrictEqual(roots[0], selection(pair)))
      return;
    return pair;
  };
  const studio = inspect('studio'),
    board = inspect('board');
  return !!studio && !!board && sameShinDiscs(studio, board);
}
