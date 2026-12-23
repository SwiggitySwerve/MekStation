/**
 * Bind grip proofs to the original artist print, each roster instance,
 * the final carrier and the actual hierarchy used for loss.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type {
  IMiniatureAsset,
  IMiniatureBody,
} from '@/components/gameplay/miniatureAssets/pack';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  type MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  composeFrames,
  invertFrame,
  rotation,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { validateFrame } from '@/components/gameplay/miniatureHierarchy/hardpointGeometry';
import {
  SectionId as S,
  effectiveSection,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import type { IHeldTool } from './heldTool';
import type { prepareBody } from './prepare';

import { projectToolFrame, projectToolSize } from './alignment';
import { recoverWristPair } from './armTools';
import { keepsOnlyGaps } from './fittingIssues';
import { readGalleryLevel, galleryDir } from './inputs';
import { canFitMantisLance, verifiedMantisLance } from './mantisLance';
import { OBSERVED_SWORD_WARNING } from './observedSword';
import { recoverRetractableBlade } from './retractableBlade';
import { isSurfaceHash } from './stockHash';
import { complementaryTools, pairedWristKind } from './toolPair';
import { verifiedVariantRail } from './variantRail';
import { canFitVariantSword, verifiedVariantSword } from './variantSword';

type Candidate = Awaited<ReturnType<typeof prepareBody>>['record'];
type Level = Candidate['levels'][MountLevel];
type Evidence = NonNullable<Level['heldTool']>;
type Alternate = NonNullable<Level['alternateTools']>[number];

function unitFrame(frame: IFrame | undefined): boolean {
  const errors: string[] = [];
  validateFrame(frame, 'gallery grip', errors);
  return !errors.length && frame?.scale === 1;
}

/** Cross products may produce -0. A JSON round trip preserves the exact
 * numeric coordinates but drops the sign of zero. Never round a grip. */
function sameFrame(a: IFrame, b: IFrame): boolean {
  return (
    a.scale === b.scale &&
    (['origin', 'forward', 'up'] as const).every(
      (key) =>
        a[key].length === b[key].length &&
        a[key].every((n, i) => n === b[key][i]),
    )
  );
}

/** A rotated original must preserve its source and clear the final carrier.
 * The trace checks the angle for either a sword yaw or a hatchet roll.
 * A donor transfer has two independently measured grip frames instead. */
function validPose(tool: Evidence): boolean {
  const { originalSurfaceHash, sourceToFit, adjustment, surfaceHash } = tool;
  if (!sourceToFit)
    return (
      sourceToFit === undefined &&
      adjustment === undefined &&
      (originalSurfaceHash === undefined || originalSurfaceHash === surfaceHash)
    );
  if (
    !unitFrame(sourceToFit) ||
    !isSurfaceHash(originalSurfaceHash) ||
    originalSurfaceHash === surfaceHash ||
    !(tool.continuousGap > 0)
  )
    return false;
  if (tool.equipmentId === 'smallvibroblade') return adjustment === undefined;
  if (
    !adjustment ||
    !Number.isFinite(adjustment) ||
    Math.abs(adjustment) > Math.PI
  )
    return false;
  const [x, y, z] = rotation(sourceToFit);
  return Math.abs(x[0] + y[1] + z[2] - 1 - 2 * Math.cos(adjustment)) < 1e-9;
}

function validOwner(tool: Evidence): boolean {
  if (effectiveSection(tool.owner, tool.location) !== tool.owner) return false;
  if (pairedWristKind(tool.equipmentId))
    return (
      (tool.owner === S.LEFT_FOREARM || tool.owner === S.RIGHT_FOREARM) &&
      tool.continuousGap > 0
    );
  if (
    tool.equipmentId === 'mediumvibroblade' ||
    tool.equipmentId === 'retractable-blade'
  ) {
    return (
      tool.owner === S.LEFT_FOREARM &&
      tool.sourceToFit === undefined &&
      tool.adjustment === undefined &&
      tool.continuousGap > 0
    );
  }
  return tool.owner === S.RIGHT_HAND || tool.owner === S.LEFT_HAND;
}

