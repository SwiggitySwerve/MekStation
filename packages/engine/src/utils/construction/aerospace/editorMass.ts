/**
 * Typed live-editor construction mass adapter for editable aerospace units
 * (AeroSpaceFighter, ConventionalFighter, FixedWingSupport, SmallCraft).
 *
 * Delegates all mass computation to the single pinned-Java owner
 * `computeAerospaceConstructionMass(document)` (`aerospace/sourceMass.ts` and
 * `aerospace/fixedWingSupportWeight.ts`) without duplicating formulas or
 * inventing missing rated/source-only inputs.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `TestAero.java:1099-1119`
 * - `TestSmallCraft.java:837-855`
 * - `TestSupportVehicle.java:773-774`
 */

import type { AerospaceState } from '@/unit-editor/aerospaceState';

import { assessUnitWeight } from '@/utils/validation/unitWeight';

import type {
  AerospaceEditorMassAvailable,
  AerospaceEditorMassGap,
  AerospaceEditorMassGapCode,
  AerospaceEditorMassOptions,
  AerospaceEditorMassResult,
  AerospaceEditorMassState,
  AerospaceEditorMassUnavailable,
  AerospaceEditorSourceOnlyFacts,
  AerospaceEditorVerifier,
} from './editorMassTypes';

import { projectAerospaceEditorMassDocument } from './editorMassDocument';
import { computeAerospaceConstructionMass } from './sourceMass';

export type AerospaceEditorMassInput = AerospaceEditorMassState &
  Partial<Pick<AerospaceState, 'armorTonnage'>>;

export type {
  AerospaceEditorMassAvailable,
  AerospaceEditorMassGap,
  AerospaceEditorMassGapCode,
  AerospaceEditorMassOptions,
  AerospaceEditorMassResult,
  AerospaceEditorMassState,
  AerospaceEditorMassUnavailable,
  AerospaceEditorSourceOnlyFacts,
  AerospaceEditorVerifier,
};

const GAP_INVALIDATED_TERMS: Readonly<
  Partial<Record<AerospaceEditorMassGapCode, readonly string[]>>
> = {
  'missing-small-craft-quarters': ['getWeightQuarters'],
  'lossy-transport-bays': ['getWeightCarryingSpace', 'getWeightControls'],
  'missing-fws-armor-tech-rating': ['getWeightArmor'],
  'missing-fws-omni-fire-control': ['getWeightMiscEquip'],
};

const HARD_BLOCKING_GAP_CODES = new Set<AerospaceEditorMassGapCode>([
  'unknown-mixed-chassis-tech-base',
  'missing-fws-structural-tech-rating',
  'missing-fws-engine-tech-rating',
  'missing-fws-bar-rating',
]);

function filterPartialTerms(
  terms: Readonly<Record<string, number | undefined>> | undefined,
  gaps: readonly AerospaceEditorMassGap[],
  verifier: AerospaceEditorVerifier,
): Record<string, number> | undefined {
  if (!terms) return undefined;
  const excluded = new Set<string>();
  for (const gap of gaps) {
    for (const key of GAP_INVALIDATED_TERMS[gap.code] ?? []) {
      // Only FWS routes seat/quarters controls through transporters (`TestSupportVehicle.java:818-834`).
      if (key === 'getWeightControls' && verifier !== 'TestSupportVehicle') {
        continue;
      }
      excluded.add(key);
    }
  }
  const kept: Record<string, number> = {};
  for (const [key, value] of Object.entries(terms)) {
    if (value !== undefined && !excluded.has(key)) {
      kept[key] = value;
    }
  }
  return Object.keys(kept).length > 0 ? kept : undefined;
}

function classifyUnavailableStatus(
  gaps: readonly AerospaceEditorMassGap[],
  unresolved: readonly string[] | undefined,
  reason: string,
): 'incomplete' | 'unsupported' {
  if (gaps.length > 0) return 'incomplete';
  if (unresolved && unresolved.length > 0) return 'unsupported';
  if (/missing|invalid|safethrust|chassis\/engine/i.test(reason)) {
    return 'incomplete';
  }
  return 'unsupported';
}

