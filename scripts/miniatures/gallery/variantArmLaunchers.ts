/**
 * Offline stock alternatives on the Viking 2G casting. Keep its depicted
 * lasers and every custom or partially known loadout on the original table.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type {
  IMiniatureAsset,
  IMiniatureBody,
} from '@/components/gameplay/miniatureAssets/pack';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { hardpointTableErrors } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { isArmLocation } from '@/types/construction/mechConfigHelpers';

import type { IGalleryRoster, rosterStatus } from './rosters';
import type { IGalleryPrint } from './selection';

import { swapAlignment } from './alignment';
import {
  armLauncherBlocks,
  type IArmRack,
  type ILauncherCarrier,
} from './armLauncherBlocks';
import {
  fittingGate,
  keepsOnlyGaps,
  placedGuns,
  type IFittingGate,
} from './fittingIssues';
import { galleryDir, readGalleryLevel } from './inputs';
import { seatContact } from './seats';
import { distinctSurfaceHashes } from './stockHash';
import { createGalleryVerifier } from './verify';

const reference = 'viking-vkg-2f';
const selected = 'viking-vkg-2g';
const losses = [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM] as const;
type Weapons = ReturnType<typeof rosterStatus>['weapons'];
type Carriers = Readonly<Record<MountLevel, ILauncherCarrier>>;
type Blocks = NonNullable<ReturnType<typeof armLauncherBlocks>>;

export function canFitArmLaunchers(
  body: Pick<IMiniatureBody, 'referenceId'>,
): boolean {
  return body.referenceId === reference;
}

/** The full-length single and stacked housings were fitted separately to
 * the arm plane. No ranking based on the first visible gun or total mass. */
function rackFor(
  body: IMiniatureBody,
  asset: IMiniatureAsset,
  stockId: string,
  weapons: Weapons,
): IArmRack | undefined {
  if (
    !canFitArmLaunchers(body) ||
    asset.id !== selected ||
    asset.designId !== selected ||
    asset.source !== reference ||
    body.models.filter((m) => m.designId === selected).length !== 1
  )
    return;
  const pair = stockId === 'viking-vkg-3w';
  if (!pair && stockId !== reference) return;
  for (const location of [L.LEFT_ARM, L.RIGHT_ARM]) {
    const mounts = weapons.filter((m) => m.location === location);
    if (
      mounts.length !== (pair ? 2 : 1) ||
      mounts.some(
        (m) =>
          m.isRearMounted !== false ||
          m.style !== (pair ? 'missile.mml.s2.r9' : 'missile.lrm.s3.r20'),
      )
    )
      return;
  }
  return { pair, scale: pair ? 1.1 : 1.25 };
}

/** The arm sockets and the arm guns are the fitting's own. */
const ownParts = (
  seats: readonly { readonly id: string }[],
  weapons: Weapons,
) => [
  ...seats.map((s) => s.id),
  ...weapons.flatMap((w) =>
    w.location === L.LEFT_ARM || w.location === L.RIGHT_ARM
      ? [w.instanceId]
      : [],
  ),
];

function fittedTable(carrier: ILauncherCarrier, seats: Blocks['seats']) {
  const { table } = carrier;
  return {
    ...table,
    hardpoints: [
      ...table.hardpoints.filter((s) => !isArmLocation(s.location)),
      ...seats,
    ],
  };
}

function fitLevel(
  carrier: ILauncherCarrier,
  block: Blocks,
  seats: Blocks['seats'],
  level: MountLevel,
  { loadout }: IGalleryRoster,
  tonnage: number,
  gate: IFittingGate,
  own: readonly string[],
) {
  const { body, sleeves } = block;
  const table = fittedTable(carrier, seats);
  if (hardpointTableErrors(table).length) return;
  const verify = createGalleryVerifier(body, table, level, tonnage);
  if (
    !gate.allows(level, verify.checkLoadout(loadout), own) ||
    verify.checkLoadout([]).length ||
    verify.checkSections().length
  )
    return;
  const input = {
    assetId: table.chassisId,
    level,
    bodySurfaces: body,
    table,
    loadout,
    tonnage,
  };
  const { placements, surfaces } = assembleCustomMount(input);
  const alignment = swapAlignment(
    {
      level,
      sizing: { tonnage, chassisId: table.chassisId },
      seats,
      placements,
      loadout: [],
    },
    [],
  );
  if (alignment.length !== seats.length || alignment.some((row) => row.issue))
    return;
  const damage = [];
  for (const section of losses) {
    const omittedSections = sectionSubtree(section, table.configuration);
    const lost = assembleCustomMount({ ...input, omittedSections });
    const remaining = placements.filter(
      (p) => !omittedSections.includes(p.section),
    );
    if (
      remaining.length === placements.length ||
      !isDeepStrictEqual(lost.placements, remaining)
    )
      return;
    damage.push({ section, stockHash: surfaceDigest(lost.surfaces) });
  }
  return {
    carrierHash: carrier.surfaceHash,
    bodyHash: surfaceDigest(body),
    stockHash: surfaceDigest(surfaces),
    sleeves,
    seats,
    placements,
    alignment,
    losses: damage,
  };
}

