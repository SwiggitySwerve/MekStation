/**
 * Replay a measured loadout on the same carrier at both resolutions.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureBody } from '@/components/gameplay/miniatureAssets/pack';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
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

import { ATLAS_STOCK_IDS, atlasHardware } from './atlasHardware';
import { MARAUDER_STOCK_IDS, marauderHardware } from './marauderHardware';
import { rosterStatus, toolCount } from './rosters';
import { ARCHER_STOCK_IDS, archerHardware } from './variantArcher';
import { createGalleryVerifier } from './verify';
import { WARHAMMER_STOCK_IDS, warhammerHardware } from './warhammerHardware';

type Carriers = ReturnType<typeof registerPreviewContacts>['levels'];
type Stock = IGalleryPrint['stock'][number];
export interface IStockAdjustmentInput {
  readonly referenceId: string;
  readonly modelId: string;
  readonly donorId: string;
  readonly stockId: string;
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
  /** Parallel to the external weapons in canonical roster order. */
  readonly hardpointIds: readonly string[];
}
type Proof = Readonly<Record<MountLevel, IFit>>;
interface IVariant {
  readonly stockId: string;
  readonly clear: boolean;
  readonly weapons: Stock['status']['weapons'];
  readonly stockAdjustment?: Proof;
}
interface ICandidate {
  readonly referenceId: string;
  readonly modelId: string;
  readonly stockId: string;
  readonly selection: { readonly identified: boolean };
  readonly levels: Carriers;
}

const families = [
  {
    reference: 'archer-arc-2r',
    ids: ARCHER_STOCK_IDS,
    resolve: archerHardware,
  },
  { reference: 'atlas-as7-d', ids: ATLAS_STOCK_IDS, resolve: atlasHardware },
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
 * same carrier and bind each gun and cover to the resulting stock mesh. */
function fingerprint(
  input: IStockAdjustmentInput,
  hardware: Hardware,
  { carrierHash, stockHash, hardpointIds }: Omit<IFit, 'hardwareHash'>,
): string | undefined {
  const { table, level, weapons, stockId } = input;
  if (
    !Array.isArray(hardpointIds) ||
    hardpointIds.length !== weapons.length ||
    typeof stockHash !== 'string' ||
    !/^[a-f0-9]{64}$/.test(stockHash) ||
    stockHash === carrierHash
  )
    return;
  const seats = customMountSeats(table);
  const byId = new Map(seats.map((s) => [s.id, s]));
  if (byId.size !== seats.length) return;
  for (const [i, weapon] of weapons.entries()) {
    const seat = byId.get(hardpointIds[i]);
    if (
      !seat ||
      seat.location !== weapon.location ||
      (seat.facing === HardpointFacing.REAR) !== weapon.isRearMounted
    )
      return;
  }
  const meshes = [];
  let changed = false;
  for (const seat of seats) {
    const styles = weapons
      .filter((_, i) => hardpointIds[i] === seat.id)
      .map((w) => w.style);
    if (!styles.length && !needsEmptyCover(seat)) continue;
    const fitted = hardware(seat, styles, level);
    if (fitted.weapons.length !== styles.length) return;
    const parts = [...fitted.supports, ...fitted.weapons.flat()];
    const digest = surfaceDigest(parts);
    if (!changed) {
      const normal = seatHardware(seat, styles, level);
      changed =
        digest !==
        surfaceDigest([...normal.supports, ...normal.weapons.flat()]);
    }
    meshes.push([seat.id, digest]);
  }
  if (!changed) return;
  const roster = weapons.map((w) => [
    w.instanceId,
    w.location,
    w.isRearMounted,
    w.style,
  ]);
  return createHash('sha256')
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
}

export function fitStockAdjustment(
  body: IMiniatureBody,
  print: IGalleryPrint,
  item: Stock,
  levels: Carriers,
  high: readonly IMiniatureSurface[],
  low: readonly IMiniatureSurface[],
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
      hardware,
    );
    if (
      verifier.checkLoadout(loadout).length ||
      verifier.checkSections().length
    )
      return;
    const pose = { assetId: modelId, bodySurfaces, table, level, loadout };
    const normal = assembleCustomMount(pose);
    const actual = assembleCustomMount(pose, hardware);
    const stockHash = surfaceDigest(actual.surfaces);
    if (
      stockHash === surfaceDigest(normal.surfaces) ||
      !isDeepStrictEqual(actual.placements, normal.placements) ||
      actual.placements.some(
        (p, i) => p.instanceId !== status.weapons[i]?.instanceId,
      )
    )
      return;
    const hardpointIds = actual.placements.map((p) => p.hardpointId);
    const fit = { carrierHash, stockHash, hardpointIds };
    const hardwareHash = fingerprint(input, hardware, fit);
    if (hardwareHash) return { ...fit, hardwareHash };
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
    !variant.clear ||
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
    level,
    levels,
    table: levels[level].table,
    weapons,
  };
  const hardware = resolver(input);
  if (
    hardware &&
    typeof fit.hardwareHash === 'string' &&
    fingerprint(input, hardware, fit) === fit.hardwareHash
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