/**
 * Compute authoritative live construction mass for an editable aerospace state
 * via `computeAerospaceConstructionMass(document)`.
 */
export function computeAerospaceEditorMass(
  state: AerospaceEditorMassInput,
  options?: AerospaceEditorMassOptions,
): AerospaceEditorMassResult {
  const projected = projectAerospaceEditorMassDocument(
    state,
    options?.sourceOnly,
  );
  const { verifier, document, gaps } = projected;

  const hasHardBlockingGap = gaps.some((gap) =>
    HARD_BLOCKING_GAP_CODES.has(gap.code),
  );
  if (!document || hasHardBlockingGap) {
    return {
      available: false,
      status: 'incomplete',
      verifier,
      reason: gaps.map((gap) => gap.message).join('; '),
      gaps,
      ...(document ? { document } : {}),
    };
  }

  const ownerResult = computeAerospaceConstructionMass(document);
  if (!ownerResult) {
    return {
      available: false,
      status: 'unsupported',
      verifier,
      reason: `Unsupported aerospace unit type: ${document.unitType}`,
      gaps,
      document,
    };
  }

  if (!ownerResult.available) {
    const reasons = [
      ...gaps.map((gap) => gap.message),
      ownerResult.reason,
    ].join('; ');
    const terms = filterPartialTerms(ownerResult.terms, gaps, verifier);
    return {
      available: false,
      status: classifyUnavailableStatus(
        gaps,
        ownerResult.unresolved,
        ownerResult.reason,
      ),
      verifier,
      reason: reasons,
      gaps,
      ...(ownerResult.unresolved?.length
        ? { unresolved: ownerResult.unresolved }
        : {}),
      ...(terms ? { terms } : {}),
      document,
    };
  }

  if (gaps.length > 0) {
    const terms = filterPartialTerms({ ...ownerResult.terms }, gaps, verifier);
    return {
      available: false,
      status: 'incomplete',
      verifier,
      reason: gaps.map((gap) => gap.message).join('; '),
      gaps,
      ...(terms ? { terms } : {}),
      document,
    };
  }

  // Small FWS (< 5 t) measures finished allocation and remaining capacity in
  // whole kilograms via shared assessUnitWeight (`EntityWeightClass.java:76`,
  // `RoundWeight.java:84-88`, `TestSupportVehicle.java:756-765`,
  // `FixedWingSupport.java:57,131-133` at MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`);
  // >= 5 t FWS and non-FWS aerospace retain 0.01 t.
  const assessment = assessUnitWeight(ownerResult.charged, state.tonnage, {
    sourceUnitType: document.unitType,
    isFixedWingSupport: verifier === 'TestSupportVehicle',
  });

  return {
    available: true,
    status: 'available',
    verifier,
    terms: { ...ownerResult.terms },
    exact: ownerResult.exact,
    used: assessment.allocated,
    remaining: assessment.remaining,
    document,
  };
}

/** Concise status-bar sub-label explaining why live mass is incomplete/unavailable. */
export function describeAerospaceMassUnavailableHint(
  result: AerospaceEditorMassUnavailable,
): string {
  if (result.unresolved && result.unresolved.length > 0) {
    return result.unresolved.length === 1
      ? 'Unresolved item'
      : `${result.unresolved.length} unresolved`;
  }
  const firstGap = result.gaps[0];
  if (firstGap) {
    switch (firstGap.code) {
      case 'missing-fws-structural-tech-rating':
      case 'missing-fws-engine-tech-rating':
      case 'missing-fws-bar-rating':
      case 'missing-fws-armor-tech-rating':
        return 'Needs ratings';
      case 'missing-fws-omni-fire-control':
        return 'Needs base FC';
      case 'missing-small-craft-quarters':
        return 'Quarters unmodeled';
      case 'lossy-transport-bays':
        return 'Bays unmodeled';
      case 'unknown-mixed-chassis-tech-base':
        return 'Needs chassis tech';
      case 'incomplete-design-inputs':
        return 'Incomplete inputs';
    }
  }
  return result.status === 'incomplete' ? 'Needs valid inputs' : 'Unsupported';
}
