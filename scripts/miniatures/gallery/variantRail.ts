/**
 * A removable bracket is local to the requesting variant. Check the
 * stripped carrier again with the bracket installed before attributing
 * any stock fit to the blade. Never change the displayed carrier's cuts.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type {
  IMiniatureAsset,
  IMiniatureBody,
} from '@/components/gameplay/miniatureAssets/pack';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  hardpointTableErrors,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IGalleryRoster } from './rosters';
import type { IGalleryGeometry } from './types';

import { fittingGate, type IFittingGate } from './fittingIssues';
import { heldAssembly } from './heldAssembly';
import { heldToolPlan } from './heldTool';
import { galleryDir, readGalleryLevel } from './inputs';
import { exerciseLoadout, type GalleryTable } from './refine';
import { detailComparison } from './registration';
import {
  bladeOnlyArm,
  recoverRetractedTransfer,
  type IRetractedTransfer,
} from './retractedTransfer';
import { fitGallerySeats } from './seats';
import { replaceShoulderPod } from './shoulderRail';
import { replaceBarePod } from './slidingForearm';
import { distinctSurfaceHashes } from './stockHash';
import { replaceSwordPod, swordForearmPlan } from './swordForearm';
import { rosterWithGrip } from './toolPrint';
import { createGalleryVerifier } from './verify';

interface ICarrier {
  readonly table: GalleryTable;
  readonly surfaceHash: string;
}

function sourceProof(transfer: IRetractedTransfer) {
  const {
    donor,
    held,
    supportShells,
    sourceToFit,
    carrierCuff,
    donorCuff,
    recess,
    clearance,
    supports,
  } = transfer;
  return {
    instanceId: held.instanceId,
    inputHash: donor.inputHash,
    sourceHash: donor.sourceHash,
    shell: donor.shell,
    carrierCuff,
    donorCuff,
    supportShells,
    ...(transfer.pod ? { pod: transfer.pod } : {}),
    ...(transfer.shoulderPod ? { shoulderPod: transfer.shoulderPod } : {}),
    ...(transfer.swordPod ? { swordPod: transfer.swordPod } : {}),
    sourceToFit,
    recess,
    grip: held.grip,
    clearance,
    originalHash: surfaceDigest(donor.tool),
    supportHash: surfaceDigest(supports),
    bladeHash: surfaceDigest(held.tool),
  };
}

/** Only the requesting variant loses its old pod sockets. Preserve the
 * other seats and probe a real replacement on the new forearm. */
function withArm(
  table: GalleryTable,
  added: readonly S[],
  seat: ISeatHardpoint,
): GalleryTable {
  return {
    ...table,
    sections: [...table.sections, ...added],
    hardpoints: [
      ...table.hardpoints.filter((s) => s.location !== L.LEFT_ARM),
      seat,
    ],
  };
}

function installArm(
  transfer: IRetractedTransfer,
  surfaces: readonly IMiniatureSurface[],
) {
  const { pod, shoulderPod, swordPod, supports, held } = transfer;
  if (shoulderPod)
    return replaceShoulderPod(surfaces, shoulderPod, supports, held.tool);
  if (swordPod) return replaceSwordPod(surfaces, swordPod, supports, held.tool);
  if (pod) return replaceBarePod(surfaces, pod, supports, held.tool);
  return merge([...surfaces, ...supports]);
}

function fitRail(
  transfer: IRetractedTransfer,
  geometry: IGalleryGeometry,
  roster: IGalleryRoster,
  carrier: ICarrier,
  surfaces: readonly IMiniatureSurface[],
  tonnage: number,
  gate: IFittingGate,
  reference?: ISeatHardpoint,
) {
  if (
    !carrier.table.sectionCuts?.length ||
    carrier.surfaceHash !== surfaceDigest(surfaces)
  )
    return;
  const body = installArm(transfer, surfaces);
  if (!body) return;
  const added = transfer.addedSections;
  const extended = {
    ...geometry,
    sections: [...geometry.sections, ...added],
  };
  const held = { ...transfer.held, body };
  const { modelId: assetId, level } = held;
  const cuts = [...carrier.table.sectionCuts];
  const plan = transfer.swordPod
    ? swordForearmPlan(held, extended, cuts)
    : heldToolPlan(
        held,
        { surfaces: body, removals: [], warnings: [] },
        extended,
        { seed: cuts, refined: cuts },
      );
  if (!plan) return;
  let table: GalleryTable = { ...carrier.table, sectionCuts: plan.refined };
  let armSeat: ISeatHardpoint | undefined;
  if (added.length) {
    if (
      added.some((s) => table.sections.includes(s)) ||
      !bladeOnlyArm(roster, held.instanceId, held.equipmentId)
    )
      return;
    const arm = fitGallerySeats(
      body,
      extended,
      plan.refined,
      [],
      reference ? [reference] : [],
    ).filter((s) => s.location === L.LEFT_ARM);
    if (
      arm.length !== 1 ||
      arm[0].section !== S.LEFT_FOREARM ||
      (reference && detailComparison([reference], arm).some((d) => d.issue))
    )
      return;
    armSeat = arm[0];
    table = withArm(table, added, armSeat);
    if (hardpointTableErrors(table).length) return;
  }
  const assembly = heldAssembly(held, table, body);
  if (!(assembly.continuousGap > 0)) return;
  const verifier = createGalleryVerifier(
    body,
    table,
    level,
    tonnage,
    undefined,
    assembly,
  );
  const { loadout } = roster;
  const own = [held.instanceId, ...(armSeat ? [armSeat.id] : [])];
  if (
    !gate.allows(level, verifier.checkLoadout(loadout), own) ||
    verifier.checkSections().length
  )
    return;
  if (
    added.length &&
    (verifier.checkLoadout([]).length ||
      verifier.checkLoadout(
        exerciseLoadout(geometry.configuration, geometry.rearLocations ?? []),
      ).length)
  )
    return;
  const empty = assembleCustomMount({
    bodySurfaces: body,
    table,
    assetId,
    level,
    loadout,
    tonnage,
  }).surfaces;
  return {
    source: sourceProof(transfer),
    ...(armSeat ? { armSeat } : {}),
    carrierHash: carrier.surfaceHash,
    bodyHash: surfaceDigest(body),
    emptyHash: surfaceDigest(empty),
    stockHash: surfaceDigest(assembly.attach(empty)),
    continuousGap: assembly.continuousGap,
    lostWith: assembly.lostWith,
    sectionCuts: plan.refined,
  };
}

