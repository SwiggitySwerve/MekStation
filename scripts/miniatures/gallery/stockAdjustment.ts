/**
 * Replay a measured loadout on the same carrier at both resolutions.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureBody } from '@/components/gameplay/miniatureAssets/pack';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { placedSizing } from '@/components/gameplay/miniatureAssets/loadoutSizing';
import {
  customMountSeats,
  seatHardware,
} from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  HardpointFacing,
  needsEmptyCover,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { registerPreviewContacts } from './previewRegistration';
import type { GalleryTable } from './refine';
import type { IGalleryPrint } from './selection';
import type { IArtistStock } from './stockPieces';

import { fittingGate, keepsOnlyGaps, placedGuns } from './fittingIssues';
import { MARAUDER_STOCK_IDS, marauderHardware } from './marauderHardware';
import { rosterStatus, toolCount } from './rosters';
import { changesCarrier } from './stockHash';
import { createGalleryVerifier } from './verify';
import { WARHAMMER_STOCK_IDS, warhammerHardware } from './warhammerHardware';

type Carriers = ReturnType<typeof registerPreviewContacts>['levels'];
type Stock = IGalleryPrint['stock'][number];
export interface IStockAdjustmentInput {
  readonly referenceId: string;
  readonly modelId: string;
  readonly donorId: string;
  readonly stockId: string;
  readonly tonnage: number;
  readonly level: MountLevel;
  readonly table: GalleryTable;
  readonly weapons: Stock['status']['weapons'];
  readonly levels?: Carriers;
}

type Hardware = IArtistStock['hardware'];
interface IFit {
  readonly carrierHash: string;
  readonly stockHash: string;
  readonly hardwareHash: string;
  /** Parallel to the external weapons which have a place, in canonical roster
   * order. */
  readonly hardpointIds: readonly string[];
}
type Proof = Readonly<Record<MountLevel, IFit>>;
interface IVariant {
  readonly stockId: string;
  readonly clear: boolean;
  readonly studio: readonly string[];
  readonly board: readonly string[];
  readonly weapons: Stock['status']['weapons'];
  readonly stockAdjustment?: Proof;
}
interface ICandidate {
  readonly tonnage: number;
  readonly referenceId: string;
  readonly modelId: string;
  readonly stockId: string;
  readonly selection: { readonly identified: boolean };
  readonly levels: Carriers;
}

const families = [
  {
    reference: 'marauder-mad-3r',
    ids: MARAUDER_STOCK_IDS,
    resolve: marauderHardware,
  },
  {
    reference: 'warhammer-whm-6r',
    ids: WARHAMMER_STOCK_IDS,
    resolve: warhammerHardware,
  },
] as const;

export function canFitStockAdjustment(
  body: Pick<IMiniatureBody, 'referenceId' | 'variantIds'>,
): boolean {
  return families.some(
    ({ reference, ids }) =>
      body.referenceId === reference &&
      body.variantIds.some((id) => ids.includes(id)),
  );
}

function resolver(input: IStockAdjustmentInput): Hardware | undefined {
  return families
    .find(
      ({ reference, ids }) =>
        input.referenceId === reference && ids.includes(input.stockId),
    )
    ?.resolve(input);
}

/** The runtime owns allocation. Replay its recorded seat IDs against the
 * same carrier and bind each gun and cover to the resulting stock mesh. The
 * fit's own parts are the seats whose hardware differs from the ordinary one
 * and the guns on them. */
function fingerprint(
  input: IStockAdjustmentInput,
  hardware: Hardware,
  { carrierHash, stockHash, hardpointIds }: Omit<IFit, 'hardwareHash'>,
  placed: Stock['status']['weapons'],
): { readonly hardwareHash: string; readonly own: string[] } | undefined {
  const { table, level, weapons, stockId } = input;
  if (
    !Array.isArray(hardpointIds) ||
    hardpointIds.length !== placed.length ||
    !changesCarrier(stockHash, carrierHash)
  )
    return;
  const seats = customMountSeats(table);
  const byId = new Map(seats.map((s) => [s.id, s]));
  if (byId.size !== seats.length) return;
  for (const [i, weapon] of placed.entries()) {
    const seat = byId.get(hardpointIds[i]);
    if (
      !seat ||
      seat.location !== weapon.location ||
      (seat.facing === HardpointFacing.REAR) !== weapon.isRearMounted
    )
      return;
  }
  const sizingAt = placedSizing(
    seats,
    placed.map(({ style }, i) => ({ hardpointId: hardpointIds[i], style })),
    { tonnage: input.tonnage, chassisId: table.chassisId },
  );
  const meshes = [];
  const own: string[] = [];
  for (const seat of seats) {
    const sizing = sizingAt(seat);
    const guns = placed.filter((_, i) => hardpointIds[i] === seat.id);
    const styles = guns.map((w) => w.style);
    if (!styles.length && !needsEmptyCover(seat)) continue;
    const fitted = hardware(seat, styles, level, sizing);
    if (fitted.weapons.length !== styles.length) return;
    const parts = [...fitted.supports, ...fitted.weapons.flat()];
    const digest = surfaceDigest(parts);
    const normal = seatHardware(seat, styles, level, sizing);
    if (
      digest !== surfaceDigest([...normal.supports, ...normal.weapons.flat()])
    )
      own.push(seat.id, ...guns.map((w) => w.instanceId));
    meshes.push([seat.id, digest]);
  }
  if (!own.length) return;
  const roster = weapons.map((w) => [
    w.instanceId,
    w.location,
    w.isRearMounted,
    w.style,
  ]);
  const hardwareHash = createHash('sha256')
    .update(
      JSON.stringify([
        level,
        stockId,
        carrierHash,
        stockHash,
        roster,
        hardpointIds,
        meshes,
      ]),
    )
    .digest('hex');
  return { hardwareHash, own };
}

