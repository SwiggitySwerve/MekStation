/**
 * The CLR-05-X has one spike cluster per side torso. Both mounts are
 * independent of the OC carrier's removal score and of its ranged seats.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type {
  IMiniatureAsset,
  IMiniatureBody,
} from '@/components/gameplay/miniatureAssets/pack';
import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';

import { assembleMountSurfaces } from '@/components/gameplay/miniatureAssets/assembleMount';
import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { hardpointTableErrors } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  omitSectionParts,
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { describeMountStyle } from '@/components/gameplay/miniatureWorkshop/loadout/mountStyle';
import { createSourceMountIdAllocator } from '@/services/units/unitLoaderService/mountInstanceId';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { GalleryTable } from './refine';
import type { IGalleryRoster } from './rosters';

import { segmentBodySurfaces } from '../meshMemory';
import { crosses, meshTree } from '../mounts/checks';
import { checkedGalleryUnit } from '../mounts/hardpoints';
import { galleryDir, readGalleryLevel } from './inputs';
import { rosterStatus } from './rosters';
import {
  CELERITY_OC as carrierId,
  CELERITY_REFERENCE as reference,
  spikeClusters,
} from './spikeClusters';
import { candidateLibrary } from './stockPieces';
import { countOpenSeams } from './verifySeams';

const donorId = 'celerity-clr-05-x';

interface ICarrier {
  readonly table: GalleryTable;
  readonly surfaceHash: string;
}
type Levels = Readonly<Record<MountLevel, ICarrier>>;

export function canFitSpikes(
  body: Pick<IMiniatureBody, 'referenceId'>,
): boolean {
  return body.referenceId === reference;
}

function sourceFor(
  body: IMiniatureBody,
  asset: IMiniatureAsset,
  stockId: string,
) {
  if (!canFitSpikes(body) || stockId !== donorId || asset.id !== carrierId)
    return;
  function identified(id: string) {
    if (!body.variantIds.includes(id) || !body.emptyRosterIds?.includes(id))
      return;
    const matches = body.models.filter((m) => m.designId === id || m.id === id);
    const [m] = matches;
    if (
      matches.length === 1 &&
      m.id === id &&
      m.designId === id &&
      m.source === reference
    )
      return m;
  }
  const donor = identified(donorId);
  if (
    !donor ||
    donor.sourceHash === asset.sourceHash ||
    !isDeepStrictEqual(identified(carrierId), asset)
  )
    return;
  return donor;
}

/** Use the same slots and listed IDs as the loader. A different facing,
 * an extra mount or a different design needs its own physical fit. */
function stockPair() {
  const unit = checkedGalleryUnit(donorId, C.QUAD);
  const cells = unit.criticalSlots as IRawSerializedUnit['criticalSlots'];
  if (
    !cells ||
    Object.values(cells)
      .flat()
      .filter((s) => s === 'Spikes').length !== 2
  )
    return;
  const pair = [];
  const next = createSourceMountIdAllocator();
  for (const name of ['LEFT_TORSO', 'RIGHT_TORSO'] as const) {
    const slot = cells[name]?.indexOf('Spikes') ?? -1;
    if (slot < 0) return;
    const location = L[name],
      key = next(location, 'spikes');
    pair.push({ section: S[name], key, location, slot });
  }
  return pair;
}
type Pair = NonNullable<ReturnType<typeof stockPair>>;

function fitLevel(
  asset: IMiniatureAsset,
  donor: IMiniatureAsset,
  carrier: ICarrier,
  level: MountLevel,
  pair: Pair,
  directory: string,
) {
  const { table, surfaceHash: carrierHash } = carrier;
  const cuts = table.sectionCuts;
  if (
    table.chassisId !== asset.id ||
    table.configuration !== C.QUAD ||
    !table.rigid ||
    !cuts?.length ||
    hardpointTableErrors(table).length
  )
    return;
  const raw = readGalleryLevel(asset, level, directory);
  if (surfaceDigest(raw) !== carrierHash) return;
  const fit = spikeClusters(
    readGalleryLevel(donor, level, directory),
    raw,
    cuts,
    level,
  );
  if (!fit) return;
  const { registration, lateral, raise } = fit;
  const pieces = fit.pieces.map(({ proof, surfaces, tree }, i) => {
    const { key, section } = pair[i];
    return { key, section, surfaces, tree, proof: { key, section, ...proof } };
  });
  const identity = { bodyId: asset.id, level };

  function assemble(omitted: readonly S[]) {
    const { surfaces } = segmentBodySurfaces(raw, omitted, cuts);
    const hull = meshTree(surfaces);
    const present = omitSectionParts(pieces, omitted);
    if (
      pieces.some((p) => crosses(p.tree, hull) !== present.includes(p)) ||
      countOpenSeams(
        raw,
        surfaces,
        cuts!.filter((c) => omitted.includes(c.section)),
      )
    )
      return;
    const remaining = present.map((p) => p.key);
    const body = merge(surfaces);
    // A head loss can remove the entire eye material bucket.
    const library = candidateLibrary(identity, body, pieces);
    const stockHash = surfaceDigest(
      merge([...body, ...present.flatMap((p) => p.surfaces)]),
    );
    assembleMountSurfaces({
      mountId: asset.id,
      level,
      body,
      library,
      pieces: remaining,
      surfaceHash: stockHash,
    });
    return { remaining, stockHash };
  }

  const intact = assemble([]);
  if (!intact) return;
  const losses = [];
  for (const { section } of cuts) {
    const damage = assemble(sectionSubtree(section, C.QUAD));
    if (!damage || damage.stockHash === intact.stockHash) return;
    losses.push({ section, ...damage });
  }
  return {
    inputHash: donor[level].sha256,
    carrierHash,
    registration,
    lateral,
    raise,
    pieces: pieces.map((p) => p.proof),
    stockHash: intact.stockHash,
    losses,
  };
}

