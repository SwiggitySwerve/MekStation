/**
 * A sword variant exchanges only its gripping hand. Keep the selected
 * carrier's removal count, ordinary poses and custom sockets unchanged.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type {
  IMiniatureAsset,
  IMiniatureBody,
} from '@/components/gameplay/miniatureAssets/pack';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  hardpointTableErrors,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IHeldTool } from './heldTool';
import type { GalleryTable } from './refine';
import type { IGalleryRoster } from './rosters';
import type { IGalleryPrint } from './selection';

import { physicalSectionsForBody } from '../mounts/hardpoints';
import { fittingGate, type IFittingGate } from './fittingIssues';
import { heldAssembly } from './heldAssembly';
import { galleryDir, readGalleryLevel } from './inputs';
import { distinctSurfaceHashes } from './stockHash';
import { galleryBounds } from './stripMesh';
import { registerSwordHand, replaceSwordHand, swordPoses } from './swordHand';
import { pairedGrip } from './toolGrip';
import { rosterWithGrip } from './toolPrint';
import { createGalleryVerifier } from './verify';

interface ICarrier {
  readonly table: GalleryTable;
  readonly surfaceHash: string;
}
type Mesh = IHeldTool['body'];

function poseFor(body: Pick<IMiniatureBody, 'referenceId'>, stockId?: string) {
  return swordPoses.find(
    (p) =>
      p.carrier === body.referenceId &&
      (stockId === undefined || p.donor === stockId),
  );
}

export function canFitVariantSword(
  body: Pick<IMiniatureBody, 'referenceId'>,
  stockId?: string,
): boolean {
  return !!poseFor(body, stockId);
}

function match(
  body: IMiniatureBody,
  carrier: IMiniatureAsset,
  stockId: string,
) {
  const pose = poseFor(body, stockId);
  if (!pose || carrier.id !== pose.carrier) return;
  const targets = body.models.filter((m) => m.designId === pose.carrier);
  const donors = body.models.filter((m) => m.designId === stockId);
  const [donor] = donors;
  if (
    targets.length !== 1 ||
    !isDeepStrictEqual(targets[0], carrier) ||
    donors.length !== 1 ||
    donor.id !== stockId ||
    donor.sourceHash === carrier.sourceHash ||
    [donor, carrier].some((m) => m.source !== pose.carrier)
  )
    return;
  return { pose, donor, carrier };
}
type Pair = NonNullable<ReturnType<typeof match>>;

/** The ranged wrist socket is on the surviving cuff, outside the new
 * hand cut. The damage verifier must prove it stays attached there. */
export function swordTable(
  base: GalleryTable,
  handCut: ISectionCut,
): GalleryTable {
  return {
    ...base,
    hardpoints: base.hardpoints.map((s) =>
      s.location === L.RIGHT_ARM && s.section === S.RIGHT_HAND
        ? { ...s, section: S.RIGHT_FOREARM }
        : s,
    ),
    sectionCuts: [
      ...(base.sectionCuts ?? []).filter((c) => c.section !== S.RIGHT_HAND),
      handCut,
    ],
  };
}

function fitLevel(
  pair: Pair,
  level: MountLevel,
  original: Mesh,
  bare: Mesh,
  carrier: ICarrier,
  instanceId: string,
  roster: IGalleryRoster,
  directory: string,
  tonnage: number,
  gate: IFittingGate,
) {
  const { donor, pose, carrier: asset } = pair;
  if (
    carrier.table.chassisId !== asset.id ||
    surfaceDigest(bare) !== carrier.surfaceHash ||
    !carrier.table.sectionCuts?.some((c) => c.section === S.RIGHT_HAND)
  )
    return;
  const raw = readGalleryLevel(donor, level, directory);
  const source = registerSwordHand(original, raw, pose);
  const swapped = source && replaceSwordHand(bare, source);
  if (!source || !swapped) return;
  const { body, handCut, continuousGap, removed } = swapped;
  const { tool, evidence, original: artist } = source;
  const held: IHeldTool = {
    modelId: asset.id,
    sourceHash: asset.sourceHash,
    inputHash: asset[level].sha256,
    instanceId,
    level,
    body,
    tool,
    grip: evidence.grip,
    sourceToFit: evidence.sourceToFit,
    originalTool: artist.tool,
    shell: evidence.shells[0],
    shells: evidence.shells,
    shaft: evidence.shaft,
    equipmentId: 'sword',
    location: L.RIGHT_ARM,
    owner: S.RIGHT_HAND,
  };
  const fitted = rosterWithGrip(roster, held);
  if (fitted === roster) return;
  const table = swordTable(carrier.table, handCut);
  if (hardpointTableErrors(table).length) return;
  const assembly = heldAssembly(held, table, body);
  if (!(assembly.continuousGap > 0)) return;
  const check = createGalleryVerifier(
    body,
    table,
    level,
    tonnage,
    undefined,
    assembly,
  );
  if (
    !gate.allows(level, check.checkLoadout(fitted.loadout), [instanceId]) ||
    check.checkLoadout([]).length ||
    check.checkSections().length
  )
    return;
  const empty = assembleCustomMount({
    assetId: asset.id,
    bodySurfaces: body,
    table,
    level,
    loadout: fitted.loadout,
    tonnage,
  });
  const proof = {
    source: {
      ...evidence,
      inputHash: donor[level].sha256,
      sourceHash: donor.sourceHash,
      instanceId,
    },
    carrierHash: carrier.surfaceHash,
    bodyHash: surfaceDigest(body),
    emptyHash: surfaceDigest(empty.surfaces),
    stockHash: surfaceDigest(assembly.attach(empty.surfaces)),
    removed,
    handCut,
    continuousGap,
    lostWith: assembly.lostWith,
  };
  return {
    held,
    roster: fitted,
    proof,
    donorHeight: galleryBounds(raw).height,
  };
}