export function fitStockAdjustment(
  body: IMiniatureBody,
  print: IGalleryPrint,
  item: Stock,
  levels: Carriers,
  high: readonly IMiniatureSurface[],
  low: readonly IMiniatureSurface[],
  gate = fittingGate(),
): Proof | undefined {
  const { id: stockId, roster, status } = item;
  if (
    !canFitStockAdjustment(body) ||
    stockId === print.stockId ||
    print.score.identified ||
    print.asset.designId ||
    status.issues ||
    toolCount(roster) ||
    !isDeepStrictEqual(rosterStatus(roster, false), status)
  )
    return;
  const { referenceId } = body,
    modelId = print.asset.id;
  const { tonnage } = body;
  function measure(
    level: MountLevel,
    bodySurfaces: readonly IMiniatureSurface[],
  ): IFit | undefined {
    const { table, surfaceHash: carrierHash } = levels[level];
    const input = {
      referenceId,
      modelId,
      donorId: print.stockId,
      stockId,
      tonnage,
      level,
      table,
      levels,
      weapons: status.weapons,
    };
    const hardware = resolver(input);
    if (!hardware || surfaceDigest(bodySurfaces) !== carrierHash) return;
    const { loadout } = roster;
    const verifier = createGalleryVerifier(
      bodySurfaces,
      table,
      level,
      tonnage,
      hardware,
    );
    const issues = verifier.checkLoadout(loadout);
    if (verifier.checkSections().length) return;
    const placed = placedGuns(status.weapons, issues);
    const pose = {
      assetId: modelId,
      bodySurfaces,
      table,
      level,
      loadout,
      tonnage,
    };
    const normal = assembleCustomMount(pose);
    const actual = assembleCustomMount(pose, hardware);
    const stockHash = surfaceDigest(actual.surfaces);
    if (
      stockHash === surfaceDigest(normal.surfaces) ||
      !isDeepStrictEqual(actual.placements, normal.placements) ||
      actual.placements.some((p, i) => p.instanceId !== placed[i]?.instanceId)
    )
      return;
    const hardpointIds = actual.placements.map((p) => p.hardpointId);
    const fit = { carrierHash, stockHash, hardpointIds };
    const bound = fingerprint(input, hardware, fit, placed);
    if (bound && gate.allows(level, issues, bound.own))
      return { ...fit, hardwareHash: bound.hardwareHash };
  }
  const studio = measure(MountLevel.Studio, high);
  const board = studio && measure(MountLevel.Board, low);
  if (studio && board) return { studio, board };
}

function replay(record: ICandidate, variant: IVariant, level: MountLevel) {
  const fit = variant.stockAdjustment?.[level];
  const { referenceId, modelId, stockId: donorId, levels } = record;
  const { stockId, weapons } = variant;
  if (
    !fit ||
    record.selection.identified !== false ||
    stockId === donorId ||
    fit.carrierHash !== levels[level].surfaceHash
  )
    return;
  const input = {
    referenceId,
    modelId,
    donorId,
    stockId,
    tonnage: record.tonnage,
    level,
    levels,
    table: levels[level].table,
    weapons,
  };
  const hardware = resolver(input);
  if (!hardware || typeof fit.hardwareHash !== 'string') return;
  const placed = placedGuns(weapons, variant[level]);
  const bound = fingerprint(input, hardware, fit, placed);
  if (
    bound?.hardwareHash === fit.hardwareHash &&
    keepsOnlyGaps(variant, bound.own)
  )
    return hardware;
}

export function verifiedStockAdjustment(
  record: ICandidate,
  variant: IVariant,
): boolean {
  return (
    variant.stockAdjustment === undefined ||
    LEVELS.every((level) => !!replay(record, variant, level))
  );
}

export function stockAdjustmentHardware(
  record: ICandidate,
  variant: IVariant,
  level: MountLevel,
): Hardware | undefined {
  if (variant.stockAdjustment === undefined) return;
  const hardware = replay(record, variant, level);
  if (
    !hardware ||
    !LEVELS.every((l) => l === level || !!replay(record, variant, l))
  )
    throw Error('Invalid stock adjustment for ' + variant.stockId);
  return hardware;
}