function measuredTool(record: Candidate, tool: Evidence) {
  const rows = record.alignment.filter(
    (a) => a.level === tool.level && a.instanceId === tool.instanceId,
  );
  if (rows.length !== 1) return false;
  const expected = projectToolFrame(tool.owner, tool.grip);
  const [row] = rows;
  return (
    row.seat === expected.seat &&
    row.source === expected.source &&
    row.yaw === expected.yaw &&
    row.pitch === expected.pitch &&
    row.roll === expected.roll
  );
}

function validGrip(
  tool: Evidence,
  asset: IMiniatureAsset,
  level: MountLevel,
  fit: Level,
): boolean {
  const { owner, lostWith } = tool;
  const parents = [
    ...new Set(fit.table.sectionCuts?.map((c) => c.section)),
  ].filter((id) => sectionSubtree(id, fit.table.configuration).includes(owner));
  return (
    tool.modelId === asset.id &&
    tool.level === level &&
    tool.inputHash === asset[level].sha256 &&
    tool.sourceHash === asset.sourceHash &&
    !!tool.instanceId &&
    validOwner(tool) &&
    parents.includes(owner) &&
    isDeepStrictEqual(lostWith, parents) &&
    Number.isSafeInteger(tool.shell) &&
    tool.shell >= 0 &&
    unitFrame(tool.grip) &&
    Number.isFinite(tool.continuousGap) &&
    validPose(tool) &&
    tool.emptyHash !== tool.stockHash &&
    [tool.surfaceHash, tool.stockHash, tool.emptyHash].every(isSurfaceHash) &&
    !fit.stockPlacements.some((p) => p.instanceId === tool.instanceId)
  );
}

/** A transfer uses an unscaled rigid frame between two measured grips.
 * It cannot replace the native tool of the depicted stock appearance. */
function validTransfer(
  tool: Alternate,
  primary: Evidence,
  body: IMiniatureBody,
  record: Candidate,
): boolean {
  const { donor } = tool;
  if (
    !donor ||
    !unitFrame(donor.grip) ||
    !tool.sourceToFit ||
    !tool.originalSurfaceHash ||
    tool.equipmentId !== 'smallvibroblade' ||
    primary.equipmentId !== 'sword' ||
    tool.owner !== primary.owner ||
    tool.owner !== S.RIGHT_HAND ||
    tool.adjustment !== undefined ||
    !(tool.continuousGap > 0) ||
    tool.instanceId === primary.instanceId ||
    tool.stockHash === primary.stockHash ||
    tool.surfaceHash === primary.surfaceHash ||
    tool.surfaceHash === tool.originalSurfaceHash ||
    !sameFrame(tool.grip, primary.grip) ||
    !sameFrame(
      tool.sourceToFit,
      composeFrames(primary.grip, invertFrame(donor.grip)),
    )
  )
    return false;
  const sources = body.models.filter((m) => m.designId === donor.stockId);
  const source = sources[0];
  return (
    sources.length === 1 &&
    source.id !== record.modelId &&
    source.id === donor.modelId &&
    source.sourceHash === donor.sourceHash &&
    source[tool.level].sha256 === donor.inputHash &&
    Array.isArray(donor.shells) &&
    donor.shells.length === 5 &&
    new Set(donor.shells).size === donor.shells.length &&
    donor.shells.every((n) => Number.isSafeInteger(n) && n >= 0) &&
    donor.shells.includes(tool.shell) &&
    record.variants.some(
      (v) => v.stockId === donor.stockId && v.heldTool === tool.instanceId,
    )
  );
}

