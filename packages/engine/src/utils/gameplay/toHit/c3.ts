import type { IToHitCalculation, IToHitModifierDetail } from '@/types/gameplay';

import { type IHexCoordinate, RangeBracket } from '@/types/gameplay';

import type { IWeaponRangeProfile } from '../range';

import {
  getC3TargetingBenefit,
  type IC3TargetingOptions,
  type IC3NetworkState,
  type IC3TargetingResult,
  isBetterBracket,
} from '../c3Network';
import { calculateToHit, type ICalculateToHitInput } from './calculate';

interface IC3ToHitInput {
  readonly attackerEntityId: string;
  readonly targetPosition: IHexCoordinate;
  readonly weaponRangeProfile: IWeaponRangeProfile;
  readonly c3State: IC3NetworkState;
  readonly attackerEcmDisrupted?: boolean;
  readonly targetingOptions?: IC3TargetingOptions;
}

interface IC3RangeBracketSelection {
  readonly weaponIndex: number;
  readonly effectiveRangeBracket: RangeBracket;
  readonly c3Result: IC3TargetingResult;
}

interface ICalculateToHitWithC3Input extends ICalculateToHitInput {
  readonly c3Input: IC3ToHitInput;
}

export function selectC3RangeBracket({
  attackerEntityId,
  targetPosition,
  weaponRangeProfiles,
  directRangeBracket,
  c3State,
  attackerEcmDisrupted,
  targetingOptions,
}: {
  readonly attackerEntityId: string;
  readonly targetPosition: IHexCoordinate;
  readonly weaponRangeProfiles: readonly IWeaponRangeProfile[];
  readonly directRangeBracket: RangeBracket;
  readonly c3State: IC3NetworkState;
  readonly attackerEcmDisrupted?: boolean;
  readonly targetingOptions?: IC3TargetingOptions;
}): IC3RangeBracketSelection | undefined {
  if (
    directRangeBracket === RangeBracket.Short ||
    directRangeBracket === RangeBracket.OutOfRange
  ) {
    return undefined;
  }

  let bestSelection: IC3RangeBracketSelection | undefined;
  for (
    let weaponIndex = 0;
    weaponIndex < weaponRangeProfiles.length;
    weaponIndex += 1
  ) {
    const weaponRangeProfile = weaponRangeProfiles[weaponIndex];
    if (!weaponRangeProfile) continue;
    const c3Result = getC3TargetingBenefit(
      attackerEntityId,
      targetPosition,
      weaponRangeProfile,
      c3State,
      attackerEcmDisrupted,
      targetingOptions,
    );
    if (!c3Result.benefitApplied) continue;
    if (!isBetterBracket(c3Result.bestBracket, directRangeBracket)) continue;
    if (
      bestSelection &&
      !isBetterBracket(
        c3Result.bestBracket,
        bestSelection.effectiveRangeBracket,
      ) &&
      // At the same bracket a clear spotter is worth more than a jammed one.
      (c3Result.bestBracket !== bestSelection.effectiveRangeBracket ||
        !bestSelection.c3Result.underEcm ||
        c3Result.underEcm)
    ) {
      continue;
    }

    bestSelection = {
      weaponIndex,
      effectiveRangeBracket: c3Result.bestBracket,
      c3Result,
    };
  }

  return bestSelection;
}

/**
 * Price a declaration summary or a single mount using only the eligible
 * direct profiles. The best effective bracket does not depend on mount order.
 */
export function calculateVolleyToHit(
  input: ICalculateToHitInput,
  network: {
    readonly attackerEntityId: string;
    readonly targetPosition: IHexCoordinate;
    readonly directProfiles: readonly IWeaponRangeProfile[];
    readonly c3State?: IC3NetworkState;
    readonly targetingOptions?: IC3TargetingOptions;
  },
): {
  readonly toHitCalc: IToHitCalculation;
  readonly c3Result?: IC3TargetingResult;
} {
  const selection =
    network.c3State && input.attacker.indirectFire?.isIndirect !== true
      ? selectC3RangeBracket({
          attackerEntityId: network.attackerEntityId,
          targetPosition: network.targetPosition,
          directRangeBracket: input.rangeBracket,
          weaponRangeProfiles: network.directProfiles,
          c3State: network.c3State,
          targetingOptions: network.targetingOptions,
        })
      : undefined;
  if (!selection) return { toHitCalc: calculateToHit(input) };
  return {
    toHitCalc: calculateToHitWithC3Result(input, selection.c3Result),
    c3Result: selection.c3Result,
  };
}

function buildBaseToHitInput(
  input: ICalculateToHitInput,
  effectiveBracket: RangeBracket,
  { benefitApplied, underEcm }: IC3TargetingResult,
): ICalculateToHitInput {
  return {
    attacker: input.attacker,
    target: input.target,
    rules: input.rules,
    rangeBracket: effectiveBracket,
    range: input.range,
    minRange: input.minRange,
    c3BenefitApplied: benefitApplied,
    ...(underEcm && { c3UnderEcm: true }),
    directRangeBracket: input.rangeBracket,
    ...(input.weaponId !== undefined ? { weaponId: input.weaponId } : {}),
    ...(input.semiGuidedTagContext !== undefined
      ? { semiGuidedTagContext: input.semiGuidedTagContext }
      : {}),
  };
}

const INDIRECT_FIRE_NO_C3: IC3TargetingResult = {
  benefitApplied: false,
  bestBracket: RangeBracket.OutOfRange,
  spotterId: null,
  spotterRange: null,
  denialReason: 'Indirect fire cannot use C3',
};

export function calculateToHitWithC3(
  input: ICalculateToHitWithC3Input,
): IToHitCalculation & { readonly c3Result: IC3TargetingResult } {
  const { c3Input } = input;
  // MegaMek 48fcb2f64, Compute.java:1562-1564: no C3 when using indirect fire.
  const c3Result: IC3TargetingResult =
    input.attacker.indirectFire?.isIndirect === true
      ? INDIRECT_FIRE_NO_C3
      : getC3TargetingBenefit(
          c3Input.attackerEntityId,
          c3Input.targetPosition,
          c3Input.weaponRangeProfile,
          c3Input.c3State,
          c3Input.attackerEcmDisrupted,
          c3Input.targetingOptions,
        );

  return calculateToHitWithC3Result(input, c3Result);
}

/** Reuse an already resolved per-weapon benefit in a projection or forecast. */
export function calculateToHitWithC3Result(
  input: ICalculateToHitInput,
  c3Result: IC3TargetingResult,
): IToHitCalculation & { readonly c3Result: IC3TargetingResult } {
  const effectiveBracket = c3Result.benefitApplied
    ? c3Result.bestBracket
    : input.rangeBracket;

  const baseCalc = calculateToHit(
    buildBaseToHitInput(input, effectiveBracket, c3Result),
  );

  if (!c3Result.benefitApplied) {
    return { ...baseCalc, c3Result };
  }

  const c3Modifier: IToHitModifierDetail = {
    name: 'C3 Network',
    value: 0,
    source: 'equipment',
    description: `C3 Network: using ${c3Result.bestBracket} range bracket (spotter at ${c3Result.spotterRange} hexes)`,
  };

  return {
    ...baseCalc,
    modifiers: [...baseCalc.modifiers, c3Modifier],
    c3Result,
  };
}