function fitBoth(
  asset: IMiniatureAsset,
  donor: IMiniatureAsset,
  levels: Levels,
  pair: Pair,
  directory: string,
) {
  const studio = fitLevel(
    asset,
    donor,
    levels.studio,
    MountLevel.Studio,
    pair,
    directory,
  );
  const board =
    studio &&
    fitLevel(asset, donor, levels.board, MountLevel.Board, pair, directory);
  if (!studio || !board) return;
  const high = studio.registration,
    low = board.registration;
  if (
    Math.abs(high.scale - low.scale) > 0.0001 ||
    high.forward.some((n, i) => Math.abs(n - low.forward[i]) > 0.0001) ||
    studio.pieces.some(({ frame }, i) =>
      frame.origin.some(
        (n, j) => Math.abs(n - board.pieces[i].frame.origin[j]) > 0.01,
      ),
    )
  )
    return;
  return { donorId, sourceHash: donor.sourceHash, studio, board };
}
type Proof = NonNullable<ReturnType<typeof fitBoth>>;

export function fitVariantSpikes(
  body: IMiniatureBody,
  asset: IMiniatureAsset,
  stockId: string,
  roster: IGalleryRoster,
  levels: Levels,
  directory: string,
):
  | {
      readonly roster: IGalleryRoster;
      readonly status: ReturnType<typeof rosterStatus>;
      readonly proof: Proof;
    }
  | undefined {
  const donor = sourceFor(body, asset, stockId);
  if (
    !donor ||
    roster.heldTool ||
    roster.secondTool ||
    roster.unresolved.length ||
    // Heat sinks and other internal gear are not on the figure.
    roster.loadout.filter((m) => !describeMountStyle(m).style.internal)
      .length !== 2 ||
    roster.warnings.length !== 2
  )
    return;
  const pair = stockPair();
  if (
    !pair ||
    pair.some(({ key, location, slot }) => {
      const m = roster.loadout.find((p) => p.instanceId === key);
      return (
        !m ||
        m.equipmentId !== 'spikes' ||
        m.location !== location ||
        m.isRearMounted !== false ||
        m.slots?.length !== 1 ||
        m.slots[0] !== slot ||
        m.splitSlots ||
        m.spreadSlots ||
        !roster.warnings.includes('missing-style:' + key)
      );
    })
  )
    return;
  const cleaned = { ...roster, warnings: [] };
  const status = rosterStatus(cleaned, true);
  if (!status.unarmed) return;
  const proof = fitBoth(asset, donor, levels, pair, directory);
  if (proof) return { roster: cleaned, status, proof };
}

/** Re-read both labelled GLBs and replay the section cuts. The count of
 * clear variants cannot be increased by deleting a failed proof. */
export function verifiedVariantSpikes(
  body: IMiniatureBody,
  asset: IMiniatureAsset,
  levels: Levels,
  variant: {
    readonly stockId: string;
    readonly spikes?: Proof;
    readonly clear: boolean;
    readonly weapons: readonly unknown[];
    readonly warnings: readonly string[];
    readonly unresolved: readonly string[];
    readonly studio: readonly string[];
    readonly board: readonly string[];
  },
): boolean {
  const { stockId, spikes } = variant;
  if (spikes === undefined)
    return !(canFitSpikes(body) && stockId === donorId && variant.clear);
  const donor = sourceFor(body, asset, stockId);
  if (
    !donor ||
    !spikes ||
    spikes.donorId !== donor.id ||
    spikes.sourceHash !== donor.sourceHash ||
    !variant.clear ||
    variant.weapons.length ||
    variant.warnings.length ||
    variant.unresolved.length ||
    variant.studio.length ||
    variant.board.length
  )
    return false;
  for (const level of LEVELS) {
    const fit = spikes[level];
    if (
      !fit ||
      fit.inputHash !== donor[level].sha256 ||
      fit.carrierHash !== levels[level].surfaceHash ||
      !(fit.lateral > 0) ||
      fit.losses?.length !== levels[level].table.sectionCuts?.length
    )
      return false;
  }
  const pair = stockPair();
  return (
    !!pair &&
    isDeepStrictEqual(spikes, fitBoth(asset, donor, levels, pair, galleryDir))
  );
}