type Proof = NonNullable<ReturnType<typeof fitLevel>>['proof'];
interface IVariantSword {
  readonly donorId: string;
  readonly studio: Proof;
  readonly board: Proof;
}

export function fitVariantSword(
  body: IMiniatureBody,
  print: IGalleryPrint,
  item: IGalleryPrint['stock'][number],
  levels: Readonly<Record<MountLevel, ICarrier>>,
  high: Mesh,
  low: Mesh,
  directory: string,
  gate = fittingGate(),
): { roster: IGalleryRoster; sword: IVariantSword } | undefined {
  const { id, roster } = item;
  const pair = match(body, print.asset, id);
  if (
    !pair ||
    print.geometry.rigid ||
    print.geometry.configuration !== C.BIPED ||
    [print.studio, print.board].some(
      (fit) => fit.heldTool || fit.observedTool || fit.secondTool,
    ) ||
    item.status.issues !== 1 ||
    roster.heldTool ||
    roster.secondTool
  )
    return;
  const sections = physicalSectionsForBody(id, C.BIPED);
  if (
    ![S.RIGHT_HAND, S.RIGHT_FOREARM, S.RIGHT_UPPER_ARM].every(
      (s) => sections.includes(s) && print.geometry.sections.includes(s),
    )
  )
    return;
  const swords = roster.loadout.filter((m) => m.equipmentId === 'sword');
  if (
    swords.length !== 1 ||
    !swords[0].instanceId ||
    swords[0].location !== L.RIGHT_ARM ||
    swords[0].isRearMounted !== false
  )
    return;
  const run = (level: MountLevel, bare: Mesh) =>
    fitLevel(
      pair,
      level,
      print[level].original,
      bare,
      levels[level],
      swords[0].instanceId,
      roster,
      directory,
      body.tonnage,
      gate,
    );
  const studio = run(MountLevel.Studio, high),
    board = studio && run(MountLevel.Board, low);
  if (
    !studio ||
    !board ||
    !pairedGrip(studio.held, board.held, galleryBounds(high).height)
  )
    return;
  const a = studio.proof.source,
    b = board.proof.source;
  if (
    Math.abs(a.sourceToFit.scale / b.sourceToFit.scale - 1) > 0.01 ||
    !pairedGrip(
      { ...studio.held, grip: a.sourceGrip },
      { ...board.held, grip: b.sourceGrip },
      studio.donorHeight,
    )
  )
    return;
  return {
    roster: studio.roster,
    sword: { donorId: id, studio: studio.proof, board: board.proof },
  };
}

/** Reconstruct the donor grip and whole transformed hand from the verified
 * gallery inputs. The worker queue separately replays the final bare mesh,
 * canonical loadout, section damage and assembled hashes. */
export function verifiedVariantSword(
  body: IMiniatureBody,
  asset: IMiniatureAsset,
  carrier: ICarrier,
  level: MountLevel,
  stockId: string,
  instance: string,
  sword: IVariantSword,
): boolean {
  const pair = match(body, asset, stockId),
    proof = sword?.[level];
  if (
    !pair ||
    !proof?.source ||
    sword.donorId !== stockId ||
    proof.source.instanceId !== instance ||
    proof.source.inputHash !== pair.donor[level].sha256 ||
    proof.source.sourceHash !== pair.donor.sourceHash ||
    proof.carrierHash !== carrier.surfaceHash ||
    !(proof.continuousGap > 0) ||
    !Number.isFinite(proof.continuousGap) ||
    !Array.isArray(proof.removed) ||
    proof.removed.length !== pair.pose.handCount ||
    !Array.isArray(proof.source.handShells) ||
    proof.source.handShells.length !== pair.pose.handCount ||
    proof.handCut?.section !== S.RIGHT_HAND
  )
    return false;
  const hashes = [
    proof.carrierHash,
    proof.bodyHash,
    proof.emptyHash,
    proof.stockHash,
  ];
  if (!distinctSurfaceHashes(hashes)) return false;
  const table = swordTable(carrier.table, proof.handCut);
  const parents = [...new Set(table.sectionCuts?.map((c) => c.section))].filter(
    (s) => sectionSubtree(s, table.configuration).includes(S.RIGHT_HAND),
  );
  if (
    ![S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM, S.RIGHT_HAND].every(
      (s) => parents.includes(s),
    ) ||
    !isDeepStrictEqual(parents, proof.lostWith) ||
    hardpointTableErrors(table).length
  )
    return false;
  const original = registerSwordHand(
    readGalleryLevel(asset, level, galleryDir),
    readGalleryLevel(pair.donor, level, galleryDir),
    pair.pose,
  );
  return (
    !!original &&
    isDeepStrictEqual(original.handCut, proof.handCut) &&
    isDeepStrictEqual(proof.source, {
      ...original.evidence,
      inputHash: pair.donor[level].sha256,
      sourceHash: pair.donor.sourceHash,
      instanceId: instance,
    })
  );
}