export function verifiedToolEvidence(
  body: IMiniatureBody,
  asset: IMiniatureAsset,
  record: Candidate,
  level: MountLevel,
): boolean {
  const fit = record.levels[level];
  const {
    heldTool,
    secondTool,
    observedTool,
    warnings,
    removals,
    alternateTools = [],
  } = fit;
  const selected = record.variants.find((v) => v.stockId === record.stockId);
  const bound = selected?.heldTool;
  const shown = heldTool ?? observedTool;
  if (shown && !validGrip(shown, asset, level, fit)) return false;
  if (selected?.secondTool !== secondTool?.instanceId) return false;
  if (
    secondTool &&
    (!heldTool ||
      observedTool ||
      alternateTools.length ||
      !complementaryTools(heldTool, secondTool) ||
      !validGrip(secondTool, asset, level, fit) ||
      !measuredTool(record, secondTool) ||
      secondTool.emptyHash === heldTool.emptyHash ||
      secondTool.stockHash !== heldTool.stockHash ||
      secondTool.surfaceHash === heldTool.surfaceHash ||
      record.checks.paired < 2 ||
      record.checks.requested < 2 ||
      LEVELS.some(
        (l) =>
          record.levels[l].secondTool?.instanceId !== secondTool.instanceId,
      ))
  )
    return false;
  if (
    bound !== heldTool?.instanceId ||
    (heldTool &&
      (!asset.designId ||
        !bound ||
        !(secondTool
          ? pairedWristKind(heldTool.equipmentId)
          : [
              'sword',
              'hatchet',
              'mace',
              'mediumvibroblade',
              'retractable-blade',
            ].includes(heldTool.equipmentId)) ||
        LEVELS.some((l) => {
          const other = record.levels[l].heldTool;
          return (
            other?.equipmentId !== heldTool.equipmentId ||
            other.owner !== heldTool.owner ||
            other.adjustment !== heldTool.adjustment
          );
        }) ||
        !measuredTool(record, heldTool))) ||
    warnings.includes(OBSERVED_SWORD_WARNING) !== Boolean(observedTool) ||
    (observedTool &&
      (asset.designId ||
        heldTool ||
        observedTool.equipmentId !== 'sword' ||
        observedTool.owner !== S.RIGHT_HAND ||
        observedTool.sourceToFit ||
        observedTool.adjustment !== undefined ||
        !selected?.warnings.includes(
          'missing-style:' + observedTool.instanceId,
        ) ||
        selected.clear ||
        record.checks.removals ||
        record.checks.geometry ||
        record.checks.paired !== removals.length ||
        record.checks.requested !== removals.length + 1 ||
        record.alignment.some(
          (a) => a.instanceId === observedTool.instanceId,
        ) ||
        LEVELS.some(
          (l) =>
            record.levels[l].observedTool?.instanceId !==
            observedTool.instanceId,
        )))
  )
    return false;
  const variants = record.variants.filter(
    (v) =>
      !v.rail && !v.sword && !v.lance && v.heldTool && v.heldTool !== bound,
  );
  if (
    !Array.isArray(alternateTools) ||
    variants.length !== alternateTools.length
  )
    return false;
  for (const v of record.variants) {
    if (v.lance !== undefined) {
      if (
        heldTool?.equipmentId !== 'claw' ||
        secondTool?.owner !== S.RIGHT_FOREARM ||
        v.rail !== undefined ||
        v.sword !== undefined ||
        v.armLaunchers !== undefined ||
        v.spikes !== undefined ||
        v.shieldFit !== undefined ||
        !v.heldTool ||
        !keepsOnlyGaps(v, [v.heldTool]) ||
        v.secondTool !== undefined ||
        v.warnings.length ||
        v.unresolved.length ||
        v.weapons.some((m) => m.instanceId === v.heldTool) ||
        !verifiedMantisLance(
          body,
          asset,
          fit,
          level,
          v.stockId,
          v.heldTool,
          v.lance,
        )
      )
        return false;
      continue;
    }
    // Without a fit the variant still has no style for its melee weapon.
    const claimed = !v.warnings?.some((w) => w.startsWith('missing-style:'));
    if (canFitMantisLance(body, v.stockId) && (claimed || v.heldTool))
      return false;
    if (v.secondTool !== (v.heldTool ? selected?.secondTool : undefined))
      return false;
    if (!v.heldTool) {
      if (
        v.rail !== undefined ||
        v.sword !== undefined ||
        (claimed &&
          record.modelId === body.referenceId &&
          canFitVariantSword(body, v.stockId))
      )
        return false;
      continue;
    }
    if (
      [v.heldTool, v.secondTool].some(
        (id) =>
          id !== undefined &&
          (v.warnings.includes('missing-style:' + id) ||
            v.unresolved.includes(id) ||
            v.weapons.some((m) => m.instanceId === id)),
      )
    )
      return false;
    if (v.sword !== undefined) {
      if (
        shown ||
        v.rail !== undefined ||
        v.armLaunchers !== undefined ||
        v.spikes !== undefined ||
        !keepsOnlyGaps(v, [v.heldTool]) ||
        v.unresolved.length ||
        v.stockId === record.stockId ||
        v.secondTool ||
        !verifiedVariantSword(
          body,
          asset,
          fit,
          level,
          v.stockId,
          v.heldTool,
          v.sword,
        )
      )
        return false;
      continue;
    }
    if (v.rail) {
      const arm = v.rail[level]?.armSeat;
      if (
        shown ||
        v.stockId === record.stockId ||
        v.secondTool ||
        !keepsOnlyGaps(v, [v.heldTool, ...(arm ? [arm.id] : [])]) ||
        !verifiedVariantRail(
          body,
          asset,
          fit,
          level,
          v.stockId,
          v.heldTool,
          v.rail,
        )
      )
        return false;
      continue;
    }
    if (!heldTool) return false;
    if (v.heldTool === bound) continue;
    const grip = alternateTools.find((t) => t.donor?.stockId === v.stockId);
    if (
      !grip ||
      !validGrip(grip, asset, level, fit) ||
      !validTransfer(grip, heldTool, body, record)
    )
      return false;
  }
  return true;
}

