import type { IToHitModifierDetail } from '@/types/gameplay';

/** @spec openspec/specs/to-hit-resolution/spec.md */
import {
  DEFAULT_HOUSE_RULES,
  HISTORICAL_RANGED_RULES,
  type RangedRules,
} from '@/types/gameplay/HouseRules';

import { isMekCoverUnitType } from '../terrainCover';
import {
  calculateHullDownModifier,
  calculatePartialCoverModifier,
} from './environmentModifiers';

export interface ITargetCoverDefenseEligibility {
  readonly rules?: RangedRules;
  readonly targetUnitType?: string;
  readonly targetProne?: boolean;
  readonly targetEligible?: boolean;
}

export interface ITargetCoverDefenseInput extends ITargetCoverDefenseEligibility {
  readonly partialCover: boolean;
  readonly hullDown: boolean;
}

export interface ITargetCoverDefenseModifiers {
  readonly partialCoverModifier: IToHitModifierDetail | null;
  readonly hullDownModifier: IToHitModifierDetail | null;
  readonly appliedModifiers: readonly IToHitModifierDetail[];
  readonly totalModifier: number;
  readonly hullDownReplacedPartialCover: boolean;
}

/**
 * Single owner for MekStation v1 target cover and hull-down to-hit modifiers.
 *
 * Pinned MegaMek (`48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/PartialCover.java:59-64,83-93` and
 *   `megamek/src/megamek/common/LosEffects.java:717,1771-1781`:
 *   only standing Mek targets (`target instanceof Mek` with `height() > 0`)
 *   can receive partial cover.
 * - `megamek/src/megamek/common/LosEffects.java:1142-1157` and
 *   `megamek/src/megamek/common/actions/compute/ComputeTerrainMods.java:154-155`
 *   append `+1` partial cover unconditionally when `targetCover != COVER_NONE`.
 * - `megamek/src/megamek/common/actions/compute/ComputeTerrainMods.java:283-291`
 *   appends `+2` hull-down only for `Mek` targets (`!isQuadVeeInVeeMode`) when
 *   `los.getTargetCover() > COVER_NONE` (stacking to +3).
 *
 * Deliberate MekStation v1 default (pending published rulebook verification;
 * see `docs/audits/2026-12-12-mekstation-direction.md:312-314`,
 * `openspec/planning/CAMPAIGN-HOUSE-RULES.md:22,26`, and
 * `openspec/specs/hull-down-position/spec.md:32-48`):
 * - Real LOS/terrain partial cover is required for hull-down to apply
 *   (`hullDown && !partialCover` yields no modifier).
 * - When `hullDown && partialCover`, hull-down `+2` replaces ordinary
 *   partial cover `+1` (`+2` total) while raw `partialCover` stays `true`
 *   for cover/LOS facts and hit-location rules.
 */
const TRAILING_PARTIAL_COVER_PLUS_ONE_PATTERN = /\s*\(\+1\)$/;

export function isTargetEligibleForMekCoverDefense({
  targetUnitType,
  targetProne,
  targetEligible,
}: ITargetCoverDefenseEligibility = {}): boolean {
  if (targetEligible === false) return false;
  if (targetProne === true) return false;
  return isMekCoverUnitType(targetUnitType);
}

export function stripSuppressedPartialCoverModifierSuffix(
  reason: string | undefined,
): string | undefined {
  return reason?.replace(TRAILING_PARTIAL_COVER_PLUS_ONE_PATTERN, '');
}

export function applyTargetCoverDefenseToCoverInfo<
  TCover extends {
    readonly partialCover: boolean;
    readonly modifier: number;
    readonly reason?: string;
  },
>(
  rawCover: TCover,
  hullDown: boolean,
  eligibility: ITargetCoverDefenseEligibility = {},
): {
  readonly targetCover: TCover;
  readonly coverDefense: ITargetCoverDefenseModifiers;
} {
  const eligible = isTargetEligibleForMekCoverDefense(eligibility);
  const coverDefense = resolveTargetCoverDefenseModifiers({
    partialCover: rawCover.partialCover,
    hullDown,
    ...eligibility,
  });
  if (!eligible) {
    return {
      targetCover: {
        ...rawCover,
        partialCover: false,
        modifier: 0,
        reason: undefined,
      },
      coverDefense,
    };
  }
  return {
    targetCover: {
      ...rawCover,
      modifier: coverDefense.partialCoverModifier?.value ?? 0,
      reason: coverDefense.hullDownReplacedPartialCover
        ? stripSuppressedPartialCoverModifierSuffix(rawCover.reason)
        : rawCover.reason,
    },
    coverDefense,
  };
}

export function resolveTargetCoverDefenseModifiers({
  rules = DEFAULT_HOUSE_RULES,
  partialCover,
  hullDown,
  targetUnitType,
  targetProne,
  targetEligible,
}: ITargetCoverDefenseInput): ITargetCoverDefenseModifiers {
  const eligible = isTargetEligibleForMekCoverDefense({
    targetUnitType,
    targetProne,
    targetEligible,
  });
  const effectivePartialCover = eligible && partialCover;
  // d5b4184e8 toHit/calculate.ts:185-193 used the recorded posture
  // without the later height and terrain requirements.
  const effectiveHullDown =
    (eligible || rules === HISTORICAL_RANGED_RULES) && hullDown;
  const hullDownModifier = calculateHullDownModifier(
    effectiveHullDown,
    effectivePartialCover,
    rules.hullDownCover,
  );
  const hullDownReplacedPartialCover =
    hullDownModifier !== null &&
    effectivePartialCover &&
    rules.hullDownCover !== 'stack';
  const partialCoverModifier = hullDownReplacedPartialCover
    ? null
    : calculatePartialCoverModifier(effectivePartialCover);
  const appliedModifiers: IToHitModifierDetail[] = [];

  if (partialCoverModifier) {
    appliedModifiers.push(partialCoverModifier);
  }
  if (hullDownModifier) {
    appliedModifiers.push(hullDownModifier);
  }

  return {
    partialCoverModifier,
    hullDownModifier,
    appliedModifiers,
    totalModifier:
      (partialCoverModifier?.value ?? 0) + (hullDownModifier?.value ?? 0),
    hullDownReplacedPartialCover,
  };
}