type RailFit = NonNullable<ReturnType<typeof fitRail>>;
interface IVariantRail {
  readonly donorId: string;
  readonly studio: RailFit;
  readonly board: RailFit;
}

export function fitVariantRail(
  transfer: Readonly<Record<MountLevel, IRetractedTransfer>>,
  geometry: IGalleryGeometry,
  original: IGalleryRoster,
  carriers: Readonly<Record<MountLevel, ICarrier>>,
  high: readonly IMiniatureSurface[],
  low: readonly IMiniatureSurface[],
  tonnage: number,
  gate = fittingGate(),
):
  | { readonly roster: IGalleryRoster; readonly rail: IVariantRail }
  | undefined {
  const roster = rosterWithGrip(original, transfer.studio.held);
  if (roster === original || roster.heldTool !== transfer.board.held.instanceId)
    return;
  const studio = fitRail(
    transfer.studio,
    geometry,
    roster,
    carriers.studio,
    high,
    tonnage,
    gate,
  );
  const board =
    studio &&
    fitRail(
      transfer.board,
      geometry,
      roster,
      carriers.board,
      low,
      tonnage,
      gate,
      studio.armSeat,
    );
  if (!studio || !board) return;
  return {
    roster,
    rail: { donorId: transfer.studio.donor.modelId, studio, board },
  };
}

/** Reconstruct the scale, setback, support and blade from the two verified
 * files. A borrowed piece cannot stand in for a missing native removal. */
export function verifiedVariantRail(
  body: IMiniatureBody,
  asset: IMiniatureAsset,
  carrier: ICarrier,
  level: MountLevel,
  stockId: string,
  instance: string,
  rail: IVariantRail,
): boolean {
  const donors = body.models.filter((a) => a.designId === stockId);
  const [donor] = donors;
  const proof = rail[level];
  if (
    !proof?.source ||
    !asset.designId ||
    donor?.id === asset.id ||
    donors.length !== 1 ||
    donor.id !== rail.donorId ||
    proof.source.instanceId !== instance ||
    proof.source.inputHash !== donor[level].sha256 ||
    proof.carrierHash !== carrier.surfaceHash ||
    !Array.isArray(proof.sectionCuts) ||
    !(proof.continuousGap > 0) ||
    !Number.isFinite(proof.continuousGap)
  )
    return false;
  const hashes = [
    proof.carrierHash,
    proof.bodyHash,
    proof.emptyHash,
    proof.stockHash,
  ];
  if (!distinctSurfaceHashes(hashes)) return false;
  if (!LEVELS.every((l) => rail[l]?.source?.instanceId === instance))
    return false;
  const replay = recoverRetractedTransfer(
    asset,
    readGalleryLevel(asset, level, galleryDir),
    donor,
    readGalleryLevel(donor, level, galleryDir),
    level,
    instance,
  );
  if (!replay) return false;
  const { owner } = replay.held;
  const parents = [...new Set(proof.sectionCuts.map((c) => c.section))].filter(
    (section) =>
      sectionSubtree(section, carrier.table.configuration).includes(owner),
  );
  if (
    !parents.includes(owner) ||
    !parents.includes(S.LEFT_FOREARM) ||
    !parents.includes(S.LEFT_TORSO) ||
    !isDeepStrictEqual(parents, proof.lostWith)
  )
    return false;
  const expected = sourceProof(replay);
  const added = replay.addedSections;
  if (added.length) {
    const seat = proof.armSeat;
    if (
      !seat ||
      seat.location !== L.LEFT_ARM ||
      seat.section !== S.LEFT_FOREARM ||
      added.some(
        (s) =>
          carrier.table.sections.includes(s) ||
          !proof.sectionCuts.some((c) => c.section === s),
      ) ||
      !parents.includes(S.LEFT_SHOULDER) ||
      !parents.includes(S.LEFT_UPPER_ARM) ||
      hardpointTableErrors(
        withArm(
          { ...carrier.table, sectionCuts: proof.sectionCuts },
          added,
          seat,
        ),
      ).length ||
      !rail.studio.armSeat ||
      !rail.board.armSeat ||
      detailComparison([rail.studio.armSeat], [rail.board.armSeat]).some(
        (d) => d.issue,
      )
    )
      return false;
  } else if (proof.armSeat !== undefined) return false;
  return isDeepStrictEqual(expected, proof.source);
}