/** Reconstruct the verified native wrist geometry only after both level
 * records have passed their inexpensive structural checks. Shell indices
 * and measured arm orientations come from the original GLB, not a worker. */
export function verifiedWristSources(
  asset: IMiniatureAsset,
  record: Candidate,
): boolean {
  for (const level of LEVELS) {
    const { heldTool: first, secondTool: second } = record.levels[level];
    if (!first) continue;
    const kind = first.equipmentId;
    if (!pairedWristKind(kind) && kind !== 'retractable-blade') continue;
    const source = readGalleryLevel(asset, level, galleryDir);
    function matches(tool: IHeldTool | undefined, claim: Evidence): boolean {
      if (
        !tool ||
        tool.instanceId !== claim.instanceId ||
        tool.equipmentId !== claim.equipmentId ||
        tool.shell !== claim.shell ||
        tool.shaft !== claim.shaft ||
        tool.owner !== claim.owner ||
        tool.fastener !== claim.fastener ||
        !isDeepStrictEqual(tool.shells, claim.shells) ||
        !sameFrame(tool.grip, claim.grip) ||
        surfaceDigest(tool.tool) !== claim.surfaceHash
      )
        return false;
      const size = projectToolSize(tool);
      const row = record.alignment.find(
        (a) => a.level === level && a.instanceId === claim.instanceId,
      );
      return (
        !!size &&
        !!row &&
        row.width === size.width &&
        row.height === size.height &&
        row.depth === size.depth
      );
    }
    if (kind === 'retractable-blade') {
      if (
        !matches(
          recoverRetractableBlade(asset, source, level, first.instanceId),
          first,
        )
      )
        return false;
    } else {
      if (!second) return false;
      const pair = recoverWristPair(asset, source, level, kind, [
        first.instanceId,
        second.instanceId,
      ]);
      if (
        !pair ||
        !matches(pair.tools[0], first) ||
        !matches(pair.tools[1], second)
      )
        return false;
    }
  }
  return true;
}
