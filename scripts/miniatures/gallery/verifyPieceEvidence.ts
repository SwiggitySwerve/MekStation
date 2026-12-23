/**
 * Replay recoverable artist pieces against the verified, untouched GLB.
 * The stripped body and its encoded library never cross the worker boundary.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';

import {
  isFiniteVec3,
  isRecord,
  validateFrame,
} from '@/components/gameplay/miniatureHierarchy/hardpointGeometry';
import {
  HardpointFacing,
  hardpointTableErrors,
  isPrimarySeat,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { isArmLocation } from '@/types/construction/mechConfigHelpers';
import { splitPartners } from '@/utils/construction/slotOperations/splitAllocation';

import type { ITrimBox, ITrimPlane } from '../mounts/trimTypes';
import type { prepareBody } from './prepare';
import type { IRemoval } from './types';

import { isTrimError } from '../mounts/trimTypes';
import { projectStockSeat } from './alignment';
import { pairedDiamondReceivers } from './arrayPairs';
import { pairedBarrel, pairedEnvelope } from './barrels';
import { pairedGaussAxis } from './gaussSleeve';
import { galleryDir, readGalleryLevel } from './inputs';
import { pairedRemovals } from './registration';
import { verifiedClosedPodPair } from './shinDisc';
import { bindStockPieces } from './stockPieces';
import { replayStockShells } from './stockShellPairs';
import { measuredAperturePlane } from './verifyClearance';

type Candidate = Awaited<ReturnType<typeof prepareBody>>['record'];
type Level = Candidate['levels'][MountLevel];

function hasPodClaim({ stockPieces }: Level): boolean {
  return (
    Array.isArray(stockPieces) &&
    stockPieces.some((p) => p?.closedPod !== undefined || p?.openings === 0)
  );
}

/** The one exception to an open bore is a paired, solid artist disc.
 * Keep the ordinary positive-opening requirement everywhere else. */
function validOpeningCount(
  piece: NonNullable<Level['stockPieces']>[number],
): boolean {
  return piece.closedPod === undefined
    ? Number.isInteger(piece.openings) && piece.openings > 0
    : piece.closedPod === true &&
        piece.openings === 0 &&
        piece.mouths === undefined &&
        piece.casingCuts === undefined;
}

const positive = (n: number) => n > 0 && Number.isFinite(n);
const records = (value: unknown): boolean =>
  Array.isArray(value) && value.every(isRecord);

// trimProtrusion normalizes the normal and verifies that each cut succeeds.
function planeShape(plane: ITrimPlane) {
  return isFiniteVec3(plane?.point) && isFiniteVec3(plane.normal);
}

function boundsShape(box: ITrimBox) {
  return isFiniteVec3(box?.lo) && isFiniteVec3(box.hi);
}

function validMeasurement(root: IRemoval): boolean {
  if (!isRecord(root) || 'measuredMouths' in root) return false;
  const { center, width, height, axis, supportAxis, twin, stockPiece } = root;
  if (!isFiniteVec3(center) || !positive(width) || !positive(height))
    return false;
  const errors: string[] = [];
  for (const measured of [axis, supportAxis, twin]) {
    if (!measured) continue;
    validateFrame(measured.frame, 'barrel', errors);
    if (
      errors.length ||
      !positive(measured.width) ||
      !positive(measured.height) ||
      !positive(measured.reach)
    )
      return false;
  }
  if (
    twin &&
    (!Array.isArray(twin.mouths) ||
      twin.mouths.length !== 2 ||
      !twin.mouths.every(
        (m) =>
          isFiniteVec3(m?.tip) && isFiniteVec3(m.root) && positive(m.radius),
      ))
  )
    return false;
  if (stockPiece === undefined) return true;
  if (!isRecord(stockPiece)) return false;
  if ('shells' in stockPiece) {
    const { shells, casingCuts, closedPod } = stockPiece;
    return (
      Array.isArray(shells) &&
      shells.length > 0 &&
      shells.every(boundsShape) &&
      (closedPod === undefined || isFiniteVec3(closedPod)) &&
      (casingCuts === undefined ||
        (Array.isArray(casingCuts) && casingCuts.every(planeShape)))
    );
  }
  const { cut, shroud } = stockPiece;
  return (
    planeShape(cut?.plane) &&
    boundsShape(cut.box) &&
    (shroud === undefined ||
      (boundsShape(shroud?.carrier) &&
        Array.isArray(shroud.inserts) &&
        shroud.inserts.every(boundsShape)))
  );
}