type Proof = Readonly<
  Record<MountLevel, NonNullable<ReturnType<typeof fitLevel>>>
>;

export function fitVariantArmLaunchers(
  body: IMiniatureBody,
  print: IGalleryPrint,
  item: IGalleryPrint['stock'][number],
  levels: Carriers,
  gate = fittingGate(),
): Proof | undefined {
  const { id, status, roster } = item;
  if (status.issues || roster.heldTool || roster.secondTool) return;
  const rack = rackFor(body, print.asset, id, status.weapons);
  if (!rack) return;
  const high = armLauncherBlocks(print.studio.original, levels.studio, rack);
  const low =
    high && armLauncherBlocks(print.board.original, levels.board, rack);
  // Share the physical seats only after the board confirms the backing.
  // The two meshes still need their own cuts, shell indices and normals.
  if (
    !high ||
    !low ||
    high.seats.some((s, i) => {
      const b = low.seats[i],
        a = seatContact(s),
        p = seatContact(b);
      return (
        s.id !== b.id ||
        Math.hypot(...a.map((n, j) => n - p[j])) > 0.01 * s.anchor.rest.scale
      );
    })
  )
    return;
  const own = ownParts(high.seats, status.weapons);
  const studio = fitLevel(
    levels.studio,
    high,
    high.seats,
    MountLevel.Studio,
    roster,
    body.tonnage,
    gate,
    own,
  );
  const board =
    studio &&
    fitLevel(
      levels.board,
      low,
      high.seats,
      MountLevel.Board,
      roster,
      body.tonnage,
      gate,
      own,
    );
  if (studio && board) return { studio, board };
}

/** Reconstruct the selected casting from the verified source, never from
 * worker-provided triangles. The queue also replays the canonical roster. */
export function verifiedArmLaunchers(
  body: IMiniatureBody,
  asset: IMiniatureAsset,
  levels: Carriers,
  variant: {
    readonly stockId: string;
    readonly weapons: Weapons;
    readonly clear: boolean;
    readonly studio: readonly string[];
    readonly board: readonly string[];
  },
  proof: Proof,
): boolean {
  const { stockId, weapons } = variant;
  const rack = rackFor(body, asset, stockId, weapons);
  if (
    !rack ||
    !keepsOnlyGaps(variant, ownParts(proof?.studio?.seats ?? [], weapons))
  )
    return false;
  for (const level of LEVELS) {
    const fit = proof?.[level],
      carrier = levels[level],
      placed = placedGuns(weapons, variant[level]);
    if (
      !fit ||
      fit.carrierHash !== carrier.surfaceHash ||
      !Array.isArray(fit.sleeves) ||
      fit.sleeves.length !== 5 ||
      !Array.isArray(fit.seats) ||
      fit.seats.length !== (rack.pair ? 4 : 2) ||
      !Array.isArray(fit.placements) ||
      fit.placements.length !== placed.length ||
      !Array.isArray(fit.losses) ||
      fit.losses.length !== losses.length ||
      fit.losses.some((lost, i) => lost?.section !== losses[i]) ||
      !isDeepStrictEqual(fit.seats, proof.studio.seats)
    )
      return false;
    const hashes = [
      fit.carrierHash,
      fit.bodyHash,
      fit.stockHash,
      ...fit.losses.map((l) => l.stockHash),
    ];
    if (!distinctSurfaceHashes(hashes)) return false;
    const table = fittedTable(carrier, fit.seats);
    if (
      hardpointTableErrors(table).length ||
      fit.placements.some((p, i) => {
        const w = placed[i],
          seat = table.hardpoints.find((s) => s.id === p?.hardpointId);
        return (
          !seat ||
          seat.location !== w.location ||
          p.section !== seat.section ||
          p.instanceId !== w.instanceId ||
          p.style !== w.style
        );
      }) ||
      fit.seats.some(
        (s) =>
          fit.placements.filter((p) => p.hardpointId === s.id).length !== 1,
      )
    )
      return false;
    const expected = swapAlignment(
      {
        level,
        sizing: { tonnage: body.tonnage, chassisId: table.chassisId },
        seats: fit.seats,
        placements: fit.placements,
        loadout: [],
      },
      [],
    );
    if (!isDeepStrictEqual(fit.alignment, expected)) return false;
  }
  for (const level of LEVELS) {
    const fit = proof[level],
      carrier = levels[level];
    const block = armLauncherBlocks(
      readGalleryLevel(asset, level, galleryDir),
      carrier,
      rack,
    );
    if (
      !block ||
      !isDeepStrictEqual(fit.sleeves, block.sleeves) ||
      (level === MountLevel.Studio &&
        !isDeepStrictEqual(fit.seats, block.seats)) ||
      fit.bodyHash !== surfaceDigest(block.body)
    )
      return false;
  }
  return true;
}