export function verifiedPieceEvidence(
  asset: IMiniatureAsset,
  record: Candidate,
  level: MountLevel,
): boolean {
  const fit = record.levels[level];
  const { table, stockPlacements: placements, stockPieces: claims = [] } = fit;
  const hasPod = hasPodClaim(fit);
  const other = record.levels[level === 'board' ? 'studio' : 'board'];
  const sourcePod =
    Array.isArray(fit.removals) &&
    fit.removals.some(
      (r) => isRecord(r?.stockPiece) && r.stockPiece.closedPod !== undefined,
    );
  if (hasPod !== sourcePod || hasPod !== hasPodClaim(other)) return false;
  if (hasPod && !records(other.stockPieces)) return false;
  if (!records(claims) || !records(fit.removals)) return false;
  // A missing claim is safe only if this level has no recoverable piece.
  // The two prints need not bind the same number of artist parts.
  if (!fit.removals.some((r) => r.stockPiece !== undefined))
    return claims.length === 0;
  if (!asset.designId) return claims.length === 0;
  const stock = record.variants.find((v) => v.stockId === record.stockId);
  if (
    !stock ||
    !records(stock.weapons) ||
    !records(placements) ||
    !records(record.alignment) ||
    hardpointTableErrors(table).length
  )
    return false;

  const seen = new Set<string>();
  for (const piece of claims) {
    if (
      !validOpeningCount(piece) ||
      seen.has(piece.surfaceHash) ||
      placements.filter((p) => p.instanceId === piece.instanceId).length !== 1
    )
      return false;
    seen.add(piece.surfaceHash);
    const seat = table.hardpoints.find((s) => s.id === piece.hardpointId);
    const guns = stock.weapons.filter((w) => w.instanceId === piece.instanceId);
    if (
      !seat ||
      !isPrimarySeat(seat) ||
      guns.length !== 1 ||
      guns[0].style !== piece.style ||
      // A split weapon keeps its canonical torso row. Only its visible end
      // moves to the adjacent arm selected by the paired print.
      (guns[0].location !== seat.location &&
        (!guns[0].location ||
          !isArmLocation(seat.location) ||
          !splitPartners(guns[0].location).includes(seat.location))) ||
      guns[0].isRearMounted !== (seat.facing === HardpointFacing.REAR) ||
      (seat.barrelFit?.sleeveWells !== undefined &&
        seat.barrelFit.sleeveWells !== piece.openings)
    )
      return false;
    const { mouths } = piece;
    if (
      mouths !== undefined &&
      (!Array.isArray(mouths) ||
        mouths.length !== piece.openings ||
        !mouths.every((m) => measuredAperturePlane(m, seat.anchor.rest)))
    )
      return false;
  }

  const { studio, board } = record.levels;
  if (
    !Array.isArray(studio.removals) ||
    !Array.isArray(board.removals) ||
    !studio.removals.every(validMeasurement) ||
    !board.removals.every(validMeasurement)
  )
    return false;
  const pairs = pairedRemovals(studio.removals, board.removals);
  const shells = replayStockShells(asset, record, pairs, stock.weapons);
  if (shells === false) return false;
  const receivers = pairedDiamondReceivers(pairs);
  // The strip records raw fits. Reconstruct the corroborated axis or twin
  // envelope, retaining this level's own shells, cuts and triangle counts.
  const paired = Array.from(pairs, ([low, high]) => {
    const root = level === 'board' ? low : high;
    if (!root.stockPiece) return root;
    const fitted = shells?.fitted.get(low);
    if (fitted) return fitted[level];
    // Stepped banks borrow the measured studio floor radius in the board print.
    if (low.steppedRadius !== high.steppedRadius)
      return { ...root, stockPiece: undefined };
    const axis =
      receivers?.get(low)?.[level].axis ??
      pairedBarrel(low, high) ??
      pairedGaussAxis(low, high);
    return {
      ...root,
      axis,
      envelope: axis ? undefined : pairedEnvelope(low, high),
    };
  });
  if (!paired.some((r) => r.stockPiece)) return claims.length === 0;
  const original =
    shells?.original[level] ?? readGalleryLevel(asset, level, galleryDir);
  if (hasPod && !verifiedClosedPodPair(asset, record, level, original))
    return false;
  try {
    const binding = bindStockPieces({
      tonnage: record.tonnage,
      stockId: record.stockId,
      asset,
      level,
      table,
      original,
      paired,
      // Bind only the placement fields. A worker cannot supply the same
      // forged measurements on both the placement and its reported piece.
      placements: placements.map(
        ({ instanceId, hardpointId, section, style }) => ({
          instanceId,
          hardpointId,
          section,
          style,
        }),
      ),
    });
    if (!binding) return claims.length === 0;
    if (claims.length !== binding.bound.size) return false;
    return claims.every((claim) => {
      const seat = table.hardpoints.find((s) => s.id === claim.hardpointId)!;
      const mesh = binding.parts.find((p) => p.key === claim.instanceId);
      if (!mesh || !isDeepStrictEqual(binding.bound.get(seat), claim))
        return false;
      const rows = record.alignment.filter(
        (a) => a.level === level && a.instanceId === claim.instanceId,
      );
      if (rows.length !== 1 || rows[0].seat !== seat.id) return false;
      const { orientation, extent } = projectStockSeat(seat, mesh.surfaces);
      const [row] = rows;
      return (
        !!extent &&
        row.yaw === orientation.yaw &&
        row.pitch === orientation.pitch &&
        row.roll === orientation.roll &&
        row.depth === extent.depth &&
        row.width === extent.width &&
        row.height === extent.height
      );
    });
  } catch (error) {
    if (!isTrimError(error)) throw error;
    return false;
  }
}
